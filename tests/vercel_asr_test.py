"""ASGI 入口到豆包协议替身的完整链路，不使用真实凭据。"""
import asyncio
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

from aiohttp import web, WSMsgType
from aiohttp.test_utils import TestServer

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from api import asr
from asr_server_test import reply


class VercelTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.connected = 0
        self.keys = []
        self.pcm = []
        self.provider_closed = asyncio.Event()

        async def provider(request):
            self.connected += 1
            self.keys.append(request.headers.get('X-Api-Key'))
            ws = web.WebSocketResponse()
            await ws.prepare(request)
            await ws.receive()
            await ws.send_bytes(reply({}))
            async for msg in ws:
                if msg.type != WSMsgType.BINARY:
                    break
                if msg.data[1] & 2:
                    await ws.send_bytes(reply({'result': {'utterances': [
                        {'text': '过麦', 'definite': True, 'start_time': 0, 'end_time': 200}]}}, True))
                    break
                self.pcm.append(msg.data)
            await ws.close()
            self.provider_closed.set()
            return ws

        upstream = web.Application()
        upstream.router.add_get('/', provider)
        self.server = TestServer(upstream)
        await self.server.start_server()
        self.env_patch = patch.dict(os.environ, {
            'DOUBAO_API_KEY': 'fixture-key', 'ASR_PASSWORD': 'fixture-password-123456',
            'VERCEL_PROJECT_PRODUCTION_URL': 'fixture.vercel.app'}, clear=True)
        self.env_patch.start()
        self.upstream_patch = patch.object(asr, 'UPSTREAM', str(self.server.make_url('/')))
        self.upstream_patch.start()
        asr.slots = asyncio.Semaphore(2)
        self.incoming, self.outgoing = asyncio.Queue(), asyncio.Queue()
        self.task = None

    async def asyncTearDown(self):
        if self.task:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
        await self.server.close()
        self.env_patch.stop()
        self.upstream_patch.stop()

    async def event(self):
        return await asyncio.wait_for(self.outgoing.get(), 3)

    async def message(self):
        event = await self.event()
        self.assertEqual(event['type'], 'websocket.send')
        return json.loads(event['text'])

    async def connect(self, origin='https://fixture.vercel.app', password='fixture-password-123456', **auth):
        self.task = asyncio.create_task(asr.app({
            'type': 'websocket', 'headers': [(b'origin', origin.encode()), (b'host', b'fixture.vercel.app')]},
            self.incoming.get, self.outgoing.put))
        await self.incoming.put({'type': 'websocket.connect'})
        first = await self.event()
        if first['type'] == 'websocket.accept':
            await self.incoming.put({'type': 'websocket.receive', 'text': json.dumps({
                'type': 'start', 'password': password, 'hotwords': ['警长'], **auth})})
        return first

    async def test_personal_key_without_site_credentials_and_final_drain(self):
        os.environ.pop('DOUBAO_API_KEY')
        os.environ.pop('ASR_PASSWORD')
        await self.connect(password='', authMode='personal', apiKey='visitor-key')
        self.assertEqual((await self.message())['type'], 'ready')
        self.assertEqual(self.keys, ['visitor-key'])
        await self.incoming.put({'type': 'websocket.receive', 'bytes': bytes(6400)})
        await self.incoming.put({'type': 'websocket.receive', 'text': '{"type":"stop"}'})
        self.assertEqual((await self.message())['utterances'][0]['text'], '过麦')
        self.assertEqual((await self.message())['type'], 'done')
        await self.task
        self.assertEqual(asr.slots._value, 2)

    async def test_invalid_personal_key_does_not_use_site_key(self):
        await self.connect(authMode='personal', apiKey='')
        self.assertEqual((await self.message())['type'], 'error')
        await self.task
        self.assertEqual(self.connected, 0)

    async def test_asgi_audio_final_and_rollover_hint(self):
        self.assertEqual((await self.connect())['type'], 'websocket.accept')
        ready = await self.message()
        self.assertEqual(ready, {'type': 'ready', 'rolloverAfter': 240})
        await self.incoming.put({'type': 'websocket.receive', 'bytes': bytes(6400)})
        await self.incoming.put({'type': 'websocket.receive', 'text': '{"type":"stop"}'})
        self.assertEqual((await self.message())['utterances'][0]['text'], '过麦')
        self.assertEqual((await self.message())['type'], 'done')
        self.assertEqual((await self.event())['type'], 'websocket.close')
        await self.task
        self.assertEqual(len(self.pcm), 1)
        self.assertEqual(asr.slots._value, 2)

    async def test_untrusted_origin_rejected_before_accept(self):
        self.assertEqual(await self.connect('https://untrusted.invalid'), {'type': 'websocket.close', 'code': 1008})
        await self.task
        self.assertEqual(self.connected, 0)

    async def test_wrong_password_never_opens_provider(self):
        await self.connect(password='wrong')
        self.assertIn('口令错误', (await self.message())['message'])
        await self.task
        self.assertEqual(self.connected, 0)

    async def test_oversized_frame_closes_provider_and_releases_slot(self):
        await self.connect()
        await self.message()
        await self.incoming.put({'type': 'websocket.receive', 'bytes': bytes(16385)})
        self.assertIn('消息过大', (await self.message())['message'])
        await self.task
        await asyncio.wait_for(self.provider_closed.wait(), 2)
        self.assertEqual(asr.slots._value, 2)

    async def test_disconnect_closes_provider_without_sending_to_dead_client(self):
        await self.connect()
        await self.message()
        await self.incoming.put({'type': 'websocket.disconnect', 'code': 1000})
        await self.task
        await asyncio.wait_for(self.provider_closed.wait(), 2)
        self.assertTrue(self.outgoing.empty())
        self.assertEqual(asr.slots._value, 2)

    async def test_http_probe_returns_no_credentials(self):
        await asr.app({'type': 'http'}, self.incoming.get, self.outgoing.put)
        self.assertEqual((await self.event())['status'], 426)
        body = (await self.event())['body']
        self.assertIn(b'WebSocket', body)
        self.assertNotIn(b'fixture', body)


if __name__ == '__main__':
    unittest.main()
