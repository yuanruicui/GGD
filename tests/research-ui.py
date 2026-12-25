"""隔离浏览器验证：GGD_TEST_URL 可指向本地前端，需安装 Playwright。"""
import asyncio
import os
from playwright.async_api import async_playwright


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel='chrome', headless=True)
        for width in (1440, 390, 320):
            context = await browser.new_context(viewport={'width': width, 'height': 900})
            page = await context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            await page.goto(os.environ.get('GGD_TEST_URL', 'http://localhost:8774/'))

            async def tab(name):
                if width < 768:
                    await page.locator(f'#mobileTabs [data-tab="{name}"]').click()

            await page.locator('#poolEdit').click()
            pool=page.locator('#poolInput')
            choices=page.locator('#poolSuggestions button')
            await pool.fill('jnd')
            assert await choices.all_text_contents()==['加拿大鹅']
            await pool.press('Enter')
            assert await pool.input_value()=='加拿大鹅'
            await pool.fill('侦探、加×2、鹈鹕')
            await pool.evaluate("(e)=>{e.setSelectionRange(4,4);e.click()}")
            assert await choices.all_text_contents()==['加拿大鹅']
            await choices.click()
            assert await pool.input_value()=='侦探、加拿大鹅×2、鹈鹕'
            await pool.fill('鸭')
            labels=await choices.all_text_contents()
            assert len(labels)>1 and all('鸭' in x for x in labels)
            await pool.fill('加拿大鹅、GCS×2')
            assert {'工程师','观察手'}<=set(await choices.all_text_contents())
            await choices.filter(has_text='工程师').click()
            await page.locator('#poolSave').click()
            assert await page.evaluate('GGD.state.settings.publicRoles')==['加拿大鹅','工程师','工程师']
            await tab('players')
            await page.locator('[data-role-player]').first.click()
            assert await page.locator('#roleModal input[type=text]').count() == 1
            await page.locator('#roleBrowse').click()
            assert await page.locator('#roleSearchResults button').count() == 83
            search = page.locator('#roleInput')
            results = page.locator('#roleSearchResults button')
            await search.fill('jnd')
            assert await results.all_text_contents() == ['加拿大鹅']
            await search.press('Enter')
            assert await page.locator('#roleInput').input_value() == '加拿大鹅'
            await search.fill('不存在的名称')
            assert await results.count() == 0
            assert '没有匹配' in await page.locator('#roleSearchStatus').inner_text()
            assert await search.input_value() == '不存在的名称'
            await search.fill('警')
            assert await results.all_text_contents() == ['警长']
            await results.click()
            assert await page.locator('#roleInput').input_value() == '警长'
            await page.locator('#roleBrowse').click()
            await results.filter(has_text='剑士').click()
            assert '首次触碰' in await page.locator('#roleReference').inner_text()
            assert '1840944183774560' in await page.locator('#roleReference a').get_attribute('href')
            await page.locator('#roleBrowse').click()
            await results.filter(has_text='观察手').click()
            assert '待' in await page.locator('#roleReference').inner_text()
            await page.locator('#roleInput').fill('Wereduck')
            assert 'Trick or Treat' in await page.locator('#roleReference').inner_text()
            await page.locator('#saveRoleBtn').click()
            assert '标记：狼鸭' in await page.locator('#playersGrid').inner_text()
            await page.reload()
            await tab('players')
            assert '标记：狼鸭' in await page.locator('#playersGrid').inner_text()
            await tab('map')
            assert await page.locator('#mapSelect option').count() == 14
            await page.locator('#mapSelect').select_option('upstairs')
            await page.get_by_text('地图机制与资料状态', exact=True).click()
            assert '人数阈值' in await page.locator('#mapReference').inner_text()
            assert '暂无底图' in await page.locator('#mapAttribution').inner_text()
            assert not await page.evaluate('document.documentElement.scrollWidth > innerWidth')
            await tab('live')
            await page.locator('#manualInput').fill('地狱火和冲锋骑士')
            await page.locator('#manualInput').press('Enter')
            await tab('analysis')
            assert '规则参考' in await page.locator('#evidenceList').inner_text()
            assert '不计入嫌疑分' in await page.locator('#evidenceList').inner_text()
            assert not await page.locator('#suspicionList').is_visible()
            await tab('live')
            await page.evaluate("GGD.state.players[1].name='小七'")
            await page.locator('#handoffSeat').select_option(index=1)
            assert await page.locator('#mobileNextBtn').inner_text()=='下一位：小七'
            await page.locator('#mobileNextBtn').click()
            assert '小七' in await page.locator('#activeSpeakerName').inner_text()
            await page.locator('#manualInput').fill('我是侦探。过麦')
            await page.locator('#manualInput').press('Enter')
            assert '3号' in await page.locator('#activeSpeakerName').inner_text()
            assert '小七 新报：侦探' in await page.locator('#roundChanges').inner_text()
            await page.locator('#roundChanges [data-goto]').first.click()
            page.on('dialog',lambda d:d.accept())
            await page.locator('#demoBtn').click()
            hint=page.locator('[data-confirm-alias="霜雪"]').first
            await hint.wait_for()
            await hint.click()
            def match():
                return page.evaluate("GGD.analysis.claims.some(c=>c.type==='sawAt'&&c.targetId==='demo_7'&&c.speechId===GGD.state.speeches[0].id)")
            assert await match()
            await page.locator('#aliasManage').click()
            await page.locator('[data-remove-alias="霜雪"]').click()
            assert not await match()
            await page.locator('[data-close="aliasModal"]').click()
            assert not await page.evaluate('document.documentElement.scrollWidth > innerWidth')
            assert not errors, errors
            await context.close()
            print(f'PASS {width}px: 83职业/14地图、来源、别名保存刷新、地图资料、规则提示、无溢出与页面错误')
        await browser.close()


asyncio.run(main())
