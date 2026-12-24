"""先运行 python3 scripts/build_vercel.py，再用安装了 Playwright 的 Python 运行。"""
from pathlib import Path
import json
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
    row=page.locator('#speechList .speech').filter(has_text="我是工程师")
    if width>=768:row.hover()
    row.get_by_role('button',name='校正',exact=True).click()
    draft=row.locator('textarea');draft.fill('我在图书馆')
    page.evaluate("window.testDraft=document.activeElement; GGD.commitSpeech('我在厨房','mic',GGD.state.players[1].id)")
    assert draft.input_value()=='我在图书馆' and draft.evaluate('el=>el===window.testDraft && el===document.activeElement')
    row.get_by_role('button',name='保存校正').click()
    row.locator('summary').click();assert '已校正' in row.inner_text() and '我是工程师' in row.inner_text()
    page.reload()
    show.click()
    items.filter(has_text="原文：我是工程师").click()
    assert '图书馆' in notes.inner_text()
    page.keyboard.press('Escape')
    row.locator('summary').click()
    page.once('dialog',lambda d:d.accept())
    row.get_by_role('button',name='恢复原文').click()
    assert not row.locator('summary').count()
    # 模拟归档 A，而 B 继续开会；旧局的昵称与地点别名只能从 A 解析。
    old = {"id":"old", "date":1700000000000, "meetingCount":2, "speechCount":2,
           "players":[{"id":"a1","name":"青竹"},{"id":"a2","name":"小麦"}],
           "settings":{"mapId":"bloodhaven","customLocations":{"bloodhaven":[{"name":"教堂","aliases":["老地方"]}]}},
           "roleNotes":[{"role":"侦探","playerId":"a2","meeting":2}],
           "speeches":[{"id":"s1","playerId":"a1","meeting":1,"mapId":"bloodhaven","text":"我在老地方"},
                       {"id":"s2","playerId":"a1","meeting":2,"mapId":"bloodhaven","text":"我看到小麦在太平间","originalText":"我看到小麦在医院"}]}
    archives=[old,dict(old,id="notes",speeches=[],speechCount=0),{"id":"legacy","date":1600000000000,"count":5}]
    page.evaluate("a=>localStorage.setItem('ggd_copilot_history_v1',JSON.stringify(a))",archives)
    page.reload()
    current=page.evaluate("JSON.stringify(GGD.state)")
    original=page.evaluate("localStorage.getItem('ggd_copilot_history_v1')")
    if width<768:
        page.locator("#moreBtn").click()
        page.locator("#moreHistoryBtn").click()
    else:
        page.locator("#historyBtn").click()
    assert "仅存摘要" in page.locator("#historyList").inner_text()
    page.locator('[data-review-history="notes"]').click()
    assert "侦探" in page.locator("#reviewRosterText").inner_text()
    assert "没有保存发言原文" in page.locator("#reviewList").inner_text()
    page.keyboard.press("Escape")
    page.locator('[data-review-history="old"]').click()
    assert "历史复盘 · 只读" in page.locator("#reviewTitle").inner_text()
    assert '原文：我看到小麦在医院' in page.locator("#reviewList").inner_text()
    assert not page.locator('#reviewDialog [data-edit-speech],#reviewDialog textarea').count()
    assert "1号目击2号在太平间" in notes.inner_text()
    items.filter(has_text="我在老地方").click()
    assert "1号自报：教堂" in notes.inner_text()
    assert not board.locator(".floor-pin.witness").count()
    assert page.evaluate("JSON.stringify(GGD.state)")==current
    page.evaluate("GGD.commitSpeech('本局继续记录','mic',GGD.state.players[1].id)")
    assert "本局继续记录" not in page.locator("#reviewList").inner_text()
    page.locator("#closeReview").click()
    assert page.locator("#historyModal").is_visible()
    with page.expect_download() as download:
        page.locator('[data-export-history="old"]').click()
    data=json.loads(Path(download.value.path()).read_text())["state"]
    assert data["players"][1]["name"]=="小麦" and data["roleNotes"][0]["role"]=="侦探" and len(data["speeches"])==2
    assert data["speeches"][1]["originalText"]=="我看到小麦在医院"
    assert page.evaluate("localStorage.getItem('ggd_copilot_history_v1')")==original
    page.locator('#historyModal .modal-close').click()
    assert page.evaluate("GGD.state.speeches.at(-1).text")=="本局继续记录"
    assert not errors, errors
    context.close()
    print("PASS", width, filename, "对照地图、历史只读隔离、后台发言、旧摘要与单局导出")


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    for size, name in [(1440, "index.html"), (390, "standalone.html"), (320, "index.html")]:
        verify(browser, size, name)
    browser.close()
