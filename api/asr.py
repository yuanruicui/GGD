"""Vercel ASGI 入口；复用本机代理的鉴权、豆包协议及收尾逻辑。"""
import asyncio
import json
import os
from types import SimpleNamespace

from aiohttp import ClientSession, ClientTimeout, WSMsgType

from server.asr_server import UPSTREAM, origin_allowed, serve_session


# shortcut: 仅限制单实例并发；多人公开使用前增加共享额度与用户鉴权。
slots = asyncio.Semaphore(2)


class Socket:
    def __init__(self, receive, send):
        self._receive, self._send = receive, send
        self.closed = False

    async def receive(self):
        event = await self._receive()
        if event['type'] == 'websocket.disconnect':
            self.closed = True
            return SimpleNamespace(type=WSMsgType.CLOSE, data=None)
        if event['type'] != 'websocket.receive':
            raise ValueError('连接消息无效')
        binary = event.get('bytes') is not None
        data = event.get('bytes') if binary else event.get('text', '')
        if len(data if binary else data.encode()) > 16384:
            raise ValueError('消息过大')
        return SimpleNamespace(type=WSMsgType.BINARY if binary else WSMsgType.TEXT, data=data)

    async def send_json(self, data):
        await self._send({'type': 'websocket.send', 'text': json.dumps(data, ensure_ascii=False)})

    async def close(self):
        if not self.closed:
            self.closed = True
            await self._send({'type': 'websocket.close', 'code': 1000})


async def app(scope, receive, send):
    if scope['type'] == 'lifespan':
        while True:
            event = await receive()
            if event['type'] == 'lifespan.startup':
                await send({'type': 'lifespan.startup.complete'})
            elif event['type'] == 'lifespan.shutdown':
                await send({'type': 'lifespan.shutdown.complete'})
                return
    if scope['type'] == 'http':
        await send({'type': 'http.response.start', 'status': 426,
                    'headers': [(b'content-type', b'text/plain; charset=utf-8'), (b'cache-control', b'no-store')]})
        await send({'type': 'http.response.body', 'body': b'GGD speech endpoint: WebSocket required'})
        return
    if scope['type'] != 'websocket':
        return
    if (await receive())['type'] != 'websocket.connect':
        return
    headers = {k.decode().lower(): v.decode() for k, v in scope.get('headers', [])}
    request = SimpleNamespace(headers={'Origin': headers.get('origin', '')}, host=headers.get('host', ''))
    env = dict(os.environ)
    if not origin_allowed(request, env):
        await send({'type': 'websocket.close', 'code': 1008})
        return
    await send({'type': 'websocket.accept'})
    async with ClientSession(timeout=ClientTimeout(total=None, sock_connect=10)) as http:
        await serve_session(Socket(receive, send), {
            'env': env, 'http': http, 'slots': slots, 'upstream': UPSTREAM,
            'session_timeout': 280, 'rollover_after': 240,
        })
