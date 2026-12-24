"""先运行 python3 scripts/build_vercel.py，再用安装了 Playwright 的 Python 运行。"""
from pathlib import Path
from playwright.sync_api import sync_playwright


def verify(browser, width, filename):
    context = browser.new_context(viewport={"width": width, "height": 800})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto((Path(__file__).resolve().parents[1] / "public" / filename).as_uri() + "#live")
    show = page.locator("#reviewBtn")
    show.click()
    assert "还没有发言" in page.locator("#reviewList").inner_text()
    page.keyboard.press("Escape")
    for text in ["1号：我是工程师", "1号：我从餐厅到了厨房", "2号：我弃票", "3号：我看到5号在庭院", "1号：我回到餐厅"]:
        page.locator("#manualInput").fill(text)
        page.locator("#manualInput").press("Enter")
    show.click()
    notes = page.locator("#reviewNotes")
    board = page.locator("#reviewBoard")
    items = page.locator("#reviewList button")
    items.filter(has_text="我回到餐厅").click()
    assert "餐厅 → 厨房 → 餐厅" in notes.inner_text()
    assert board.locator(".floor-route").count() == 2
    items.filter(has_text="庭院").click()
    assert not board.locator(".floor-route").count()
    assert "3号目击5号在庭院" in notes.inner_text()
    assert board.locator(".review-step.witness").count() == 1
    items.filter(has_text="我从餐厅到了厨房").click()
    assert "1. 1号自报：餐厅" in notes.inner_text() and "2. 1号自报：厨房" in notes.inner_text()
    assert board.locator(".review-step").count() == 2
    assert board.locator(".floor-route").count() == 1
    assert not board.locator('.floor-pin.witness').count()
    prior = board.inner_html()
    items.filter(has_text="我弃票").click()
    assert "没有报点" in notes.inner_text() and board.inner_html() == prior
    items.filter(has_text="我是工程师").click()
    assert "本轮还没有报点" in notes.inner_text() and not board.locator(".floor-pin").count()
    if width < 768:
        page.locator("#reviewMapTitle").click()
        assert not board.is_visible()
        page.locator("#reviewMapTitle").click()
        assert board.is_visible()
        assert board.bounding_box()["y"] < items.first.bounding_box()["y"]
    else:
        assert board.bounding_box()["x"] > items.first.bounding_box()["x"]
    assert not page.evaluate("document.documentElement.scrollWidth>innerWidth")
    page.locator("#closeReview").click()
    assert not page.locator("#reviewDialog").is_visible()
    assert page.locator('#speechList .speech').filter(has_text="我是工程师").is_visible()
    assert not errors, errors
    context.close()
    print("PASS", width, filename, "空态、时点、路径、目击、无地点、布局与返回")


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    for size, name in [(1440, "index.html"), (390, "standalone.html"), (320, "index.html")]:
        verify(browser, size, name)
    browser.close()
