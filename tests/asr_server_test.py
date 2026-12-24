"""本地协议替身测试，不访问豆包、不消耗识别额度。"""
import asyncio
import gzip
import json
from pathlib import Path
import struct
import sys
import unittest
from types import SimpleNamespace

from aiohttp import web, WSMsgType, WSServerHandshakeError
from aiohttp.test_utils import TestServer, TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import asr_server as server


def reply(body, final=False, sequence=False):
    data = gzip.compress(json.dumps(body).encode())
    flags = (2 if final else 0) | (1 if sequence else 0)
    return bytes([0x11, 0x90 | flags, 0x11, 0]) + (struct.pack('>i', -2 if final else 2) if sequence else b'') + struct.pack('>I', len(data)) + data


class ProtocolTests(unittest.TestCase):
    def test_wire_format_and_negative_packet(self):
        message = server.packet(b'\x00\x01', audio=True, final=True)
        self.assertEqual(message[:4], b'\x11\x22\x01\x00')
        self.assertEqual(struct.unpack('>I', message[4:8])[0], len(message) - 8)
        self.assertEqual(gzip.decompress(message[8:]), b'\x00\x01')
        value, final = server.response_packet(reply({'result': {'text': '过麦'}}, True, True))
        self.assertTrue(final)
        self.assertEqual(value['result']['text'], '过麦')

    def test_bad_frames_and_provider_error(self):
        for frame in [b'', b'\x11\x90\x11\x00', reply({})[:-1]]:
            with self.assertRaises(ValueError):
                server.response_packet(frame)
        error = bytes([0x11, 0xf0, 0x10, 0]) + struct.pack('>II', 45000001, 2) + b'{}'
        with self.assertRaisesRegex(ValueError, '45000001'):
            server.response_packet(error)

    def test_second_pass_hotwords_and_no_paraphrasing(self):
        data = json.loads(server.request_payload(['淼淼', '警长', '淼淼', 5]))
        self.assertEqual(data['audio']['rate'], 16000)
        self.assertTrue(data['request']['enable_nonstream'])
        self.assertFalse(data['request']['enable_ddc'])
        self.assertTrue(data['request']['show_utterances'])
        self.assertEqual(json.loads(data['request']['corpus']['context'])['hotwords'], [{'word': '淼淼'}, {'word': '警长'}])
        with self.assertRaises(ValueError):
            server.request_payload(['x'] * 161)

    def test_credentials_new_and_legacy(self):
        self.assertEqual(server.credentials({'DOUBAO_API_KEY': 'fixture'})['X-Api-Key'], 'fixture')
        legacy = server.credentials({'DOUBAO_APP_ID': 'fixture-app', 'DOUBAO_ACCESS_TOKEN': 'fixture-token'})
        self.assertEqual(legacy['X-Api-App-Key'], 'fixture-app')
        with self.assertRaises(ValueError):
            server.credentials({})

    def test_hosted_origin_requires_configured_or_platform_origin(self):
        env = {'ASR_ALLOWED_ORIGINS': 'https://custom.example.test',
               'VERCEL_URL': 'ggd-preview.vercel.app',
               'VERCEL_PROJECT_PRODUCTION_URL': 'ggd-xianggu.vercel.app'}
        for origin in ['https://custom.example.test', 'https://ggd-preview.vercel.app', 'https://ggd-xianggu.vercel.app']:
            self.assertTrue(server.origin_allowed(SimpleNamespace(headers={'Origin': origin}, host='other.invalid'), env))
        for origin in ['', 'null', 'https://other.invalid']:
            self.assertFalse(server.origin_allowed(SimpleNamespace(headers={'Origin': origin}, host='other.invalid'), env))


class RelayTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.requests = []
        self.headers = []
        self.audio = []
        self.final_seen = False
        self.drop = False
        self.provider_closed = asyncio.Event()

        async def fake_provider(request):
            self.headers.append(dict(request.headers))
            ws = web.WebSocketResponse()
            await ws.prepare(request)
            config = await ws.receive()
            self.requests.append(json.loads(gzip.decompress(config.data[8:])))
            await ws.send_bytes(reply({}))
            async for msg in ws:
                if msg.type != WSMsgType.BINARY:
                    break
                if msg.data[1] & 2:
                    self.final_seen = True
                    u = {'text': '我在厨房', 'start_time': 0, 'end_time': 1000, 'definite': True}
                    await ws.send_bytes(reply({'result': {'utterances': [u]}}, True))
                    break
                self.audio.append(gzip.decompress(msg.data[8:]))
                if self.drop:
                    await ws.close()
                    break
                u = {'text': '我在', 'start_time': 0, 'end_time': 400, 'definite': False}
                await ws.send_bytes(reply({'result': {'utterances': [u]}}))
            await ws.close()
            self.provider_closed.set()
            return ws

        upstream = web.Application()
        upstream.router.add_get('/speech', fake_provider)
        self.upstream = TestServer(upstream)
        await self.upstream.start_server()
        self.env = {'DOUBAO_API_KEY': 'fixture-provider-key', 'ASR_PASSWORD': 'fixture-password-123456'}
        self.app = server.create_app(self.env, str(self.upstream.make_url('/speech')))
        self.client = TestClient(TestServer(self.app))
        await self.client.start_server()
        self.origin = str(self.client.make_url('/')).rstrip('/')

    async def asyncTearDown(self):
        await self.client.close()
        await self.upstream.close()

    async def connect(self, password='fixture-password-123456', **auth):
        ws = await self.client.ws_connect('/api/asr', headers={'Origin': self.origin})
        await ws.send_json({'type': 'start', 'password': password, 'hotwords': ['淼淼'], **auth})
        return ws

    async def test_personal_without_site_configuration(self):
        self.app['env'].clear()
        ws = await self.connect(password='', authMode='personal', apiKey='visitor-key', resourceId='volc.bigasr.sauc.duration')
        self.assertEqual((await ws.receive_json())['type'], 'ready')
        self.assertEqual(self.headers[0]['X-Api-Key'], 'visitor-key')
        self.assertEqual(self.headers[0]['X-Api-Resource-Id'], 'volc.bigasr.sauc.duration')
        await ws.send_bytes(bytes(6400))
        self.assertEqual((await ws.receive_json())['type'], 'result')
        await ws.send_json({'type': 'stop'})
        self.assertTrue((await ws.receive_json())['utterances'][0]['definite'])
        self.assertEqual((await ws.receive_json())['type'], 'done')
        await ws.close()
        ws = await self.connect()
        self.assertIn('ASR_PASSWORD', (await ws.receive_json())['message'])
        await ws.close()

    async def test_personal_sessions_isolated_from_each_other_and_site(self):
        a = await self.connect(authMode='personal', apiKey='visitor-a')
        self.assertEqual((await a.receive_json())['type'], 'ready')
        b = await self.connect(authMode='personal', apiKey='visitor-b')
        self.assertEqual((await b.receive_json())['type'], 'ready')
        self.assertEqual([h['X-Api-Key'] for h in self.headers], ['visitor-a', 'visitor-b'])
        for ws in (a, b):
            await ws.send_json({'type': 'stop'})
            await ws.receive_json()
            self.assertEqual((await ws.receive_json())['type'], 'done')
            await ws.receive()
            await ws.close()
        site = await self.connect()
        self.assertEqual((await site.receive_json())['type'], 'ready')
        self.assertEqual(self.headers[-1]['X-Api-Key'], 'fixture-provider-key')
        self.assertEqual(self.app['env'], self.env)
        await site.close()

    async def test_invalid_personal_never_falls_back_or_echoes_key(self):
        cases = [{'apiKey': key} for key in ['', None, 42, 'secret\r\nheader', '私密', 'x' * 2049, 'secret key']]
        cases += [{'apiKey': 'private-fixture', 'resourceId': 'invalid'}, {'authMode': 'unknown', 'apiKey': 'private-fixture'}]
        for auth in cases:
            with self.subTest(auth=auth):
                ws = await self.connect(**{'authMode': 'personal', **auth})
                message = await ws.receive_json()
                self.assertEqual(message['type'], 'error')
                self.assertNotIn('private-fixture', message['message'])
                self.assertNotIn('secret', message['message'])
                await ws.close()
        self.assertEqual(self.headers, [])

    async def test_live_audio_partial_and_final_drain(self):
        ws = await self.connect()
        self.assertEqual((await ws.receive_json())['type'], 'ready')
        self.assertEqual(self.headers[0]['X-Api-Key'], 'fixture-provider-key')
        await ws.send_bytes(bytes(6400))
        partial = await ws.receive_json()
        self.assertFalse(partial['utterances'][0]['definite'])
        await ws.send_json({'type': 'stop'})
        final = await ws.receive_json()
        self.assertTrue(final['utterances'][0]['definite'])
        self.assertEqual((await ws.receive_json())['type'], 'done')
        self.assertTrue(self.final_seen)
        self.assertEqual(len(self.audio[0]), 6400)
        await ws.close()

    async def test_wrong_password_never_connects_provider(self):
        ws = await self.connect('wrong')
        self.assertIn('口令错误', (await ws.receive_json())['message'])
        self.assertEqual(self.requests, [])
        await ws.close()

    async def test_upstream_disconnect_reports_incomplete_result(self):
        self.drop = True
        ws = await self.connect()
        await ws.receive_json()
        await ws.send_bytes(bytes(6400))
        message = await ws.receive_json()
        self.assertEqual(message['type'], 'error')
        self.assertIn('连接', message['message'])
        await ws.close()

    async def test_client_cancel_closes_upstream(self):
        ws = await self.connect()
        await ws.receive_json()
        await ws.close()
        await asyncio.wait_for(self.provider_closed.wait(), 2)

    async def test_missing_configuration_and_origin(self):
        with self.assertRaises(WSServerHandshakeError):
            await self.client.ws_connect('/api/asr', headers={'Origin': 'https://untrusted.invalid'})
        self.app['env'].pop('DOUBAO_API_KEY')
        ws = await self.connect()
        self.assertIn('尚未配置豆包', (await ws.receive_json())['message'])
        self.assertEqual(self.requests, [])
        await ws.close()

    async def test_bad_pcm_and_static_allowlist(self):
        ws = await self.connect()
        await ws.receive_json()
        await ws.send_bytes(bytes(6402))
        self.assertIn('分包无效', (await ws.receive_json())['message'])
        await ws.close()
        for path in ['/.env', '/asr_server.py', '/.git/config']:
            self.assertEqual((await self.client.get(path)).status, 404)
        html = await (await self.client.get('/')).text()
        self.assertIn('ggd-cloud-asr', html)
        self.assertNotIn('fixture-provider-key', html)


if __name__ == '__main__':
    unittest.main()
