"""本地 Chrome：验证真实行间距、鼠标/触摸、取消、过麦与刷新。"""
from pathlib import Path
from playwright.sync_api import sync_playwright


def verify(browser, width, filename):
    touch = width < 768
    context = browser.new_context(viewport={"width": width, "height": 900}, has_touch=touch)
    page = context.new_page()
    page.goto((Path(__file__).resolve().parents[1] / "public" / filename).as_uri() + "#players")
    cards = page.locator("#playersGrid .player")
    handles = cards.locator(".order-handle")
    ids = page.evaluate("GGD.state.players.map(p=>p.id)")
    cdp = context.new_cdp_session(page) if touch else None

    def drag(outside):
        handle, third, fourth = [el.bounding_box() for el in (handles.first, cards.nth(2), cards.nth(3))]
        x = handle["x"] + handle["width"] / 2
        y = handle["y"] + handle["height"] / 2
        end = (third["y"] + third["height"] + fourth["y"]) / 2
        end_x = fourth["x"] - 18 if outside else x
        if touch:
            for i in range(17):
                cdp.send("Input.dispatchTouchEvent", {"type": "touchMove" if i else "touchStart",
                         "touchPoints": [{"x": x + (end_x-x)*i/16, "y": y + (end-y)*i/16}]})
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        else:
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(end_x, end, steps=16)
            page.mouse.up()

    drag(True)
    assert handles.all_text_contents()[:4] == ["1", "2", "3", "4"]
    drag(False)
    assert handles.all_text_contents()[:4] == ["2", "3", "1", "4"]
    page.reload()
    assert handles.all_text_contents()[:4] == ["2", "3", "1", "4"]
    assert page.evaluate("GGD.state.players.map(p=>p.id)") == ids
    page.locator("#nextSpeakerBtn").click()
    assert page.evaluate("GGD.state.activeSpeakerId") == ids[2]
    context.close()
    print(f"PASS {width}px {filename}: 拖出取消、行间插入、刷新保留、下一位按新顺序")


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    for width, filename in [(1440, "index.html"), (390, "standalone.html")]:
        verify(browser, width, filename)
    browser.close()
