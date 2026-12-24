"""浏览器真实 OCR。可选 GGD_ORT_DIR、GGD_OCR_MODEL 指定同版本缓存，避免重复下载。"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import threading
from playwright.sync_api import sync_playwright


def rows(page):
    page.locator('#runOcrBtn').click()
    page.wait_for_function("!document.querySelector('#runOcrBtn').disabled", timeout=150000)
    status = page.locator('#ocrStatus').inner_text()
    assert '识别完成' in status, status
    return page.locator('#ocrPreview input').evaluate_all('(xs)=>xs.map(x=>x.value)')


def upload(page, file):
    page.locator('#ocrFile').set_input_files(file)
    page.wait_for_function("document.querySelector('#ocrStatus').textContent.includes('原图已加载')")


with ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler,
        directory=Path(__file__).resolve().parents[1] / ('public' if os.getenv('GGD_BUNDLED_OCR') else 'web'))) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width':1440,'height':1000})
    if os.getenv('GGD_BUNDLED_OCR'):
        page.route('https://**/*',lambda r:r.abort())
    if os.getenv('GGD_ORT_DIR'):
        def serve_runtime(route):
            path = Path(os.environ['GGD_ORT_DIR']) / route.request.url.split('/')[-1]
            route.fulfill(path=path, content_type='application/wasm' if path.suffix=='.wasm' else 'text/javascript',
                          headers={'Access-Control-Allow-Origin':'*'})
        page.route('**/onnxruntime-web@1.20.1/dist/*', serve_runtime)
    if os.getenv('GGD_OCR_MODEL'):
        page.route('**/PP-OCRv6_rec_small.onnx', lambda r:r.fulfill(path=os.environ['GGD_OCR_MODEL'],
                   headers={'Access-Control-Allow-Origin':'*'}))
    # 普通网格无游戏卡片底色：暗字、亮字、纯数字及中间空格。
    sample=browser.new_page()
    sample.set_content('<style>*{box-sizing:border-box}body{margin:0}main{width:640px;display:grid;grid-template-columns:1fr 1fr}b{height:100px;display:grid;place-items:center;font:36px Arial;background:#fafafa;color:#222}b:last-child{background:#18304a;color:white}</style><main><b>Alpha</b><b></b><b>27</b><b>Bravo</b></main>')
    png=sample.locator('main').screenshot();sample.close()
    page.goto('http://127.0.0.1:'+str(server.server_port))
    page.locator('#ocrBtn').click()
    layout=page.locator('#ocrLayout');panel=page.locator('#ocrGridSettings')
    assert not panel.is_visible()
    layout.select_option('grid');assert panel.is_visible()
    page.locator('#ocrCols').fill('2');page.locator('#ocrSelfName').fill('本人')
    upload(page, {'name':'labels.png','mimeType':'image/png','buffer':png})
    assert (result:=rows(page))==['Alpha','','27','Bravo','本人'],result
    layout.select_option('auto');assert not panel.is_visible()
    assert page.locator('#ocrPreview input').count()==0
    print('PASS 手动 2×2 网格真实模型输出：',result)
    # 在有外边距的图片上重框、平移再拉角，最后通过模型验证 16 格顺序。
    sample=browser.new_page()
    numbers=[str(n) for n in range(21,37)]
    sample.set_content('<style>*{box-sizing:border-box}body{margin:0}main{width:800px;height:480px;background:white;padding:48px 80px}section{display:grid;grid-template-columns:12% 38% 25% 25%;grid-template-rows:46px 146px 96px 96px}b{display:grid;place-items:center;font:36px Arial}</style><main><section>'+''.join('<b>'+n+'</b>' for n in numbers)+'</section></main>')
    png16=sample.locator('main').screenshot();sample.close()
    layout.select_option('grid');page.locator('#ocrSixteen').click()
    upload(page,{'name':'16.png','mimeType':'image/png','buffer':png16})
    layer=page.locator('#ocrDragLayer')
    def drag(x,y,dx,dy):
        layer.scroll_into_view_if_needed();r=layer.bounding_box()
        point=lambda a,b:(r['x']+a*r['width'],r['y']+b*r['height'])
        page.mouse.move(*point(x,y));page.mouse.down();page.mouse.move(*point(dx,dy),steps=8);page.mouse.up()
    page.locator('#ocrRedraw').click();drag(.05,.05,.80,.80);drag(.33,.33,.38,.38)
    layer.scroll_into_view_if_needed()
    corner=page.locator('[data-corner="se"]').bounding_box();rect=layer.bounding_box()
    cx=corner['x']+corner['width']/2;cy=corner['y']+corner['height']/2
    right=float(page.locator('#ocrRight').input_value());bottom=float(page.locator('#ocrBottom').input_value())
    page.mouse.move(cx,cy);page.mouse.down()
    page.mouse.move(cx+(90-right)*rect['width']/100,cy+(90-bottom)*rect['height']/100,steps=8);page.mouse.up()
    assert abs(float(page.locator('#ocrLeft').input_value())-10)<1
    assert abs(float(page.locator('#ocrBottom').input_value())-90)<1,(rect,corner,bottom,page.locator('#ocrBottom').input_value())
    # 两条分隔尺各自从 25% 移到 12%，其余尺和外框不应移动。
    for axis in ['x','y']:
        ruler=page.locator(f'.ocr-ruler[data-axis={axis}][data-index="1"]')
        r=ruler.bounding_box();outer=page.locator('#ocrOutline').bounding_box()
        x=r['x']+(r['width']/2 if axis=='x' else 9);y=r['y']+(9 if axis=='x' else r['height']/2)
        page.mouse.move(x,y);page.mouse.down()
        page.mouse.move(x-(outer['width']*.13 if axis=='x' else 0),y-(outer['height']*.13 if axis=='y' else 0),steps=8);page.mouse.up()
        assert abs(float(ruler.get_attribute('aria-valuenow'))-12)<=1
        assert page.locator(f'.ocr-ruler[data-axis={axis}][data-index="2"]').get_attribute('aria-valuenow')=='50'
    page.locator('#ocrIncludesSelf').check();page.locator('#ocrSelfSeat').select_option('16')
    assert (result:=rows(page))==numbers,result
    print('PASS 不等宽、不等高 4×4：分别拖横尺和竖尺后，全部 16 格按序识别')
    page.locator('#ocrEven').click()
    assert page.locator('.ocr-ruler[data-axis=x]').first.get_attribute('aria-valuenow')=='25'
    layout.select_option('auto')
    page.locator('#ocrIncludesSelf').uncheck();page.locator('#ocrSelfSeat').select_option('0')
    if os.getenv('GGD_MEETING_SAMPLE'):
        upload(page,os.environ['GGD_MEETING_SAMPLE'])
        expected=['善志志々','老天奶','UCCU','桑拿','土豆雷','旺仔小拳头','淼淼','11','我杀人','何惜','梅里奥达斯','小Y','二麻','表弟','本人']
        assert (result:=rows(page))==expected,result
        layout.select_option('grid')
        for side,val in [('Left','0'),('Top','0'),('Right','100'),('Bottom','100')]:
            page.locator('#ocr'+side).evaluate('(el,v)=>{el.value=v;el.dispatchEvent(new Event("input",{bubbles:true}))}',val)
        page.locator('#ocrFifteen').click()
        assert (result:=rows(page))==expected,result
        print('PASS 真实 5×3 会议截图：自动与手动逐席识别出相同的 14 个昵称')
    browser.close();server.shutdown()
