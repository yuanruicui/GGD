"""豆包实时识别代理；支持站点凭据和访客临时密钥，不保存密钥或音频。"""
import asyncio
import gzip
import hmac
import json
import os
import struct
import uuid
from urllib.parse import urlsplit

from aiohttp import web, ClientSession, ClientTimeout, WSMsgType

if __package__:
    from .web_assets import web_content
else:  # python3 server/asr_server.py
    from web_assets import web_content
UPSTREAM = 'wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async'
LIMIT = 1024 * 1024
STATIC = {'/': 'index.html', '/index.html': 'index.html',
          '/standalone.html': 'standalone.html', '/floorplans.js': 'floorplans.js'}


def packet(payload, audio=False, final=False):
    body = gzip.compress(payload)
    return bytes([0x11, (0x20 if audio else 0x10) | (2 if final else 0),
                  0x01 if audio else 0x11, 0]) + struct.pack('>I', len(body)) + body


def response_packet(data):
    if len(data) < 8 or data[0] >> 4 != 1:
        raise ValueError('豆包响应头无效')
    offset = (data[0] & 15) * 4
    kind, flags, serialization, compression = data[1] >> 4, data[1] & 15, data[2] >> 4, data[2] & 15
    if offset < 4 or kind not in (9, 15):
        raise ValueError('豆包响应类型无效')
    code = None
    if kind == 15:
        if len(data) < offset + 4:
            raise ValueError('豆包错误响应不完整')
        code = struct.unpack_from('>I', data, offset)[0]
        offset += 4
    elif flags & 1:
        offset += 4  # sequence number
    if len(data) < offset + 4:
        raise ValueError('豆包响应不完整')
    size = struct.unpack_from('>I', data, offset)[0]
    body = data[offset + 4:]
    if len(body) != size or size > LIMIT:
        raise ValueError('豆包响应长度无效')
    if compression == 1:
        import io
        with gzip.GzipFile(fileobj=io.BytesIO(body)) as stream:
            body = stream.read(LIMIT + 1)
    elif compression != 0:
        raise ValueError('豆包响应压缩格式无效')
    if len(body) > LIMIT:
        raise ValueError('豆包响应过大')
    if code is not None:
        raise ValueError(f'豆包识别失败（代码 {code}），请检查服务权限、余额和资源 ID')
    if serialization != 1:
        raise ValueError('豆包响应不是 JSON')
    result = json.loads(body)
    if not isinstance(result, dict):
        raise ValueError('豆包响应结构无效')
    return result, bool(flags & 2)


def request_payload(words):
    if not isinstance(words, list) or len(words) > 160:
        raise ValueError('热词格式无效')
    clean = list(dict.fromkeys(w.strip() for w in words if isinstance(w, str) and 0 < len(w.strip()) <= 30))
    context = {'hotwords': [{'word': w} for w in clean]}
    return json.dumps({
        'user': {'uid': str(uuid.uuid4())},
        'audio': {'format': 'pcm', 'codec': 'raw', 'rate': 16000, 'bits': 16, 'channel': 1},
        'request': {'model_name': 'bigmodel', 'enable_nonstream': True,
                    'enable_itn': True, 'enable_punc': True, 'enable_ddc': False,
                    'show_utterances': True, 'result_type': 'full',
                    'corpus': {'context': json.dumps(context, ensure_ascii=False)}}
    }, ensure_ascii=False).encode()


def credentials(env):
    headers = {'X-Api-Resource-Id': env.get('DOUBAO_RESOURCE_ID', 'volc.seedasr.sauc.duration'),
               'X-Api-Connect-Id': str(uuid.uuid4()), 'X-Api-Request-Id': str(uuid.uuid4())}
    if env.get('DOUBAO_API_KEY'):
        headers['X-Api-Key'] = env['DOUBAO_API_KEY']
    elif env.get('DOUBAO_APP_ID') and env.get('DOUBAO_ACCESS_TOKEN'):
        headers.update({'X-Api-App-Key': env['DOUBAO_APP_ID'], 'X-Api-Access-Key': env['DOUBAO_ACCESS_TOKEN']})
    else:
        raise ValueError('后端尚未配置豆包凭据，请设置 DOUBAO_API_KEY 或旧版 App ID / Access Token')
    return headers


async def session_credentials(config, env):
    mode = config.get('authMode', 'shared')
    if mode == 'personal':
        key = config.get('apiKey', '')
        if not isinstance(key, str) or not 1 <= len(key) <= 2048 or any(not 33 <= ord(c) <= 126 for c in key):
            raise ValueError('请填写有效的个人语音识别 API Key（不含空格或换行）')
        resource = config.get('resourceId', 'volc.seedasr.sauc.duration')
        if resource not in ('volc.seedasr.sauc.duration', 'volc.bigasr.sauc.duration'):
            raise ValueError('个人语音识别资源 ID 无效，请选择已开通的服务版本')
        return credentials({'DOUBAO_API_KEY': key, 'DOUBAO_RESOURCE_ID': resource})
    if mode != 'shared':
        raise ValueError('凭据使用方式无效')
    password = env.get('ASR_PASSWORD', '')
    if len(password) < 16:
        raise ValueError('后端尚未设置至少 16 位的 ASR_PASSWORD 访问口令')
    supplied = config.get('password', '')
    if not isinstance(supplied, str) or not hmac.compare_digest(supplied.encode(), password.encode()):
        await asyncio.sleep(1)
        raise ValueError('访问口令错误')
    return credentials(env)


def origin_allowed(request, env):
    origin = request.headers.get('Origin', '')
    allowed = [s.strip().rstrip('/') for s in env.get('ASR_ALLOWED_ORIGINS', '').split(',') if s.strip()]
    # 使用托管平台注入的公开网址，不信任客户端 Host 来扩展白名单。
    for key in ('VERCEL_URL', 'VERCEL_PROJECT_PRODUCTION_URL'):
        if env.get(key):
            allowed.append('https://' + env[key].rstrip('/'))
    if allowed:
        return origin in allowed
    parsed = urlsplit(origin)
    return parsed.scheme == 'http' and parsed.hostname in ('localhost', '127.0.0.1', '::1') and parsed.netloc == request.host


async def static_page(request):
    name = STATIC.get(request.path)
    if not name:
        raise web.HTTPNotFound()
    content = web_content(name)
    if name.endswith('.html'):
        content = content.replace('<head>', '<head><meta name="ggd-cloud-asr" content="doubao">', 1)
    return web.Response(text=content, content_type='text/html' if name.endswith('.html') else 'text/javascript',
                        headers={'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'})


async def asr_socket(request):
    app, env = request.app, request.app['env']
    if not origin_allowed(request, env):
        raise web.HTTPForbidden(text='网页来源未获准')
    ws = web.WebSocketResponse(max_msg_size=16384, heartbeat=20)
    await ws.prepare(request)
    await serve_session(ws, app)
    return ws


async def serve_session(ws, app):
    env = app['env']
    acquired = False
    try:
        first = await asyncio.wait_for(ws.receive(), 10)
        if first.type != WSMsgType.TEXT:
            raise ValueError('缺少启动配置')
        config = json.loads(first.data)
        if not isinstance(config, dict) or config.get('type') != 'start':
            raise ValueError('启动配置无效')
        headers = await session_credentials(config, env)
        payload = request_payload(config.get('hotwords', []))
        if app['slots'].locked():
            raise ValueError('识别服务繁忙，请稍后重试')
        await app['slots'].acquire()
        acquired = True
        await asyncio.wait_for(relay(ws, app, headers, payload), app.get('session_timeout', 1800))
    except (asyncio.TimeoutError, TimeoutError):
        if not ws.closed:
            await ws.send_json({'type': 'error', 'message': '连接或识别超时，请重新开始并核对末句'})
    except Exception as exc:
        if not ws.closed:
            message = str(exc) if isinstance(exc, ValueError) else '豆包连接失败，请检查后端网络、凭据和服务开通状态'
            await ws.send_json({'type': 'error', 'message': message})
    finally:
        if acquired:
            app['slots'].release()
        await ws.close()


async def relay(ws, app, headers, payload):
    async with app['http'].ws_connect(app['upstream'], headers=headers, heartbeat=20,
                                      max_msg_size=LIMIT, compress=0) as upstream:
        await upstream.send_bytes(packet(payload))
        ack = await asyncio.wait_for(upstream.receive(), 15)
        if ack.type != WSMsgType.BINARY:
            raise ValueError('豆包没有确认识别请求')
        _, final = response_packet(ack.data)
        if final:
            raise ValueError('豆包提前结束识别请求')
        await ws.send_json({'type': 'ready', 'rolloverAfter': app.get('rollover_after', 0)})
        stopped = asyncio.Event()

        async def send_audio():
            total = 0
            start = asyncio.get_running_loop().time()
            while True:
                msg = await asyncio.wait_for(ws.receive(), 10)
                if msg.type == WSMsgType.BINARY:
                    if not msg.data or len(msg.data) > 6400 or len(msg.data) % 2:
                        raise ValueError('音频分包无效，要求 16kHz 单声道 PCM，单包至多 200ms')
                    total += len(msg.data)
                    elapsed = asyncio.get_running_loop().time() - start
                    if total > (elapsed + 3) * 32000:
                        raise ValueError('音频发送过快，请实时采集')
                    await upstream.send_bytes(packet(msg.data, audio=True))
                elif msg.type == WSMsgType.TEXT:
                    message = json.loads(msg.data)
                    if not isinstance(message, dict) or message.get('type') != 'stop':
                        raise ValueError('控制消息无效')
                    await upstream.send_bytes(packet(b'', audio=True, final=True))
                    stopped.set()
                    await asyncio.Future()  # 接收最终结果后由协调器取消
                else:
                    break

        async def receive_text():
            async for msg in upstream:
                if msg.type != WSMsgType.BINARY:
                    raise ValueError('豆包识别连接中断')
                body, final = response_packet(msg.data)
                result = body.get('result', {})
                if not isinstance(result, dict):
                    raise ValueError('豆包识别结果结构无效')
                utterances = result.get('utterances', [])
                if not isinstance(utterances, list):
                    raise ValueError('豆包分句结构无效')
                await ws.send_json({'type': 'result', 'utterances': utterances})
                if final:
                    await ws.send_json({'type': 'done'})
                    return
            raise ValueError('豆包连接已关闭，末句可能未完成')

        async def finish_deadline():
            await stopped.wait()
            await asyncio.sleep(12)
            raise ValueError('等待末句校正超时，已确认的记录保留，请补录末句')

        tasks = [asyncio.create_task(fn()) for fn in (send_audio, receive_text, finish_deadline)]
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)


async def http_session(app):
    async with ClientSession(timeout=ClientTimeout(total=None, sock_connect=10)) as session:
        app['http'] = session
        yield


def create_app(env=None, upstream=UPSTREAM):
    app = web.Application(client_max_size=16384)
    app['env'] = dict(os.environ if env is None else env)
    app['upstream'] = upstream  # 仅供本地协议测试注入，不接受网页传入
    app['slots'] = asyncio.Semaphore(2)
    app.cleanup_ctx.append(http_session)
    app.router.add_get('/api/asr', asr_socket)
    for route in STATIC:
        app.router.add_get(route, static_page)
    return app


if __name__ == '__main__':
    web.run_app(create_app(), host=os.environ.get('ASR_BIND', '127.0.0.1'),
                port=int(os.environ.get('PORT', '8774')), access_log=None)
