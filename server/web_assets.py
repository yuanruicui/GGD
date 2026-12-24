"""从同一份网页源码生成普通页面或可独立使用的 HTML。"""
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / 'web'
MAP_SCRIPT = '<script src="floorplans.js"></script>'


def web_content(name):
    if name not in ('index.html', 'floorplans.js', 'standalone.html'):
        raise ValueError('未知网页文件')
    if name != 'standalone.html':
        return (WEB / name).read_text(encoding='utf-8')
    page = web_content('index.html')
    if page.count(MAP_SCRIPT) != 1:
        raise ValueError('单文件版需要唯一的 floorplans.js 引用')
    return page.replace(MAP_SCRIPT, '<script>\n' + web_content('floorplans.js') + '\n</script>')
