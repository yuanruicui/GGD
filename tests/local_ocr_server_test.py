"""运行 python3 tests/local_ocr_server_test.py；不要求 macOS OCR 引擎。"""
import importlib.util
import json
from pathlib import Path
import subprocess
import threading
import unittest
import urllib.error
import urllib.request
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("ocr_server", Path(__file__).resolve().parents[1] / "tools/macos-ocr/local_ocr_server.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ServerTests(unittest.TestCase):
    def setUp(cls):
        cls.server = module.ThreadingHTTPServer(("127.0.0.1", 0), module.Handler)
        cls.server.ocr_binary = "/test/vision"
        cls.server.ocr_lock = threading.Lock()
        cls.url = "http://127.0.0.1:" + str(cls.server.server_port)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    def tearDown(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def request(self, path, data=None, headers=None):
        request = urllib.request.Request(self.url + path, data=data, headers=headers or {})
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as error:
            return error.code, error.read()

    def test_page_enables_native_ocr(self):
        status, body = self.request("/")
        self.assertEqual(status, 200)
        self.assertIn(b'<meta name="ggd-local-ocr" content="apple-vision">', body)

    def test_only_public_app_files_are_served(self):
        for path in ["/.git/config", "/local-ocr.swift", "/../local_ocr_server.py"]:
            self.assertEqual(self.request(path)[0], 404)

    def test_foreign_origin_and_hostname_are_rejected(self):
        self.assertEqual(self.request("/api/ocr", b"image", {"Origin": "https://example.com"})[0], 403)
        self.assertEqual(self.request("/", headers={"Host": "example.com"})[0], 403)

    def test_ocr_input_is_temporary_and_result_is_json(self):
        seen = []
        def recognize(args, **kwargs):
            image = Path(args[1]);seen.append(image)
            self.assertEqual(image.read_bytes(), b"fixture")
            return subprocess.CompletedProcess(args, 0, b'{"width":100,"height":100,"lines":[]}', b"")
        with patch.object(module.subprocess, "run", side_effect=recognize):
            status, body = self.request("/api/ocr", b"fixture")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["lines"], [])
        self.assertFalse(seen[0].exists())

    def test_busy_and_invalid_images(self):
        self.server.ocr_lock.acquire()
        try:
            self.assertEqual(self.request("/api/ocr", b"image")[0], 503)
        finally:
            self.server.ocr_lock.release()
        with patch.object(module.subprocess, "run", return_value=subprocess.CompletedProcess([], 1, b"", b"invalid")):
            self.assertEqual(self.request("/api/ocr", b"invalid")[0], 422)
        self.assertEqual(self.request("/api/ocr", b"")[0], 413)


if __name__ == "__main__":
    unittest.main()
