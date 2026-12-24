"""发布三个前端入口及版本化的静态 OCR 资源。"""
from pathlib import Path
import sys
import shutil

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from server.web_assets import web_content

output = root / 'public'
output.mkdir(exist_ok=True)
for name in ('index.html', 'standalone.html', 'floorplans.js'):
    content = web_content(name)
    if name.endswith('.html'):
        content = content.replace('<head>', '<head><meta name="ggd-cloud-asr" content="doubao"><meta name="ggd-ocr-assets" content="/assets/ocr/v1/">', 1)
    (output / name).write_text(content, encoding='utf-8')
shutil.copytree(root / 'assets' / 'ocr' / 'v1', output / 'assets' / 'ocr' / 'v1', dirs_exist_ok=True)
