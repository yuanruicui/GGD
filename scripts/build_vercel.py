"""只发布三个前端文件，避免将 Python、配置或录音作为静态资源公开。"""
from pathlib import Path

root = Path(__file__).resolve().parents[1]
output = root / 'public'
output.mkdir(exist_ok=True)
for name in ('index.html', 'standalone.html', 'floorplans.js'):
    content = (root / 'web' / name).read_text()
    if name.endswith('.html'):
        content = content.replace('<head>', '<head><meta name="ggd-cloud-asr" content="doubao">', 1)
    (output / name).write_text(content)
