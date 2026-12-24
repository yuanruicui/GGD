"""只发布三个前端文件，避免将 Python、配置或录音作为静态资源公开。"""
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from server.web_assets import web_content

output = root / 'public'
output.mkdir(exist_ok=True)
for name in ('index.html', 'standalone.html', 'floorplans.js'):
    content = web_content(name)
    if name.endswith('.html'):
        content = content.replace('<head>', '<head><meta name="ggd-cloud-asr" content="doubao">', 1)
    (output / name).write_text(content, encoding='utf-8')
