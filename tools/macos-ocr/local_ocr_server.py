"""Mac 本机高精度版：python3 local_ocr_server.py。无第三方 Python 依赖。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from server.web_assets import web_content
MAX_IMAGE_BYTES = 32 * 1024 * 1024


def compile_ocr():
    source = Path(__file__).with_name("local-ocr.swift")
    version = hashlib.sha256(source.read_bytes() + platform.mac_ver()[0].encode()).hexdigest()[:16]
    cache = Path(tempfile.gettempdir()) / ("ggd-ocr-" + str(os.getuid()))
    cache.mkdir(mode=0o700, exist_ok=True)
    if cache.is_symlink() or cache.stat().st_uid != os.getuid():
        raise RuntimeError("本机识别缓存目录无效")
    binary = cache / ("vision-" + version)
    if not binary.exists():
        print("首次启动正在准备 macOS 识别程序，请稍候…", flush=True)
        with tempfile.TemporaryDirectory(dir=cache) as temporary:
            output = Path(temporary) / "vision"
            subprocess.run(["xcrun", "swiftc", str(source), "-o", str(output)], check=True, timeout=180)
            output.replace(binary)
    return binary


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send_bytes(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Connection", "close")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def send_json(self, status, data):
        self.send_bytes(status, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def allowed(self):
        hosts = {"127.0.0.1:" + str(self.server.server_port), "localhost:" + str(self.server.server_port)}
        origin = self.headers.get("Origin")
        if self.headers.get("Host") not in hosts or (origin and origin not in {"http://" + h for h in hosts}):
            self.send_json(403, {"error": "仅接受本机页面请求"})
            return False
        return True

    def do_GET(self):
        if not self.allowed():
            return
        route = self.path.split("?", 1)[0]
        files = {"/": "index.html", "/index.html": "index.html", "/standalone.html": "standalone.html", "/floorplans.js": "floorplans.js"}
        if route not in files:
            self.send_json(404, {"error": "页面不存在"})
            return
        data = web_content(files[route]).encode('utf-8')
        html = files[route].endswith(".html")
        if html:
            data = data.replace(b"<head>", b'<head><meta name="ggd-local-ocr" content="apple-vision">', 1)
        self.send_bytes(200, data, "text/html; charset=utf-8" if html else "text/javascript; charset=utf-8")

    def do_POST(self):
        if not self.allowed():
            return
        if self.path != "/api/ocr":
            self.send_json(404, {"error": "接口不存在"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length < 1 or length > MAX_IMAGE_BYTES or self.headers.get("Transfer-Encoding"):
            self.send_json(413, {"error": "请选择不超过 32 MB 的图片"})
            return
        if not self.server.ocr_lock.acquire(blocking=False):
            self.send_json(503, {"error": "上一张截图仍在识别，请稍后重试"})
            return
        try:
            self.connection.settimeout(30)
            body = self.rfile.read(length)
            if len(body) != length:
                self.send_json(400, {"error": "图片传输不完整"})
                return
            with tempfile.TemporaryDirectory(prefix="ggd-image-") as temporary:
                image = Path(temporary) / "input-image"
                image.write_bytes(body)
                process = subprocess.run([str(self.server.ocr_binary), str(image)], capture_output=True, timeout=90)
            if process.returncode:
                self.send_json(422, {"error": "本机识别失败，请检查图片格式和尺寸"})
                return
            result = json.loads(process.stdout)
            self.send_json(200, result)
        except (subprocess.TimeoutExpired, TimeoutError):
            self.send_json(504, {"error": "本机识别超时，请稍后重试"})
        except Exception:
            self.send_json(500, {"error": "本机识别异常，请重新启动高精度版"})
        finally:
            self.server.ocr_lock.release()


def main():
    parser = argparse.ArgumentParser(description="鹅鸭杀本机高精度识别")
    parser.add_argument("--port", type=int, default=8773)
    parser.add_argument("--no-open", action="store_true")
    args = parser.parse_args()
    if platform.system() != "Darwin":
        parser.error("高精度模式需要 macOS；其他系统可使用 standalone.html 的浏览器识别")
    binary = compile_ocr()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    server.ocr_binary = binary
    server.ocr_lock = threading.Lock()
    url = "http://127.0.0.1:" + str(server.server_port)
    print("高精度版已就绪：" + url + "\n截图只在本机处理。关闭终端或按 Ctrl+C 停止。", flush=True)
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
