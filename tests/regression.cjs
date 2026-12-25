// 运行：node tests/regression.cjs。无需第三方依赖，不访问真实麦克风。
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../web/index.html'),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const elements=new Map(), storage=new Map(),timers=new Map();let timerId=0;
function node(){return {innerHTML:'',textContent:'',value:'',options:[],style:{},dataset:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},appendChild(){},remove(){},click(){},addEventListener(){},scrollIntoView(){},focus(){},select(){},get clientWidth(){return 0},querySelector(){return null}};}
const document={querySelector(s){if(!elements.has(s))elements.set(s,node());return elements.get(s)},querySelectorAll(){return []},addEventListener(){},createElement:node,body:{dataset:{},appendChild(){}}};
class SR{start(){this.onstart?.()}abort(){this.onend?.()}}
const ctx={console,document,navigator:{},location:{hash:''},confirm:()=>true,Blob,URL,Date,Map,Set,Math,JSON,TextDecoder,
  setTimeout(fn,ms){timers.set(++timerId,{fn,ms});return timerId},clearTimeout(id){timers.delete(id)},setInterval(){},
  localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},SpeechRecognition:SR};
ctx.window=ctx;ctx.matchMedia=()=>({matches:false});ctx.scrollTo=()=>{};
const inject=`window.TEST={
 reset(){stopMic(true);state=defaultState();state.players=buildPlayers(8);state.activeSpeakerId=state.players[0].id;state.settings.scene='pc';mapRound='current';mapPlayer='';mapSource='all';mapCursor=null;history=[];analysis=emptyAnalysis();selfProfile={name:'',seat:0,included:false};ocrRawResults=null;ocrPreviewRows=[];ocrRosterError='';renderAll();},
 get state(){return state},get analysis(){return analysis},get recog(){return recog},applyTurnOrder,moveSpeaker,toggleAlive,reorderSpeaker,speakersInOrder,playersInTurnOrder,bindPlayerOrderDrag,selectScene,
 commitSpeech,extractClaims,normalizeGame,renderAll,renderHistory,beginMeeting,endMeeting,startMeeting,startMic,stopMic,advanceSpeaker,assignSpeech,deleteSpeech,newGame,setupDemo,startDemo,stopDemo,archiveGame,loadState,importCurrentGame,exportCurrentGame,locationClaims,
 get history(){return history},get listening(){return wantListen},DEMO_CASES,nextDemo,correctSpeech,parsePublicRoles,currentRoleClaims,renderRoleSearch,setRound(v){mapRound=v},setMap(v){state.settings.mapId=v},setPlayer(v){mapPlayer=v},scheduleTurnPause,mapTracking,renderFloorplan,showMapRoom,
 setPlayerAlias,aliasHints,saveRoleNote,deleteRoleNote,canonicalRole,roleNames,openRoleModal,renderRoleReference,MAPS,RULE_REFERENCES,searchRoles,ROLE_PINYIN,openRosterModal,applyRosterNames,parseRosterText,setPlayerCount,
 readCloudAuth,renderRecorder,cloudHotwords,cloudSocketUrl,applyCloudResult,finishCloudRecording,completeCloud,connectCloudChannel,setupCloudAudio,startCloudRecognition,captureDesktopAudio,audioInputHelp,endDesktopSharing,CLOUD_WORKLET,setCloud(s){cloudSession=s;wantListen=true;state.meetingActive=true;},
 ocrLineCandidates,ocrRegions,invalidateOcr,renderOcrPreview,trackRecognitionSupported,prepareAudio,detectOcrCards,selectedOcrRegions,nativeOcrResults,runOcr,applyOcrNames,confirmOcrPlayerCount,portableCharacters,decodePortableText,portableTensor,
 setOcrImage(image,cards){ocrImage=image;ocrCards=cards},get audioSession(){return audioSession},setPortableSession(value){portableSessionPromise=value},
 composeOcrRoster,setOcrResults,loadSelfProfile,saveSelfProfile,refreshOcrRoster,get selfProfile(){return selfProfile},setSelfProfile(p){selfProfile=p},get ocrRows(){return ocrPreviewRows},get ocrRawResults(){return ocrRawResults}
};`;
vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'../web/floorplans.js'),'utf8'),ctx);vm.runInContext(script.replace('document.addEventListener(\'DOMContentLoaded\', init);',inject),ctx);
const t=ctx.TEST;let passed=0;
function test(name,fn){t.reset();fn();passed++;console.log('PASS',name)}
function say(seat,text,source='manual'){return t.commitSpeech(text,source,t.state.players[seat-1].id)}
const research=fs.readFileSync(path.join(__dirname,'fixtures/话术与情景.md'),'utf8');
test('公开名额按别名和数量核对，撤回认领与改口后重算，笔记不占位',()=>{
  const pool=t.parsePublicRoles('Detective×2、静音鸭，鹈鹕\n自定义观察员');
  assert.equal(pool.join(','),'侦探,侦探,静语者,鹈鹕,自定义观察员');
  assert.throws(()=>t.parsePublicRoles('侦探×17'));assert.throws(()=>t.parsePublicRoles('侦探×0'));
  t.state.settings.publicRoles=pool;t.saveRoleNote(t.state.players[4].id,'侦探');
  say(1,'我是侦探');say(1,'我是侦探');say(2,'我是侦探');
  const clash=()=>t.analysis.evidence.some(e=>e.type==='身份撞车'&&e.title.includes('侦探'));
  assert(!clash());assert(elements.get('#poolBoard').innerHTML.includes('已认齐'));
  say(3,'我是侦探');assert(clash());assert(elements.get('#poolBoard').innerHTML.includes('超出 1 席'));
  say(2,'我不是侦探');assert(!clash());say(1,'我是工程师');assert(elements.get('#poolBoard').innerHTML.includes('还缺 1 席'));
  say(4,'我是自定义观察员');assert(t.analysis.claims.some(c=>c.role==='自定义观察员'));
  assert.equal(t.normalizeGame(t.state).settings.publicRoles.join(','),pool.join(','));
  t.newGame();assert.equal(t.state.settings.publicRoles.length,0);assert.equal(t.history[0].settings.publicRoles.length,5);
});
test('单走分清自述、目击和路段，不从碰面或否认同行推断阵营',()=>{
  say(5,'这轮我单走');assert.equal(t.locationClaims().length,0);
  assert(t.analysis.claims.some(c=>c.type==='soloSelf'&&c.soloTime==='这轮'));
  say(5,'我从餐厅一个人走到厨房，后来在门口碰到2号。');say(5,'后来我到了庭院');
  assert(t.analysis.claims.some(c=>c.type==='encounter'&&c.targetId===t.state.players[1].id&&c.loc==='门口'));
  assert(!t.analysis.claims.some(c=>c.type==='together'));
  t.setPlayer(t.state.players[4].id);
  assert.equal(t.mapTracking(t.locationClaims()).segments.map(s=>s.solo?'单走':'普通').join(','),'单走,普通');
  t.setPlayer('');say(3,'报警前我看见5号一个人在厨房');
  const c=t.analysis.claims.find(x=>x.type==='soloSeen');
  assert.equal(c.speakerId,t.state.players[2].id);assert.equal(c.targetId,t.state.players[4].id);assert.equal(c.loc,'厨房');
  assert(t.locationClaims().some(x=>x.type==='sawAt'&&x.solo&&x.targetId===c.targetId));
  assert(!t.analysis.claims.some(x=>x.type==='soloSelf'&&x.speakerId===c.speakerId));
  assert([...t.analysis.scores.values()].every(n=>n===0));
  for(const text of ['我没和2号在一起','我不是一个人走','我看见一个人在厨房','5号说，我单走','如果我一个人在厨房','我好像看见5号一个人','梦里我一个人在厨房','我一个人吗？']){
    assert(!t.extractClaims(text,c.speakerId,1,'s').some(x=>['soloSelf','soloSeen'].includes(x.type)),text);
  }
});
test('单走核对必须同轮同图同地同时；手动补记不冒充口供',()=>{
  const one=say(5,'报警时我独自在厨房'),other=say(2,'报警时我和5号一起在餐厅');
  const checks=()=>t.analysis.evidence.filter(e=>e.type==='独处与同行待核对');
  assert.equal(checks().length,0);t.correctSpeech(other,'报警前我和5号一起在厨房');assert.equal(checks().length,0);
  t.correctSpeech(other,'报警时我和5号一起在厨房');
  assert.equal(checks().length,1);assert(checks()[0].informational);assert.equal(checks()[0].quotes.length,2);
  t.correctSpeech(one,'报警时我在厨房',t.state.players[4].id);assert.equal(checks().length,0);
  const restored=t.normalizeGame(t.state);assert.equal(restored.speeches[0].soloNoteId,t.state.players[4].id);
  assert(!t.analysis.claims.some(c=>c.type==='soloSelf'));
});
test('原位校正保留身份、时点与首次原文，重新解析但不执行切人指令',()=>{
  const sp=say(1,'我验了3号有刀，我在餐厅'),before={...sp},active=t.state.activeSpeakerId;
  const changed='我验了3号没刀，我在厨房';
  assert(!t.correctSpeech(sp,'  '));assert(t.correctSpeech(sp,changed));
  for(const k of ['id','playerId','ts','mapId','meeting','source'])assert.equal(sp[k],before[k]);
  assert.equal(t.state.speeches.length,1);assert.equal(sp.originalText,before.text);
  assert.equal(t.analysis.claims.find(c=>c.type==='check').outcome,'无刀');
  assert.deepEqual(Array.from(t.locationClaims(),c=>c.loc),['厨房']);
  t.correctSpeech(sp,'过麦');assert.equal(t.state.activeSpeakerId,active);assert.equal(sp.originalText,before.text);
  t.loadState();const saved=t.state.speeches[0];assert.equal(saved.originalText,before.text);
  t.correctSpeech(saved,saved.originalText);assert(!('originalText' in saved));
  assert.equal(t.analysis.claims.find(c=>c.type==='check').outcome,'有刀');
});
test('补述进厨房前的位置不会把走廊画成下一站；真正折返仍连线',()=>{
  t.setPlayer(t.state.players[0].id);say(1,'我从餐厅经过走廊再到厨房。进厨房之前，我在走廊遇见了阿明。');
  const points=t.locationClaims(),tr=t.mapTracking(points);
  assert(points.at(-1).recalled);assert.equal(tr.latest[0].loc,'厨房');assert.equal(tr.segments.length,2);
  assert.equal(elements.get('#mapRoute').textContent.split('→').length,3);
  assert(elements.get('#mapTimeline').innerHTML.includes('回忆，不连线'));
  say(1,'后来我又回到走廊');assert.equal(t.mapTracking(t.locationClaims()).segments.length,3);
  assert.equal(t.mapTracking(t.locationClaims()).latest[0].loc,'走廊');
});
test('归档写满时当前局仍可恢复；腾出空间后重试才清局',()=>{
  say(1,'我是警长');t.saveRoleNote(t.state.players[1].id,'工程师');
  const saved=storage.get('ggd_copilot_state_v3'),oldWrite=ctx.localStorage.setItem;
  try {
    ctx.localStorage.setItem=(k,v)=>{if(k==='ggd_copilot_history_v1')throw Error('空间不足');oldWrite(k,v);};
    t.newGame();assert.equal(t.state.speeches.length,1);assert.equal(t.history.length,0);
    assert.equal(storage.get('ggd_copilot_state_v3'),saved);t.loadState();assert.equal(t.state.roleNotes[0].role,'工程师');
  } finally {ctx.localStorage.setItem=oldWrite;}
  t.newGame();assert.equal(t.state.speeches.length,0);
  const records=JSON.parse(storage.get('ggd_copilot_history_v1'));assert.equal(records.length,1);
  assert.equal(records[0].speeches[0].text,'我是警长');assert.equal(records[0].roleNotes[0].role,'工程师');
});
test('只有职业笔记的新局也归档，改过笔记的快照不误去重',()=>{
  t.saveRoleNote(t.state.players[0].id,'警长');t.archiveGame();t.archiveGame();assert.equal(t.history.length,1);
  t.saveRoleNote(t.state.players[0].id,'侦探');t.newGame();assert.equal(t.history.length,2);assert.equal(t.history[0].roleNotes[0].role,'侦探');
});
test('批量名单保留空席和数字昵称，已有发言的编号归属不动',()=>{
  const ids=t.state.players.map(p=>p.id);t.state.players[1].name='小七';t.state.players[3].name='11';say(2,'我在厨房');
  t.openRosterModal();assert(t.applyRosterNames(t.parseRosterText(elements.get('#rosterInput').value)));
  assert.equal(t.state.players.map(p=>p.name).join('|'),'|小七||11||||');assert.equal(t.state.speeches[0].playerId,ids[1]);
  assert.equal(t.state.players.map(p=>p.id).join(','),ids.join(','));
  assert.equal(t.parseRosterText('阿明\n11\n小七\n\n007').join('|'),'阿明|11|小七||007');
  assert.throws(()=>t.parseRosterText('1 小七\n1号：阿明'));assert.throws(()=>t.parseRosterText('17号：阿明'));
  t.reset();t.applyRosterNames(t.parseRosterText('3号：007\n1 阿明'));assert.equal(t.state.players.slice(0,3).map(p=>p.name).join('|'),'阿明||007');
});
test('零发言有职业笔记时取消改人数保留原席位，确认后才重置',()=>{
  const id=t.state.players[0].id;t.saveRoleNote(id,'警长');let prompts=0;const old=ctx.confirm;
  try {
    ctx.confirm=()=>{prompts++;return false;};t.setPlayerCount(9);
    assert.equal(prompts,1);assert.equal(t.state.players.length,8);assert.equal(t.state.roleNotes[0].playerId,id);
    ctx.confirm=()=>true;t.setPlayerCount(9);assert.equal(t.state.players.length,9);assert.equal(t.state.roleNotes.length,0);
  } finally {ctx.confirm=old;}
});
test('否认开枪、归属和他人身份不当作否认自己职业',()=>{
  say(1,'我是警长');
  for(const text of ['不是警长开的枪','不是警长的刀','我不是警长的保镖','2号不是警长'])say(1,text);
  assert(!t.analysis.claims.some(c=>c.type==='roleDeny'));assert.equal(t.analysis.scores.get(t.state.players[0].id),0);
  say(1,'我绝对不是警长啊');assert(t.analysis.claims.some(c=>c.type==='roleDeny'&&c.role==='警长'));assert.equal(t.analysis.scores.get(t.state.players[0].id),18);
});
test('内置职业均支持拼音首字母和全拼，单字仅匹配职业名',()=>{
  for(const r of t.roleNames()){
    assert(Object.hasOwn(t.ROLE_PINYIN,r),r);
    const syllables=t.ROLE_PINYIN[r].split('.');assert.equal(syllables.length,[...r].length,r);
    assert(t.searchRoles(syllables.map(s=>s[0]).join('')).includes(r),r);
    assert(t.searchRoles(syllables.join('')).includes(r),r);
  }
  for(const [q,r] of [[' JND ','加拿大鹅'],['ＪＮＤ','加拿大鹅'],['jingzhang','警长'],['sheriff','警长'],['灵媒','通灵']])assert.equal(t.searchRoles(q).join(','),r);
  assert.equal(t.searchRoles('警').join(','),'警长');
  assert(t.searchRoles('鸭').every(r=>r.includes('鸭')));assert.equal(t.searchRoles('无此职业').length,0);
  t.state.settings.customRoles=['特警队长'];assert.equal(t.searchRoles('警').join(','),'警长,特警队长');
});
const phraseRules=['standing','standing','standing','standing','standing','standing','linked','pod','linked','linked','lost','linked','magpie','cuckoo','dream','dream','gravy','cuckoo','corruption','manor','carnival','upstairs','upstairs','upstairs','dream','corruption'];
for(const line of research.split('\n').filter(l=>/^\| T\d+ /.test(l))){
  const [,code,text]=line.split('|').map(x=>x.trim()),n=Number(code.slice(1));
  test(`${code}：保留原话与规则参考，不当作确认事件`,()=>{
    t.setMap(n===8?'eagleton':n===20?'mallard':n===21?'carnival':[15,22,23,24].includes(n)?'upstairs':'mallard');
    say(1,text);assert.equal(t.state.speeches[0].text,text);
    const refs=t.analysis.evidence.filter(e=>e.type==='规则参考');
    assert(refs.some(e=>e.id.endsWith(':'+phraseRules[n-1])),code);
    assert(refs.every(e=>e.informational&&e.quotes[0].text===text));
    assert([...t.analysis.scores.values()].every(s=>s===0),code+' 意外加分');
    const expected={3:'剑士',15:'清醒梦者',25:'渡鸦'}[n];
    assert.equal(t.analysis.claims.filter(c=>c.type==='role').map(c=>c.role).join(','),expected||'',code+' 自报');
    assert(!t.analysis.claims.some(c=>['kill','sawAt'].includes(c.type)),code+' 误提取实体');
    if(n===15)assert(!t.analysis.claims.some(c=>c.type==='selfLoc'));
    if(n===10){assert(t.analysis.claims.some(c=>c.type==='roleDeny'&&c.role==='寄生虫'));assert(t.analysis.claims.some(c=>c.type==='vote'&&c.targetId===t.state.players[2].id));}
    if(n===25)assert(t.analysis.claims.some(c=>c.type==='roleDeny'&&c.role==='乌鸦'));
  });
}
const scenarioMaps=['mallard','eagleton','mallard','upstairs','upstairs'];
const scenarioRefs=[['standing'],['linked','pod'],['lost'],['upstairs'],['dream']];
for(const [i,block] of [...research.matchAll(/【情景 S\d+】([\s\S]*?)```/g)].entries()){
  test(`S0${i+1}：多人情景只按可证实的说法分析`,()=>{
    t.setMap(scenarioMaps[i]);
    for(const [,seat,text] of block[1].matchAll(/第1轮，(\d+)号：“([^”]+)”/g))say(Number(seat),text);
    assert(t.state.speeches.length>0);
    for(const rule of scenarioRefs[i])assert(t.analysis.evidence.some(e=>e.type==='规则参考'&&e.id.endsWith(':'+rule)),rule);
    if(i!==2){assert([...t.analysis.scores.values()].every(s=>s===0));assert(!t.analysis.claims.some(c=>c.type==='kill'));}
    else {assert(t.analysis.claims.some(c=>c.type==='kill'));assert.equal(t.analysis.scores.get(t.state.players[2].id),0);}
    assert(t.state.players.every(p=>p.alive));
  });
}
test('14 项地图、83 项职业覆盖，旧地图与独立名称保持兼容',()=>{
  assert.equal(t.MAPS.length,14);assert.equal(t.roleNames().length,83);
  assert.equal(t.MAPS.find(m=>m.id==='upstairs').rooms.length,0);
  assert.equal(t.MAPS.find(m=>m.id==='mallard').rooms.length,15);
  assert(t.MAPS.find(m=>m.id==='mallardon').name.includes('旧称哥斯拉'));
  for(const [alias,name] of [['Wereduck','狼鸭'],['Camo Duck','迷彩鸭'],['Spotter','观察手'],['Raven','渡鸦'],['Crow','乌鸦']])assert.equal(t.canonicalRole(alias),name);
  t.setMap('upstairs');t.saveRoleNote(t.state.players[0].id,'Wereduck');t.loadState();
  assert.equal(t.state.settings.mapId,'upstairs');assert.equal(t.state.roleNotes[0].role,'狼鸭');
  t.openRoleModal(t.state.players[0].id);assert(elements.get('#roleReference').innerHTML.includes('Trick or Treat'));
  assert(elements.get('#mapReference').innerHTML.includes('人数阈值'));
});
test('地图机制按发言所属地图隔离，跨轮重算不套当前地图',()=>{
  t.setMap('mallard');say(1,'地狱火、骑士和恢复舱，氦气与老虎');
  assert(!t.analysis.evidence.some(e=>e.type==='规则参考'));
  t.setMap('upstairs');say(2,'地狱火与冲锋骑士');
  assert.equal(t.analysis.evidence.filter(e=>e.type==='规则参考').length,1);
  t.setMap('carnival');say(3,'氦气转盘和老虎');
  const refs=t.analysis.evidence.filter(e=>e.type==='规则参考');assert.equal(refs.length,2);
  assert(refs.some(e=>e.id.endsWith(':upstairs')));assert(refs.some(e=>e.id.endsWith(':carnival')));
});
test('梦境跨逗号不写物理目击，句号后实体话术恢复',()=>{
  say(1,'梦游时我在餐厅，然后去了厨房，看到2号在厨房。看到3号在餐厅');
  assert(!t.analysis.claims.some(c=>c.type==='selfLoc'));
  const seen=t.analysis.claims.filter(c=>c.type==='sawAt');assert.equal(seen.length,1);assert.equal(seen[0].targetId,t.state.players[2].id);
});
test('普通席位和昵称转述不切换发言人，明确冒号前缀仍可归属',()=>{
  const first=t.state.players[0].id;t.state.players[1].name='小明';
  for(const raw of ['2号说，我是剑士','2号说他是剑士','小明说，我是警长']){
    t.state.activeSpeakerId=first;t.commitSpeech(raw,'mic');
    assert.equal(t.state.speeches.at(-1).playerId,first);assert.equal(t.state.speeches.at(-1).text,raw);
  }
  assert(!t.analysis.claims.some(c=>c.type==='role'));
  t.commitSpeech('2号说：我是剑士','manual');assert.equal(t.state.speeches.at(-1).playerId,t.state.players[1].id);
});
test('梦中吞人、钻管道不写成现实行为',()=>{
  say(1,'梦游时我被2号吞了，我刚才钻了管道');
  assert(!t.analysis.claims.some(c=>['eat','ability','vent'].includes(c.type)));
  assert([...t.analysis.scores.values()].every(s=>s===0));
});
test('规则卡不改变原始 ASR，兼容医师不触发重复身份',()=>{
  say(1,'我是医师');say(2,'我是医师');assert([...t.analysis.scores.values()].every(s=>s===0));
  for(const raw of ['洗却','肉质','提狐','马拉多','楼上']){say(1,raw);assert.equal(t.state.speeches.at(-1).text,raw);}
  assert(!t.analysis.evidence.some(e=>e.type==='规则参考'));
});
test('手动职业在席位和档案同步显示，修改、删除不会影响自报或评分',()=>{
  const id=t.state.players[0].id;say(1,'我是工程师');const score=t.analysis.scores.get(id);
  assert(t.saveRoleNote(id,'侦探'));assert(elements.get('#playersGrid').innerHTML.includes('标记：侦探'));
  assert(elements.get('#playersGrid').innerHTML.includes('自称 工程师'));
  assert(elements.get('#roleBoard').innerHTML.includes('手动笔记：侦探'));
  assert(!t.analysis.claims.some(c=>c.role==='侦探'));assert.equal(t.analysis.scores.get(id),score);
  t.saveRoleNote(id,'警长');assert(!elements.get('#playersGrid').innerHTML.includes('标记：侦探'));
  t.deleteRoleNote(t.state.roleNotes[0].id);assert(!elements.get('#playersGrid').innerHTML.includes('标记：警长'));
  assert(elements.get('#playersGrid').innerHTML.includes('自称 工程师'));
});
test('手动职业清空、别名、自定义、刷新恢复及转义',()=>{
  const id=t.state.players[0].id;assert(!t.saveRoleNote('不存在','警长'));
  t.saveRoleNote(id,'静音鸭');assert.equal(t.state.roleNotes[0].role,'静语者');
  t.loadState();t.renderAll();assert(elements.get('#playersGrid').innerHTML.includes('标记：静语者'));
  t.saveRoleNote(id,'<img onerror=alert(1)>');assert(!elements.get('#playersGrid').innerHTML.includes('<img onerror='));
  assert(t.roleNames().includes('<img onerror=alert(1)>'));
  t.saveRoleNote(id,'');assert.equal(t.state.roleNotes.length,0);assert(!elements.get('#playersGrid').innerHTML.includes('标记：'));
});
test('职业池按阵营列出并保留模式、自定义与英文别名',()=>{
  t.state.settings.customRoles=['自定义身份'];t.openRoleModal(t.state.players[0].id);
  t.renderRoleSearch('all');const options=elements.get('#roleSearchResults').innerHTML;
  for(const name of ['鹅阵营','鸭阵营','中立阵营','腐化模式','自定义身份','巫医','寄生虫','剑士'])assert(options.includes(name),name);
  for(const [alias,role] of [['灵媒','通灵'],['静音鸭','静语者'],['食尸鸭','食鸟鸭'],['大嘴','鹈鹕'],['Witch Doctor','巫医'],['Carrier','携带者'],['Swordsman','剑士'],['Clown','小丑'],['Dodo','呆呆鸟']])assert.equal(t.canonicalRole(alias),role);
  assert.notEqual(t.canonicalRole('小丑'),t.canonicalRole('呆呆'));assert.notEqual(t.canonicalRole('验尸官'),t.canonicalRole('殡仪员'));
});
test('跳身份、底牌、这把拿牌和中英文职业统一',()=>{
  for(const [text,role] of [['我跳警长','警长'],['我报个工程师','工程师'],['我底牌是大白鹅','鹅'],['我这把拿的静音鸭','静语者'],['我这局是灵媒','通灵'],["I'm Witch Doctor",'巫医'],['我是大嘴','鹈鹕'],['我拿警长牌','警长'],['我是一张工程师牌','工程师'],['我是巫医啊','巫医']]){
    const claims=t.extractClaims(text,t.state.players[0].id,1,'x');assert(claims.some(c=>c.type==='role'&&c.role===role),text);
  }
  say(1,'我跳正义');say(1,'我是正义使者');assert(!t.analysis.evidence.some(e=>e.type==='身份改口'));
});
test('引用、跨逗号假设、问句和否定不生成新增事实',()=>{
  for(const text of ['2号说，我跳警长','如果我是侦探，我验2号有刀','我是警长吗？','我不跳工程师','我没验2号有刀','不是我验2号有刀','不是我验2号没刀','我没说我验2号没刀','我不保2号','我不打算出2号','我没看到2号面刀3号','我感觉2号吞了3号','我是工程师的保镖','我给2号炸弹']){
    const claims=t.extractClaims(text,t.state.players[0].id,1,'x');assert(!claims.some(c=>['role','check','clear','vote','kill','eat'].includes(c.type)),text);
  }
  const claims=t.extractClaims('2号说，我是警长。我是工程师',t.state.players[0].id,1,'x');assert.equal(claims.filter(c=>c.type==='role').map(c=>c.role).join(','),'工程师');
});
test('归票、弃票、保人和验刀独立记录且不直接定阵营',()=>{
  for(const text of ['我归票2号','这轮出3号','我弃票','我不投票','我保2号','3号是金水','我验2号有刀','我验了3号没刀'])say(1,text);
  assert.equal(t.analysis.claims.filter(c=>c.type==='vote').length,4);
  assert.equal(t.analysis.claims.filter(c=>c.type==='clear').length,2);
  assert.equal(t.analysis.claims.filter(c=>c.type==='check').map(c=>c.outcome).join(','),'有刀,无刀');
  assert([...t.analysis.scores.values()].every(s=>s===0));assert.equal(t.analysis.vote.playerId,null);
  for(const type of ['投票意向','保人说法','验刀说法'])assert(t.analysis.evidence.some(e=>e.type===type),type);
  assert(t.analysis.evidence.filter(e=>e.type==='验刀说法').every(e=>e.detail.includes('不是阵营查验')));
  assert(t.analysis.evidence.every(e=>e.informational));assert(elements.get('#evidenceList').innerHTML.includes('>线索</span>'));
});
test('吃尸、吞人和面刀分开，吃尸不生成刀人指认',()=>{
  say(1,'我看到2号吃了3号的尸体');say(1,'我看到4号吞了5号');say(1,'我看到6号面刀7号');
  assert.equal(t.analysis.claims.filter(c=>c.type==='eat').length,2);
  const kills=t.analysis.claims.filter(c=>c.type==='kill');assert.equal(kills.length,1);assert.equal(kills[0].killerId,t.state.players[5].id);assert.equal(kills[0].victimId,t.state.players[6].id);
  assert.equal(t.analysis.scores.get(t.state.players[1].id),0);assert.equal(t.analysis.scores.get(t.state.players[3].id),0);
  say(1,'我被2号吞了');assert(t.analysis.claims.some(c=>c.type==='eat'&&c.targetId===t.state.players[1].id&&c.victimId===t.state.players[0].id));
});
test('拉铃、技能状态和单方对跳保留原话，不替别人报职业',()=>{
  for(const text of ['我拉铃了','我报尸','我被禁言了','我被变声了','我身上有炸弹','我被吞了','我和2号对跳警长'])say(1,text);
  assert.equal(t.analysis.claims.filter(c=>c.type==='report').length,2);
  assert.equal(t.analysis.claims.filter(c=>c.type==='ability').length,4);
  assert(t.analysis.claims.some(c=>c.type==='roleChallenge'&&c.role==='警长'));
  assert(!t.analysis.claims.some(c=>c.type==='role'));assert([...t.analysis.scores.values()].every(s=>s===0));
  assert(t.analysis.evidence.every(e=>e.quotes.every(q=>t.state.speeches.some(s=>s.id===q.speechId))));
});
test('自述钻管道识别，工程师仍不因钻管道加分',()=>{
  say(1,'我跳工程师，我刚才钻了管道');assert(t.analysis.claims.some(c=>c.type==='vent'&&c.targetId===t.state.players[0].id));
  assert.equal(t.analysis.scores.get(t.state.players[0].id),0);
});
test('猜测结伴不算互保，同行不被强行判为刀人矛盾',()=>{
  say(1,'我好像和2号在一起');say(2,'我和1号在一起');
  assert(![...t.analysis.reasons.values()].flat().some(x=>x.includes('降低嫌疑')));
  t.reset();say(1,'报警时我和2号在一起');say(3,'报警时2号刀了4号');
  assert(!t.analysis.evidence.some(e=>e.type==='刀人与担保冲突'));
  assert(t.analysis.evidence.some(e=>e.type==='刀人与同行线索'));
  assert.equal(t.analysis.scores.get(t.state.players[2].id),0);
});
test('本局手动标记和自报职业的别名优先传入语音热词，仍保持160词上限',()=>{
  t.state.players[0].name='玩家优先热词';t.saveRoleNote(t.state.players[0].id,'巫医');say(2,'我是静音鸭');
  const words=t.cloudHotwords();assert.equal(words[0],'玩家优先热词');
  for(const word of ['巫医','静语者','静音鸭','验刀','金水','归票','禁言'])assert(words.includes(word),word);
  assert(words.length<=160);assert(words.indexOf('巫医')<words.indexOf('过麦'));
});
test('普通同行与不同轮次同行不被拼成击杀时间证据',()=>{
  say(1,'我和2号在一起');say(3,'2号刀了4号');assert(!t.analysis.evidence.some(e=>e.type==='刀人与同行线索'));
  t.reset();say(1,'报警时我和2号在一起');t.endMeeting();t.beginMeeting();say(3,'报警时2号刀了4号');
  assert(!t.analysis.evidence.some(e=>e.type==='刀人与同行线索'));
});
test('恋人和决斗呆呆允许两人自报，超过两人才提示核对数量',()=>{
  for(const role of ['恋人','决斗呆呆鸟']){
    t.reset();say(1,'我是'+role);say(2,'我是'+role);
    assert(!t.analysis.evidence.some(e=>e.type==='身份撞车'));
    say(3,'我是'+role);assert(t.analysis.evidence.some(e=>e.type==='身份撞车'&&e.title.includes('超过两人')));
  }
});
test('每轮可重新排麦；历史职业身份与地点仍归原玩家',()=>{
  const ids=t.state.players.map(p=>p.id);
  say(2,'我是工程师，我在厨房');t.endMeeting();
  assert(t.applyTurnOrder('5，2，7，1，3，4，6，8'));t.startMeeting();
  t.commitSpeech('我在餐厅，过麦','mic');assert.equal(t.state.speeches.at(-1).playerId,ids[4]);
  assert.equal(t.state.activeSpeakerId,ids[1]);assert.equal(t.state.speeches[0].playerId,ids[1]);
  t.commitSpeech('我是7号，我在厨房，过麦','mic');assert.equal(t.state.activeSpeakerId,ids[0]);
  t.moveSpeaker(-1);assert.equal(t.state.activeSpeakerId,ids[6]);
  t.toggleAlive(ids[6]);assert.equal(t.state.activeSpeakerId,ids[0]);
  assert.deepEqual(t.normalizeGame(t.state).turnOrder,t.state.turnOrder);
});
test('换轮未选人不误归上一轮，报号后恢复；仅填首位可轮转',()=>{
  say(1,'我在厨房');t.endMeeting();t.commitSpeech('我在餐厅，过麦','mic');
  assert.equal(t.state.speeches.at(-1).playerId,null);assert.equal(t.state.activeSpeakerId,null);
  t.commitSpeech('我是5号，我在厨房','mic');assert.equal(t.state.activeSpeakerId,t.state.players[4].id);
  assert(t.applyTurnOrder('8'));t.advanceSpeaker();assert.equal(t.state.activeSpeakerId,t.state.players[0].id);
  const order=t.state.turnOrder;assert(!t.applyTurnOrder('1,1'));assert(!t.applyTurnOrder('2,5'));assert.equal(t.state.turnOrder,order);
});
test('连续转写不会一句换一个人；过麦只切一次',()=>{
  const first=t.state.activeSpeakerId;
  t.commitSpeech('我是工程师','mic');t.commitSpeech('我在餐厅','mic');
  assert.equal(t.state.activeSpeakerId,first);assert.equal(t.state.speeches[1].playerId,first);
  t.commitSpeech('我在厨房，过麦','mic');assert.equal(t.state.speeches[2].playerId,first);
  assert.equal(t.state.activeSpeakerId,t.state.players[1].id);assert.equal(t.state.speeches[2].text,'我在厨房');
});
test('拖动只改变本轮顺序，座位身份历史保持；过麦按新顺序',()=>{
  say(1,'我是工程师，我在厨房');
  const players=JSON.stringify(t.state.players),speech=JSON.stringify(t.state.speeches),active=t.state.activeSpeakerId;
  assert(t.reorderSpeaker(t.state.players[4].id,t.state.players[1].id));
  assert.equal(t.speakersInOrder().map(p=>p.seat).join(','),'1,5,2,3,4,6,7,8');
  assert.equal(t.state.activeSpeakerId,active);assert.equal(JSON.stringify(t.state.players),players);assert.equal(JSON.stringify(t.state.speeches),speech);
  assert(elements.get('#playersGrid').innerHTML.indexOf('data-player="'+t.state.players[4].id+'"')<elements.get('#playersGrid').innerHTML.indexOf('data-player="'+t.state.players[1].id+'"'));
  assert(elements.get('#speakerStrip').innerHTML.indexOf('data-strip="'+t.state.players[4].id+'"')<elements.get('#speakerStrip').innerHTML.indexOf('data-strip="'+t.state.players[1].id+'"'));
  t.commitSpeech('过麦','mic');assert.equal(t.state.activeSpeakerId,t.state.players[4].id);
  assert.equal(t.normalizeGame(t.state).turnOrder.join(','),t.state.turnOrder.join(','));
});
test('下一轮拖首位可以开轮，结束后顺序重新设置且旧轮归属不变',()=>{
  say(1,'我在厨房');const id=t.state.speeches[0].playerId;t.endMeeting();
  assert.equal(t.state.turnOrder.length,0);
  assert(t.reorderSpeaker(t.state.players[4].id,t.state.players[0].id));assert.equal(t.state.activeSpeakerId,t.state.players[4].id);
  t.beginMeeting();assert.equal(t.state.meeting,2);t.commitSpeech('我在餐厅','manual');
  assert.equal(t.state.speeches[1].playerId,t.state.players[4].id);assert.equal(t.state.speeches[0].playerId,id);
  t.endMeeting();t.beginMeeting();assert.equal(t.state.activeSpeakerId,null);assert(t.reorderSpeaker(t.state.players[6].id,t.state.players[0].id));assert.equal(t.state.meeting,3);assert.equal(t.state.activeSpeakerId,t.state.players[6].id);
});
test('拖到目标后方、无效拖动和出局玩家边界',()=>{
  const ids=t.state.players.map(p=>p.id);
  assert(t.reorderSpeaker(ids[0],ids[2],true));assert.equal(t.speakersInOrder().map(p=>p.seat).join(','),'2,3,1,4,5,6,7,8');
  const order=t.state.turnOrder;assert(!t.reorderSpeaker(ids[0],ids[2],true));assert.equal(t.state.turnOrder,order);
  assert(!t.reorderSpeaker(ids[0],ids[0]));assert(!t.reorderSpeaker('missing',ids[1]));
  t.toggleAlive(ids[3]);assert(!t.reorderSpeaker(ids[3],ids[0]));assert(!t.reorderSpeaker(ids[0],ids[3]));
  assert.equal(t.playersInTurnOrder().at(-1).id,ids[3]);assert.equal(t.speakersInOrder().length,7);
});
test('手机指针捕获转移不会中断拖动，取消时不修改顺序',()=>{
  const wrap=elements.get('#playersGrid'),events={},documentEvents={},restore=[];
  const replace=(obj,key,value)=>{const old=obj[key];restore.push(()=>{if(old===undefined)delete obj[key];else obj[key]=old});obj[key]=value;};
  const ids=t.state.players.map(p=>p.id),source={dataset:{player:ids[0]}},target={dataset:{player:ids[2]},getBoundingClientRect:()=>({left:100,width:100,top:80,height:50}),classList:{add(){}}};
  const handle={closest:s=>s==='[data-order-handle]'?handle:s==='.player'?source:null};
  replace(wrap,'addEventListener',(type,fn)=>events[type]=fn);replace(document,'addEventListener',(type,fn)=>documentEvents[type]=fn);
  replace(ctx,'addEventListener',()=>{});replace(ctx,'getComputedStyle',()=>({display:'grid'}));
  replace(wrap,'setPointerCapture',()=>{});replace(wrap,'hasPointerCapture',()=>false);replace(wrap,'contains',()=>true);
  replace(wrap,'querySelectorAll',()=>[]);
  replace(wrap,'getBoundingClientRect',()=>({top:0,bottom:400}));replace(document,'elementFromPoint',()=>({closest:()=>target}));
  try{
    t.bindPlayerOrderDrag();
    const event={target:handle,button:0,isPrimary:true,pointerType:'touch',pointerId:1,clientX:100,clientY:100,preventDefault(){}};
    events.pointerdown(event);documentEvents.pointermove({...event,clientX:125});
    events.lostpointercapture({...event,target:handle});
    documentEvents.pointerup({...event,clientX:125});assert.equal(t.speakersInOrder().map(p=>p.seat).join(','),'2,1,3,4,5,6,7,8');
    const order=t.state.turnOrder;events.pointerdown(event);documentEvents.pointermove({...event,clientX:180});
    documentEvents.pointercancel(event);documentEvents.pointerup({...event,clientX:180});assert.equal(t.state.turnOrder,order);
  }finally{restore.reverse().forEach(fn=>fn());}
});
test('自报座位优先；纯过麦不污染发言',()=>{
  t.commitSpeech('我这边3号，我是工程师','mic');assert.equal(t.state.speeches[0].playerId,t.state.players[2].id);
  t.commitSpeech('过麦','mic');assert.equal(t.state.activeSpeakerId,t.state.players[3].id);assert.equal(t.state.speeches.length,1);
});
test('否定、引用和假设不产生肯定身份或位置',()=>{
  for(const text of ['我不是警长','他说我是警长','假如我是警长','我不在厨房','我没有看到2号在厨房','我没和2号在一起']) {
    const c=t.extractClaims(text,t.state.players[0].id,1,'x');assert(!c.some(x=>['role','selfLoc','sawAt','together'].includes(x.type)),text);
  }
});
test('职业别名和英语声明归一，跨轮改口标记两条原话',()=>{
  say(1,'I am Engineer');t.endMeeting();say(1,'我是警长');
  assert.equal(t.state.meeting,2);const ev=t.analysis.evidence.find(x=>x.type==='身份改口');assert(ev);assert.equal(ev.quotes.length,2);
  assert(t.analysis.claims.some(c=>c.role==='工程师'));assert(elements.get('#roleBoard').innerHTML.includes('身份待核对'));
});
test('正常移动不扣分；地图轨迹保留先后地点',()=>{
  say(1,'我先在餐厅，然后去了厨房');
  const loc=t.locationClaims().map(c=>c.loc);assert.equal(loc.join(','),'餐厅,厨房');
  assert(!t.analysis.evidence.some(e=>e.type==='位置矛盾'));assert.equal(t.analysis.scores.get(t.state.players[0].id),0);
});
test('整轮互斥位置、同期目击产生待核对标记',()=>{
  say(1,'我整轮都在餐厅');say(1,'我整轮都在厨房');say(2,'报警时看到1号在图书馆');
  assert(t.analysis.evidence.some(e=>e.type==='位置矛盾'));assert(t.analysis.evidence.some(e=>e.type==='目击冲突'));
});
test('地图按轮次和地图隔离；目击不覆盖本人',()=>{
  say(1,'我在餐厅');say(2,'看到1号在厨房');assert.equal(t.locationClaims().length,2);
  t.endMeeting();say(1,'我在图书馆');assert.equal(t.locationClaims().length,1);
  t.setRound('all');assert.equal(t.locationClaims().length,3);
  t.setMap('jungle');assert.equal(t.locationClaims().length,0);
});
test('返回同一房间仍保留轨迹；他人移动不会写成本人位置',()=>{
  say(1,'我从餐厅到了厨房，最后回到餐厅，我看到2号去了图书馆');
  assert.equal(t.locationClaims().filter(c=>c.type==='selfLoc').map(c=>c.loc).join(','),'餐厅,厨房,餐厅');
  assert.equal(t.locationClaims().filter(c=>c.type==='sawAt')[0].loc,'图书馆');
});
test('相同职业重复自报不误标改口；身份否认产生原话对照',()=>{
  say(1,'我是工程师');say(1,'I am Engineer');assert(!t.analysis.evidence.some(e=>e.type==='身份改口'));
  say(1,'我不是工程师');assert(t.analysis.evidence.some(e=>e.type==='身份改口'));
});
test('报点不足以构成同期矛盾；多人结伴合法',()=>{
  say(1,'我在餐厅，我和2号在一起，我和3号在一起');say(2,'看到1号在厨房');
  assert(!t.analysis.evidence.some(e=>['目击冲突','位置矛盾','担保冲突'].includes(e.type)));
});
test('否认同行不会生成反向担保；证据引用真实否认者',()=>{
  say(1,'我和2号在一起');say(2,'我没和1号在一起');
  const ev=t.analysis.evidence.find(e=>e.type==='担保被否认');assert(ev.title.startsWith('2号 否认'));
  assert(!t.analysis.claims.some(c=>c.type==='together' && c.speakerId===t.state.players[1].id));
});
test('未知目击地点也保留；新职业可自定义后自动识别',()=>{
  t.state.settings.customRoles.push('测试职业');say(1,'我是测试职业');say(2,'我看到1号在泉水房');
  assert(t.analysis.claims.some(c=>c.role==='测试职业'));assert(t.locationClaims().some(c=>c.loc==='泉水房'));
});
test('地点别名、自定义地图地点与未知地点保留',()=>{
  t.state.settings.customLocations.mallard=[{name:'祈祷室',aliases:['小房间']}];
  say(1,'我在小房间');say(2,'我在神秘房间');say(3,'我在Cafeteria');
  assert.equal(t.locationClaims().map(c=>c.loc).join(','),'祈祷室,神秘房间,餐厅');
});
test('删除和改归属后身份、地图、冲突同步重算',()=>{
  say(1,'我是工程师，我在餐厅');const b=say(1,'我是警长，我在厨房');
  assert(t.analysis.evidence.some(e=>e.type==='身份改口'));
  t.assignSpeech(b.id,t.state.players[1].id);assert(!t.analysis.evidence.some(e=>e.type==='身份改口'));
  t.deleteSpeech(b.id);assert.equal(t.locationClaims().length,1);
});
test('工程师管道不加分；自曝刀人与被动句可识别',()=>{
  say(1,'我是工程师');say(2,'看到1号钻管道');assert.equal(t.analysis.scores.get(t.state.players[0].id),0);
  say(3,'我是警长，我刀了4号');say(5,'4号被3号刀了');assert(t.analysis.claims.filter(c=>c.type==='kill').length>=2);
});
test('口令必须独立匹配，导入文本不执行控制命令',()=>{
  t.state.settings.autoRoundCmd=true;say(1,'我刚才开会之前在餐厅');assert.equal(t.state.meeting,1);
  t.endMeeting();t.commitSpeech('开会','mic');assert.equal(t.state.meeting,2);
  const n=t.state.speeches.length;t.commitSpeech('过麦','import');assert.equal(t.state.speeches.length,n+1);assert.equal(t.state.speeches.at(-1).playerId,null);
});
test('导入边界拒绝坏结构；ID和颜色不可注入；字段保留',()=>{
  assert.throws(()=>t.normalizeGame({players:[null],speeches:[]}));assert.throws(()=>t.normalizeGame({players:[{id:'a'},{id:'a'}],speeches:[]}));
  const s=t.normalizeGame({players:[{id:'x" onclick="evil',color:'red" onmouseover=x'}],speeches:[{id:'s"',playerId:'x" onclick="evil',text:'我是警长',mapId:'jungle'}],settings:{mapId:'jungle'},roleNotes:[{playerId:'x" onclick="evil',role:'工程师'}]});
  assert(/^[\w-]+$/.test(s.players[0].id));assert.equal(s.speeches[0].playerId,s.players[0].id);assert.equal(s.roleNotes.length,1);assert.equal(s.speeches[0].mapId,'jungle');
});
test('停止识别后迟到结果不会写入下一局',()=>{
  t.startMic();const old=t.recog;t.stopMic();
  old.onresult({resultIndex:0,results:[Object.assign([{transcript:'我是警长'}],{isFinal:true})]});
  assert.equal(t.state.speeches.length,0);assert(!t.listening);
});
test('转写停顿只切一次；关闭设置清理定时',()=>{
  t.state.settings.silenceSec=4;t.startMic();
  t.recog.onresult({resultIndex:0,results:[Object.assign([{transcript:'我是工程师'}],{isFinal:true})]});
  const job=[...timers.values()].find(x=>x.ms===4000);assert(job);job.fn();job.fn();assert.equal(t.state.activeSpeakerId,t.state.players[1].id);t.stopMic();
});
function playDemo(map,full=false){
  const scene=t.DEMO_CASES.find(c=>c.map===map);assert(scene);t.startDemo(scene);
  const jobs=[...timers.values()].filter(x=>x.ms>=1050 && x.ms%1050===0).sort((a,b)=>a.ms-b.ms);
  for(const job of jobs.slice(0,full?scene.lines.length:scene.openingLength))job.fn();
  assert.equal(t.state.speeches.length,full?scene.lines.length:scene.openingLength);
  assert(t.state.speeches.every(s=>s.mapId===map));
  assert(elements.get('#demoVerdict').hidden);
}
test('每个演示都能确认简称、追溯旧目击并撤销，不改发言人和原话',()=>{
  for(const scene of t.DEMO_CASES){
    t.setupDemo(scene);const line=scene.lines[0],sp=say(line.seat,line.text,'demo'),id='demo_7';
    const sight=()=>t.analysis.claims.some(c=>c.speechId===sp.id&&c.type==='sawAt'&&c.targetId===id);
    assert(!sight());assert(!elements.get('#speechList').innerHTML.includes('data-confirm-alias="霜雪"'));
    assert.equal(t.setPlayerAlias(id,'霜雪'),'');assert(sight(),scene.map);
    assert.equal(sp.playerId,'demo_'+line.seat);assert.equal(sp.text,line.text);
    t.loadState();t.renderAll();assert(sight());assert.equal(t.setPlayerAlias(id,'霜雪',true),'');assert(!sight());
  }
});
test('歧义简称不自动归人，手动外号仅在本局生效',()=>{
  t.state.players[1].name='北城霜雪';t.state.players[2].name='幻世霜雪';
  say(1,'我看到霜雪在厨房');t.endMeeting();assert(elements.get('#speechList').innerHTML.includes('data-choose-alias'));const id=t.state.players[1].id;
  assert.equal(t.setPlayerAlias(id,'八哥'),'');assert(t.setPlayerAlias(t.state.players[2].id,'八哥'));
  say(1,'我看到八哥在厨房');assert(t.analysis.claims.some(c=>c.type==='sawAt'&&c.targetId===id));
  t.newGame();assert(!t.state.players.some(p=>p.aliases?.length));assert(t.history[0].players.some(p=>p.aliases?.includes('八哥')));
});
test('飞船演示：分清碰倒与击杀、管道与身份，优先核对报警时间但不定票',()=>{
  playDemo('mothergoose');
  const {evidence,claims,scores,vote}=t.analysis;
  assert.equal(t.state.speeches.length,10);assert(t.state.speeches.every(s=>s.mapId==='mothergoose'&&s.meeting===1&&s.playerId!=='demo_6'));
  for(const type of ['担保被否认','目击冲突'])assert(evidence.some(e=>e.type===type&&e.playerIds.includes('demo_5')&&e.quotes.length>=2),type);
  assert(evidence.some(e=>e.type==='规则参考'&&e.title.includes('剑士')));
  assert(!claims.some(c=>c.type==='kill'));assert.equal(scores.get('demo_4'),0);assert.equal(scores.get('demo_1'),0);
  assert.equal(t.analysis.ranked[0].p.id,'demo_5');assert.equal(vote.playerId,null);
  t.stopDemo();
});
test('庄园：离开后返回是折返，目击者不被连进自报路线',()=>{
  playDemo('mallard');t.setPlayer('demo_2');
  const route=t.mapTracking(t.locationClaims()).segments;
  assert.equal(route.map(s=>s.from.name+'→'+s.to.name).join(','),'餐厅→走廊,走廊→厨房,厨房→餐厅');
  assert(t.analysis.claims.some(c=>c.type==='soloSelf'&&c.speakerId==='demo_2'));assert(t.analysis.claims.some(c=>c.type==='soloSeen'&&c.speakerId==='demo_4'&&c.targetId==='demo_2'));
  assert(t.locationClaims().some(c=>c.loc==='走廊'&&c.recalled));assert.equal(t.state.roleNotes[0].role,'加拿大鹅');
  assert(!t.analysis.evidence.some(e=>['位置矛盾','目击冲突'].includes(e.type)));
  assert([...t.analysis.scores.values()].every(n=>n===0));t.stopDemo();
});
test('古沙：同报侦探不定真伪，改口有独立原话，验刀不等于阵营',()=>{
  playDemo('sands');const {claims,evidence,vote}=t.analysis;
  assert(!evidence.some(e=>e.type==='身份撞车'));assert(evidence.some(e=>e.type==='身份改口'&&e.playerIds.includes('demo_5')&&e.quotes.length>=2));
  assert(claims.some(c=>c.type==='check'&&c.targetId==='demo_4'&&c.outcome==='无刀'));
  assert(!claims.some(c=>c.type==='role'&&c.speakerId==='demo_7'));
  assert.equal(vote.playerId,'demo_5');t.stopDemo();
});
test('古沙公开名额先撞车再释放；已校正样例、改投与站边都有真实来源',()=>{
  const scene=t.DEMO_CASES.find(s=>s.map==='sands');t.startDemo(scene);
  const jobs=[...timers.values()].filter(x=>x.ms>=1050&&x.ms%1050===0).sort((a,b)=>a.ms-b.ms);
  jobs[0].fn();assert(t.state.speeches[0].originalText.includes('有刀'));assert(t.state.speeches[0].text.includes('没刀'));
  assert(elements.get('#mobileNextBtn').textContent.includes('阿凯'));jobs[1].fn();assert(t.analysis.evidence.some(e=>e.type==='身份撞车'));
  for(const job of jobs.slice(2,scene.lines.length))job.fn();
  const board=elements.get('#stanceBoard').innerHTML;
  for(const mark of ['8号 大熊 <span>▶ 喊投</span> → 4号 丸子','5号 阿凯 <span>▶ 喊投</span> → 4号 丸子','8号 大熊 <span>⚑ 站边</span> → 2号 小七'])assert(board.includes(mark),mark);
  assert(!board.includes('5号 阿凯 <span>▶ 喊投</span> → 8号'));t.stopDemo();
});
test('嘉年华：分轮保留位置，音效和梦境均不能指认具体玩家',()=>{
  playDemo('carnival');assert.equal(t.state.meeting,2);
  assert(t.state.speeches.some(s=>s.meeting===1));assert(t.state.speeches.some(s=>s.meeting===2));
  assert(!t.locationClaims().some(c=>c.loc==='保安室'));
  t.setPlayer('demo_8');t.setRound('all');assert.equal(t.mapTracking(t.locationClaims()).segments.length,1);
  assert(!t.analysis.claims.some(c=>c.type==='role'&&c.role==='喜鹊'));
  for(const rule of ['magpie','dream'])assert(t.analysis.evidence.some(e=>e.id.endsWith(':'+rule)),rule);
  assert.equal(t.analysis.vote.playerId,null);t.stopDemo();
});
test('每轮随机抽完所有剧本，跨循环不连续重复',()=>{
  let last;for(let i=0;i<6;i++){const maps=[];for(let n=0;n<t.DEMO_CASES.length;n++){
    const {map}=t.nextDemo();assert.notEqual(map,last);maps.push(map);last=map;
  }assert.equal(new Set(maps).size,t.DEMO_CASES.length);}
});
test('四案完整收尾：证人先发言、死者不再发言、投出真凶并可追溯原话',()=>{
  for(const scene of t.DEMO_CASES){
    playDemo(scene.map,true);
    const dead=new Set(scene.out);
    for(const l of scene.lines){if(l.out)dead.add(l.out);assert(!dead.has(l.seat));}
    assert(!dead.has(scene.killer));assert(dead.size>0);
    const key=scene.lines.slice(scene.openingLength).filter(l=>l.clue);
    assert(key.some(l=>l.seat===scene.killer));assert(key.some(l=>l.seat!==scene.killer));
    const last=[...timers.values()].filter(x=>x.ms===700).at(-1);assert(last);last.fn();
    assert(!t.state.meetingActive);assert(!t.state.players[scene.killer-1].alive);
    const box=elements.get('#demoVerdict');assert(!box.hidden,scene.title);
    for(const [i,l] of scene.lines.entries())if(l.clue)assert(box.innerHTML.includes(t.state.speeches[i].id));
    assert(elements.get('#briefContent').innerHTML.includes('已结案'));
    t.loadState();t.renderAll();assert(!box.hidden);t.newGame();assert(box.hidden);
  }
});
test('演示后新局可正常归档，记录包含地图与职业笔记',()=>{
  t.setupDemo();t.newGame();assert(!t.state.players.some(p=>p.id.startsWith('demo_')));
  say(1,'我是工程师，我在电力室');t.archiveGame();t.archiveGame();assert.equal(t.history.length,1);assert.equal(t.history[0].speeches[0].mapId,'mothergoose');
});
test('旧存储迁移、坏存储回退不破坏有效记录',()=>{
  const valid=JSON.stringify(t.state);storage.set('ggd_copilot_state_v3','broken');storage.set('ggd_copilot_state_v1',valid);t.loadState();assert.equal(t.state.players.length,8);
});
test('中文座位前缀和带同伴位置都可解析',()=>{
  t.commitSpeech('三号：我一直和2号在餐厅','manual');
  assert.equal(t.state.speeches[0].playerId,t.state.players[2].id);assert.equal(t.locationClaims()[0].loc,'餐厅');
});
test('手机本机连续补录不抢麦，按钮预告下一位昵称，过麦才切',()=>{
  t.stopMic();t.state.settings.scene='phone_local';t.startMeeting();assert(!t.listening);
  t.state.players[1].name='小七';const first=t.state.activeSpeakerId;t.commitSpeech('我是工程师');assert.equal(t.state.activeSpeakerId,first);
  assert.equal(elements.get('#mobileNextBtn').textContent,'下一位：小七');t.commitSpeech('过麦');assert.equal(t.state.activeSpeakerId,t.state.players[1].id);
  t.state.settings.autoAdvance=false;const current=t.state.activeSpeakerId;t.commitSpeech('我是加拿大鹅');assert.equal(t.state.activeSpeakerId,current);
});
test('交棒栏选取完整重点，转述与反问不改成肯定指认',()=>{
  const s=say(1,'我刚才先把事情理了一遍。大家稍等我一下。报警时我看到2号在厨房，但没有看到是谁动的刀。');
  const box=elements.get('#recentSpeech');
  assert(box.innerHTML.includes('报警时看到2号在厨房，未见谁出刀'));assert(!box.innerHTML.includes('稍等'));
  assert.equal(box.dataset.id,s.id);
  const q='他说：“我看到2号出刀。”但我没看到，我不能替他证实。不要算成我看见的。';
  say(2,q);assert(box.innerHTML.includes(q));assert(!box.innerHTML.includes('最近重点'));
  const compact=say(2,'刚才我想了好一会儿。报警时我只看到2号从厨房出来。');
  assert(box.innerHTML.includes('最近重点')&&box.innerHTML.includes('2号从厨房出来'));assert(!box.innerHTML.includes('想了好一会儿'));assert(compact.text.includes('想了好一会儿'));
});
test('阵营口语归一：明确评价、倾向和未知对象分开，观点不计分',()=>{
  t.state.players[1].name='幻世霜雪';t.setPlayerAlias(t.state.players[1].id,'霜雪');
  for(const [text,value] of [['2号是好的','认好'],['霜雪是好人','认好'],['2号，是坏的','认坏'],['我觉得2号是坏人','认坏'],['霜雪可能是坏的','偏坏'],['2号应该是好人','偏好']]){
    const s=say(1,text),cs=t.analysis.claimsBySpeech.get(s.id);assert.equal(cs.length,1,text);assert.equal(cs[0].type,'alignmentOpinion');assert.equal(cs[0].outcome,value);assert.equal(cs[0].targetId,t.state.players[1].id);assert.equal(cs[0].snippet,text);
  }
  for(const text of ['是好的','是坏人','2号是好人吗','2号是坏人？','2号是坏人，对吧？','3号说，2号是坏的','如果2号是坏人','2号不一定是好人','2号任务做得好','2号不是坏人']){
    const s=say(1,text);assert(!t.analysis.claimsBySpeech.get(s.id).some(c=>['alignmentOpinion','clear','accuse'].includes(c.type)),text);
  }
  assert([...t.analysis.scores.values()].every(n=>n===0));assert(t.analysis.evidence.some(e=>e.type==='好坏评价'&&e.informational));
});
test('站边按本轮当前口供归组，同一人改票不占旧位，目击不等于站边',()=>{
  say(1,'我认3号是好人');say(2,'7号是坏的，但这轮我先不出他');say(3,'我看到7号在厨房');
  say(4,'我跟3号走，这轮出7号');say(4,'这轮出7号');
  const board=()=>elements.get('#stanceBoard').innerHTML;
  for(const s of ['＋ 认好','− 认坏','⚑ 站边','▶ 喊投','已说未表态：3号','未发言：5号'])assert(board().includes(s),s);
  assert.equal(board().split('▶ 喊投').length,2);
  say(4,'我改投2号');assert(board().includes('4号 <span>▶ 喊投</span> → 2号'));
  say(4,'我弃票');assert(!board().includes('▶ 喊投'));assert(board().includes('○ 弃票'));
  assert(!t.extractClaims('我跟2号走，这轮出7号吗？',t.state.players[0].id,1,'x').some(c=>c.type==='sideSupport'));
  t.endMeeting();t.beginMeeting();say(5,'我在厨房');assert(!board().includes('⚑ 站边'));
});
test('本轮变化可回溯跨轮改口，限定保刀须有明确主体和出处',()=>{
  say(1,'我是侦探');t.endMeeting();t.beginMeeting();say(1,'我是侦探');
  const content=()=>elements.get('#roundChanges').innerHTML;assert(!content().includes('新报'));
  say(1,'我是工程师');assert(content().includes('侦探 → 工程师'));
  const a=say(2,'我只能保3号和4号'),b=say(2,'这两个人开不出这一刀哈');
  assert(content().includes('只排除3号、4号开这一刀'));for(const sp of [a,b])assert(content().includes(sp.id));
  say(2,'我只能保5号');say(3,'他开不了这一刀');assert(!content().includes('只排除5号'));
  say(2,'如果他说，6号开不出这一刀');assert(!content().includes('只排除6号'));
});
test('电脑玩手机记录场景切到默认麦克风，保留原局且允许连续记录',()=>{
  say(1,'我是工程师，我在厨房');const before=JSON.stringify(t.state.speeches);
  t.state.settings.audioSource='shared';t.selectScene('pc_phone');
  assert.equal(t.state.settings.audioSource,'browser');assert.equal(t.state.settings.scene,'pc_phone');assert.equal(JSON.stringify(t.state.speeches),before);
  assert.equal(elements.get('#audioSource').disabled,true);assert(elements.get('#sceneHint').innerHTML.includes('电脑玩 · 手机收音记录'));
  t.startMic();assert(t.listening);t.stopMic();
  const normalized=t.normalizeGame({...t.state,settings:{scene:'pc_phone',audioSource:'enhanced'}});
  assert.equal(normalized.settings.scene,'pc_phone');assert.equal(normalized.settings.audioSource,'browser');
});
test('手机收音场景在不安全页面提示HTTPS，不假装已开始聆听',()=>{
  t.state.settings.scene='pc_phone';ctx.isSecureContext=false;
  try{t.startMic();assert(!t.listening);assert.equal(t.recog,null);assert(elements.get('#recStatus').textContent.includes('HTTPS'));}
  finally{delete ctx.isSecureContext;}
});
test('停止演示后，已排队回调不会污染新局',()=>{
  t.startDemo();const jobs=[...timers.values()].filter(x=>x.ms>=1050 && x.ms%1050===0);
  t.newGame();for(const job of jobs)job.fn();assert.equal(t.state.speeches.length,0);assert(!t.listening);
});
test('兼容上传版本的摘要历史，不依赖top.join',()=>{
  const child={...ctx,localStorage:{getItem:k=>k==='ggd_copilot_history_v1'?JSON.stringify([{id:'old',date:Date.now(),meeting:2,count:4,top:['测试(20)']} ]):null,setItem(){}}};
  child.window=child;vm.createContext(child);vm.runInContext(script.replace("document.addEventListener('DOMContentLoaded', init);",inject),child);
  assert.equal(child.TEST.history.length,1);child.TEST.renderHistory();assert(elements.get('#historyList').innerHTML.includes('测试(20)'));
});
test('OCR保留英文数字、空席位及重名，不把后续昵称前移',()=>{
  const names=t.composeOcrRoster([{text:'Alice7'},{text:''},{text:'Alice7'}],{name:'Alice7',seat:1,included:true}).map(r=>r.text);
  assert.equal(names.length,3);assert.equal(names[0],'Alice7');assert.equal(names[1],'');assert.equal(names[2],'Alice7');
});
test('地图房间别名合并到同一位置，不制造同期冲突',()=>{
  t.setMap('goosechapel');say(1,'我全程在监狱');say(1,'我全程在警察局');
  assert.equal(new Set(t.locationClaims().map(c=>c.loc)).size,1);
  assert(!t.analysis.evidence.some(e=>e.type==='位置矛盾'));
  t.setMap('mothergoose');say(2,'我全程在军械库');say(2,'我全程在武器室');
  assert.equal(new Set(t.locationClaims().map(c=>c.loc)).size,1);
});
test('自定义职业与地点使用对象同名键不崩溃',()=>{
  t.state.settings.customRoles.push('constructor','__proto__');
  t.state.settings.customLocations.mallard=[{name:'constructor',aliases:['测试房间']}];
  say(1,'我是constructor，我在测试房间');
  assert(t.analysis.claims.some(c=>c.role==='constructor'));assert(t.locationClaims().some(c=>c.loc==='constructor'));
});
test('十张底图的报点锚点与标记范围位于画布内',()=>{
  const plans=ctx.GGD_FLOORPLANS;assert.equal(Object.keys(plans).length,10);
  for(const plan of Object.values(plans))for(const r of plan.rooms){
    assert(r.x>0&&r.x<plan.width&&r.y>0&&r.y<plan.height,r.name);
    const points=r.points.split(' ').map(s=>s.split(',').map(Number));assert(points.length>=3);
    for(const [x,y] of points)assert(Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&x<=plan.width&&y>=0&&y<=plan.height,r.name);
  }
});
test('地图截图房间英文名归一后可定位',()=>{
  say(1,'我在Library');say(2,'我在Sun Room');
  const tr=t.mapTracking(t.locationClaims());assert.equal(tr.latest.length,2);
  assert.equal(tr.roomFor(tr.latest[0]).name,'图书馆');assert.equal(tr.roomFor(tr.latest[1]).name,'阳光房');
});
test('连贯口述按顺序保留中途点和折返，全员地图自动显示最近自报路线',()=>{
  say(1,'我从餐厅经过走廊再到厨房最后回到餐厅');
  say(2,'我看到1号在庭院');say(3,'如果我从餐厅到厨房，我会经过走廊');
  assert.equal(t.locationClaims().filter(c=>c.type==='selfLoc').map(c=>c.loc).join(','),'餐厅,走廊,厨房,餐厅');
  assert(elements.get('#mapRoute').textContent.includes('1号自报路线：第1轮 餐厅 → 走廊 → 厨房 → 餐厅'));
  assert.equal((elements.get('#mapBoard').innerHTML.match(/class="floor-route"/g)||[]).length,3);
});
test('SVG轨迹支持折返，跨轮不连线',()=>{
  t.setPlayer(t.state.players[0].id);say(1,'我从餐厅到了厨房，最后回到餐厅');t.endMeeting();say(1,'我在图书馆');t.setRound('all');
  const tr=t.mapTracking(t.locationClaims());assert.equal(tr.segments.length,2);
  assert.equal(tr.segments[1].to.name,'餐厅');assert.equal(tr.latest.length,2);
  assert(t.renderFloorplan(tr).includes('floor-route'));assert(t.renderFloorplan(tr).includes('data-goto='));
});
test('未知地点中断轨迹，不捏造跨未知位置直线',()=>{
  t.setPlayer(t.state.players[0].id);say(1,'我在餐厅');say(1,'我在神秘房间');say(1,'我在厨房');
  const tr=t.mapTracking(t.locationClaims());assert.equal(tr.segments.length,0);
  assert.equal(t.mapTracking(t.locationClaims(),2).latest[0].loc,'神秘房间');
  assert(!tr.roomFor(t.locationClaims()[1]));
});
test('回放没有未来位置，目击与自报分别保留',()=>{
  say(1,'我在餐厅');say(2,'看到1号在厨房');say(1,'我在图书馆');
  const tr=t.mapTracking(t.locationClaims(),2);assert.equal(tr.latest.length,2);
  assert(!tr.visible.some(c=>c.loc==='图书馆'));assert.equal(t.mapTracking(t.locationClaims(),0).latest.length,0);
  assert(t.renderFloorplan(tr).includes('floor-pin witness'));
});
test('未覆盖地图保留口述，没有虚构底图',()=>{
  t.setMap('upstairs');say(1,'我在神秘房间');const tr=t.mapTracking(t.locationClaims());
  assert.equal(tr.latest.length,1);assert(!tr.roomFor(tr.latest[0]));assert(!t.renderFloorplan(tr).includes('<svg'));
});
test('多人同房间聚合标记，展开后所有原话仍可追溯',()=>{
  for(let seat=1;seat<=8;seat++)say(seat,'我在餐厅');
  const svg=t.renderFloorplan(t.mapTracking(t.locationClaims()));
  assert.equal((svg.match(/class="floor-pin /g)||[]).length,3);
  assert(svg.includes('data-room="餐厅"'));assert(svg.includes('>+6<'));
  t.showMapRoom('餐厅');assert.equal((elements.get('#mapRoomDetails').innerHTML.match(/data-goto=/g)||[]).length,8);
});
test('OCR按行合并，不把昵称与按钮拼在一起；符号和繁体不丢',()=>{
  const word=(text,x,y,confidence=90)=>({text,confidence,bbox:{x0:x,x1:x+20,y0:y,y1:y+20}});
  const lines=t.ocrLineCandidates([word('准备',0,100,99),word('鵝',0,10),word('·A_7',25,12)]);
  assert.equal(lines.length,1);assert.equal(lines[0].text,'鵝·A_7');
});
test('OCR裁剪坐标保留原图比例及空位；反向边界与超16席拒绝',()=>{
  for(const [id,value] of Object.entries({ocrRows:2,ocrCols:4,ocrLeft:10,ocrTop:20,ocrRight:90,ocrBottom:80,ocrBandTop:50,ocrBandBottom:100}))document.querySelector('#'+id).value=String(value);
  const r=t.ocrRegions(2000,1000);assert.equal(r.length,8);assert.equal(r[0].x,200);assert.equal(r[0].y,350);assert.equal(r[0].w,400);assert(Math.abs(r[0].h-150)<1e-9);assert(Math.abs(r[4].y-650)<1e-9);
  document.querySelector('#ocrRight').value='5';assert.throws(()=>t.ocrRegions(2000,1000));
  document.querySelector('#ocrRight').value='90';document.querySelector('#ocrRows').value='6';assert.throws(()=>t.ocrRegions(2000,1000));
});
test('更换截图或网格会清空旧结果并禁止填入',()=>{
  t.renderOcrPreview([{text:'甲',confidence:90,candidates:[{text:'甲'}]}]);assert(elements.get('#ocrPreview').innerHTML.includes('甲'));
  t.invalidateOcr();assert.equal(elements.get('#ocrPreview').innerHTML,'');assert.equal(elements.get('#applyOcrBtn').disabled,true);
});
test('会议卡片自动定位5行3列，保留无昵称卡片；按行编号且裁掉图标区',()=>{
  const width=800,height=455,pixels=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<pixels.length;i+=4){pixels[i]=40;pixels[i+1]=32;pixels[i+2]=96;pixels[i+3]=255;}
  for(let row=0;row<5;row++)for(let col=0;col<3;col++){
    for(let y=19+row*89;y<84+row*89;y++)for(let x=67+col*260;x<245+col*260;x++){
      const i=(y*width+x)*4;pixels[i]=72;pixels[i+1]=64;pixels[i+2]=128;
    }
  }
  const regions=t.detectOcrCards(pixels,width,height);assert.equal(regions.length,15);
  assert(regions[0].x<regions[1].x);assert(regions[3].y>regions[2].y);
  assert(regions[0].x*width>67);assert((regions[0].x+regions[0].w)*width<225);
  assert(regions[0].y*height>19);assert((regions[0].y+regions[0].h)*height<70);
});
test('未识别布局时不套用默认网格或把整图当成昵称',()=>{
  const pixels=new Uint8ClampedArray(200*100*4);assert.equal(t.detectOcrCards(pixels,200,100).length,0);
  document.querySelector('#ocrLayout').value='auto';assert.throws(()=>t.selectedOcrRegions(200,100));
});
test('本机OCR按卡片位置归名，排除头像杂字；空位与英文数字保留',()=>{
  const regions=[{x:10,y:20,w:25,h:20},{x:40,y:20,w:25,h:20},{x:70,y:20,w:25,h:20}];
  const line=(text,x,y)=>({x,y,w:.1,h:.1,candidates:[{text,confidence:.5}]});
  const result=t.nativeOcrResults([line('03',.12,0),line('小Y',.72,.22),line('11',.12,.22),null],regions,100,100);
  assert.equal(result.map(r=>r.text).join('|'),'11||小Y');assert.equal(result[0].confidence,50);
  assert.throws(()=>t.nativeOcrResults({},regions,100,100));
});
test('14人名单忽略末尾空卡片；取消扩容后名单和人数不变',()=>{
  t.state.players=Array.from({length:14},(_,i)=>({id:'ocr_'+i,seat:i+1,name:'',alive:true,color:'#ffffff'}));
  const query=document.querySelectorAll,confirm=ctx.confirm;
  const inputs=Array.from({length:15},(_,i)=>({value:i<14?'昵称'+i:''}));
  document.querySelectorAll=s=>s==='#ocrPreview input'?inputs:[];
  try{
    ctx.confirm=()=>{throw Error('末尾空卡片不应触发扩容')};
    t.applyOcrNames();assert.equal(t.state.players[13].name,'昵称13');
    ctx.confirm=()=>false;
    inputs[14].value='新玩家';inputs[0].value='不应覆盖';t.applyOcrNames();assert.equal(t.state.players[0].name,'昵称0');assert.equal(t.state.players.length,14);
  }finally{document.querySelectorAll=query;ctx.confirm=confirm;}
});
test('确认识别人数后扩容，原ID、发言、职业笔记和发言顺序保留',()=>{
  say(1,'我是工程师，我在厨房');
  t.state.roleNotes=[{id:'note',playerId:t.state.players[1].id,role:'警长'}];
  t.state.turnOrder=t.state.players.map(p=>p.id).reverse();t.state.players[2].alive=false;
  const before=JSON.parse(JSON.stringify(t.state)),confirm=ctx.confirm;let prompt='';
  ctx.confirm=message=>{prompt=message;return true};
  try{
    assert(t.confirmOcrPlayerCount(Array.from({length:15},(_,i)=>i<14?'昵称'+i:'')));
    assert(prompt.includes('8 人'));assert(prompt.includes('14 个昵称'));assert(prompt.includes('14 人'));
    assert.equal(t.state.players.length,14);assert.equal(elements.get('#playerCount').value,'14');
    assert.equal(JSON.stringify(t.state.players.slice(0,8)),JSON.stringify(before.players));
    for(const key of ['speeches','roleNotes','turnOrder','activeSpeakerId','meeting','meetingActive'])assert.equal(JSON.stringify(t.state[key]),JSON.stringify(before[key]),key);
    assert.equal(new Set(t.state.players.map(p=>p.id)).size,14);assert.equal(t.state.players[13].seat,14);
  }finally{ctx.confirm=confirm;}
});
test('填入前再次检查容量，确认后扩容且中间空位不挤走后续昵称',()=>{
  const query=document.querySelectorAll,confirm=ctx.confirm;let prompts=0;
  const names=Array.from({length:11},(_,i)=>i===1||i===10?'':'昵称'+i);
  document.querySelectorAll=s=>s==='#ocrPreview input'?names.map(value=>({value})):[];
  ctx.confirm=message=>{prompts++;assert(message.includes('9 个昵称'));assert(message.includes('第 10 席'));return true};
  try{t.applyOcrNames();assert.equal(prompts,1);assert.equal(t.state.players.length,10);assert.equal(t.state.players[1].name,'');assert.equal(t.state.players[9].name,'昵称9');}
  finally{document.querySelectorAll=query;ctx.confirm=confirm;}
});
test('识别人数不超现有人数时不缩容，超过16席不扩容',()=>{
  const confirm=ctx.confirm;ctx.confirm=()=>{throw Error('不应弹出扩容确认')};
  try{assert(t.confirmOcrPlayerCount(['甲','乙']));assert.equal(t.state.players.length,8);assert(!t.confirmOcrPlayerCount(Array(17).fill('甲')));assert.equal(t.state.players.length,8);}
  finally{ctx.confirm=confirm;}
});
const ocrRow=text=>({text,confidence:90,candidates:text?[{text,confidence:90}]:[]});
test('截图14人加我等于15人，末尾空卡片不多占一席且不改原始结果',()=>{
  const raw=Array.from({length:15},(_,i)=>ocrRow(i<14?'玩家'+i:''));
  const result=t.composeOcrRoster(raw,{name:'本人',seat:0,included:false});
  assert.equal(result.length,15);assert.equal(result[14].text,'本人');assert(result[14].isSelf);assert.equal(result[14].sourceIndex,null);
  assert.equal(raw[14].text,'');assert.equal(result.filter(r=>r.isSelf).length,1);
});
test('调整自己的席位只移动补入行，其他昵称修正和中间空位保留',()=>{
  const raw=['甲','','已修正的昵称','本人'].map(ocrRow);
  const result=t.composeOcrRoster(raw,{name:'本人',seat:2,included:false});
  assert.equal(result.map(r=>r.text).join('|'),'甲|本人||已修正的昵称|本人');
  assert.equal(result[3].sourceIndex,2);assert.equal(result.filter(r=>r.isSelf).length,1);
  assert.equal(t.composeOcrRoster(raw,{name:'本人',seat:1,included:false}).length,5);
});
test('截图包含自己必须选席位，不按重名合并；来回切换不累计补人',()=>{
  const raw=['同名','同名','乙'].map(ocrRow);
  assert.throws(()=>t.composeOcrRoster(raw,{name:'同名',seat:0,included:true}));
  const result=t.composeOcrRoster(raw,{name:'同名',seat:2,included:true});assert.equal(result.length,3);assert(!result[0].isSelf);assert(result[1].isSelf);
  assert.equal(t.composeOcrRoster(raw,{name:'同名',seat:2,included:false}).length,4);
  assert.equal(t.composeOcrRoster(raw,{name:'同名',seat:2,included:true}).length,3);
  assert.equal(t.composeOcrRoster(['甲',''].map(ocrRow),{name:'本人',seat:2,included:true})[1].text,'本人');
});
test('我的昵称本机保存并跨新局保留，坏设置回退且不进入对局导出状态',()=>{
  t.setSelfProfile({name:'本人',seat:5,included:false});t.saveSelfProfile();t.setSelfProfile({name:'',seat:0,included:true});t.loadSelfProfile();
  assert.equal(t.selfProfile.name,'本人');assert.equal(t.selfProfile.seat,5);t.newGame();assert.equal(t.selfProfile.name,'本人');
  assert(!Object.hasOwn(t.state,'selfProfile'));assert(!Object.hasOwn(t.state.settings,'selfProfile'));
  storage.set('ggd_copilot_self_v1','broken');t.loadSelfProfile();assert.equal(t.selfProfile.name,'');
  storage.set('ggd_copilot_self_v1',JSON.stringify({name:['bad'],seat:99,included:'true'}));t.loadSelfProfile();assert.equal(t.selfProfile.seat,0);assert.equal(t.selfProfile.included,false);
});
test('补我后的名单进入人数确认；16人满员、无识别结果和过期席位提示调整',()=>{
  const confirm=ctx.confirm;let prompt='';ctx.confirm=s=>{prompt=s;return true};
  try{
    t.setSelfProfile({name:'本人',seat:0,included:false});t.setOcrResults(Array.from({length:15},(_,i)=>ocrRow(i<14?'玩家'+i:'')));
    assert(prompt.includes('15 个昵称'));assert(prompt.includes('15 人'));assert.equal(t.state.players.length,15);assert.equal(elements.get('#applyOcrBtn').disabled,false);
    assert(elements.get('#ocrPreview').innerHTML.includes('ocr-me'));assert(elements.get('#ocrRosterSummary').textContent.includes('14 个昵称 + 我 1 人 = 15 人'));
    assert.throws(()=>t.composeOcrRoster(Array(16).fill(ocrRow('玩家')),{name:'本人',seat:0,included:false}));
    assert.throws(()=>t.composeOcrRoster([ocrRow('')],{name:'本人',seat:0,included:false}));
    assert.throws(()=>t.composeOcrRoster([ocrRow('甲')],{name:'本人',seat:15,included:false}));
  }finally{ctx.confirm=confirm;}
});
test('首次昵称未设置时保留识别预览并提示填写，不默默漏掉自己',()=>{
  const confirm=ctx.confirm;ctx.confirm=()=>{throw Error('尚未补自己不应先扩容')};
  try{t.setOcrResults(Array(9).fill(ocrRow('玩家')));assert.equal(t.state.players.length,8);assert.equal(elements.get('#applyOcrBtn').disabled,true);assert(elements.get('#ocrRosterSummary').textContent.includes('请先填写'));}
  finally{ctx.confirm=confirm;}
});
test('不支持音轨的浏览器明确失败，不偷偷回退默认麦克风',()=>{
  ctx.navigator.userAgent='Mozilla/5.0 Chrome/134.0.0.0';assert.equal(t.trackRecognitionSupported(),false);
  t.state.settings.audioSource='shared';t.startMic();assert.equal(t.listening,false);assert.equal(t.recog,null);
  assert(elements.get('#recStatus').textContent.includes('不支持'));
});
test('云端地址拒绝明文远端和内嵌凭据，热词包含本局自定义昵称职业地点',()=>{
  assert.equal(t.cloudSocketUrl('https://speech.example.test'),'wss://speech.example.test/api/asr');
  assert.equal(t.cloudSocketUrl('http://localhost:8774'),'ws://localhost:8774/api/asr');
  assert.throws(()=>t.cloudSocketUrl('http://speech.example.test'),/HTTPS/);
  assert.throws(()=>t.cloudSocketUrl('https://secret@example.test'),/密钥/);
  t.state.players[0].name='淼淼';t.state.settings.customRoles=['测试职业'];t.state.settings.customLocations.mallard=[{name:'侧厅',aliases:[]}];
  const words=t.cloudHotwords();assert(words.includes('淼淼'));assert(words.includes('测试职业'));assert(words.includes('侧厅'));assert.equal(new Set(words).size,words.length);
});
const cloudStub=()=>({round:t.state.meeting,confirmed:new Set(),speakers:new Map()});
test('鹅鸭杀热词覆盖职业、口语术语和本轮地图别称，玩家昵称优先',()=>{
  t.state.players.forEach((p,i)=>p.name='昵称'+i);
  let words=t.cloudHotwords();
  assert.equal(words.slice(0,8).join(','),t.state.players.map(p=>p.name).join(','));
  for(const word of ['鹅鸭杀','加拿大鹅','殡仪员','鹈鹕','呆呆鸟','秃鹫','工程师','身份窃贼','过麦','报点','对跳','面刀','双刀','拉铃','吃尸体','跳管道','弃票','抗推','变形鸭','食堂','阳光房'])assert(words.includes(word),word);
  t.setMap('mothergoose');words=t.cloudHotwords();
  for(const word of ['电力室','电房','电气室','机房','工程师'])assert(words.includes(word),word);
  assert(!words.includes('阳光房'));
});
test('大量自定义热词去重、过滤空值及超长别名，仍符合后端160词限制',()=>{
  t.state.players[0].name='过麦';t.state.players[1].name='淼淼';
  t.state.settings.customRoles=Array.from({length:80},(_,i)=>'自定义职业'+i);
  t.state.settings.customLocations.mallard=[{name:'侧厅',aliases:['','别'.repeat(31),'侧厅别称']}];
  const words=t.cloudHotwords();
  assert.equal(words[0],'过麦');assert.equal(words[1],'淼淼');assert(words.includes('侧厅别称'));
  assert.equal(words.length,160);assert.equal(new Set(words).size,words.length);
  assert(words.every(x=>x.length>0&&x.length<=30));assert(words.includes('报点'));
});
test('云端只写确认句；全量重发不重复记账或重复过麦',()=>{
  const s=cloudStub();t.setCloud(s);
  t.applyCloudResult(s,[{text:'我在厨房',start_time:0,end_time:500,definite:false}]);assert.equal(t.state.speeches.length,0);
  const u={text:'我在厨房，过麦',start_time:0,end_time:1000,definite:true};
  t.applyCloudResult(s,[u]);t.applyCloudResult(s,[u]);assert.equal(t.state.speeches.length,1);assert.equal(t.state.activeSpeakerId,t.state.players[1].id);
});
test('二遍结果保留初次分句归属，自报号优先；不同分句重复原话不丢失',()=>{
  const s=cloudStub(),first=t.state.activeSpeakerId;t.setCloud(s);
  t.applyCloudResult(s,[{text:'我在',start_time:0,end_time:500,definite:false}]);t.state.activeSpeakerId=t.state.players[2].id;
  t.applyCloudResult(s,[{text:'我在厨房',start_time:0,end_time:900,definite:true}]);assert.equal(t.state.speeches[0].playerId,first);
  t.applyCloudResult(s,[{text:'我是5号，我在厨房',start_time:1000,end_time:1900,definite:true}]);assert.equal(t.state.speeches[1].playerId,t.state.players[4].id);
  t.applyCloudResult(s,[{text:'我是5号，我在厨房',start_time:2000,end_time:2900,definite:true}]);assert.equal(t.state.speeches.length,3);
});
test('云端取消后迟到结果不能进入新局，无效分句不能落库',()=>{
  const s=cloudStub();t.setCloud(s);assert.throws(()=>t.applyCloudResult(s,[{text:'无时间戳',definite:true}]),/时间戳/);
  t.stopMic(true);t.applyCloudResult(s,[{text:'迟到',start_time:0,end_time:200,definite:true}]);assert.equal(t.state.speeches.length,0);
});
test('真实二遍首句省略零起点，定稿仍归初次发言人且不重复过麦',()=>{
  const s=cloudStub(),first=t.state.activeSpeakerId;t.setCloud(s);
  t.applyCloudResult(s,[{text:'我在厨房',end_time:600,definite:false}]);
  t.state.activeSpeakerId=t.state.players[2].id;
  const u={text:'我在厨房，过麦。',end_time:7942,definite:true};
  t.applyCloudResult(s,[u]);assert.equal(t.state.speeches[0].playerId,first);
  const next=t.state.activeSpeakerId;t.applyCloudResult(s,[u]);t.applyCloudResult(s,[{...u,start_time:0}]);
  assert.equal(t.state.speeches.length,1);assert.equal(t.state.activeSpeakerId,next);assert(t.listening);
});
test('首句省略时间后全量返回第二句，同文发言仍独立保留',()=>{
  const s=cloudStub();t.setCloud(s);
  const first={text:'我在厨房',end_time:900,definite:true};t.applyCloudResult(s,[first]);
  t.state.activeSpeakerId=t.state.players[1].id;
  const second={text:'我在厨房',start_time:1400,end_time:2400,definite:true};
  t.applyCloudResult(s,[first,second]);t.applyCloudResult(s,[first,second]);
  assert.equal(t.state.speeches.length,2);assert.equal(t.state.speeches[1].playerId,t.state.players[1].id);
});
test('零起点兼容不放过空值、负值、缺结束时间或后续句缺起点',()=>{
  const s=cloudStub();t.setCloud(s);
  for(const fields of [{start_time:null,end_time:900},{start_time:-1,end_time:900},{start_time:'0',end_time:900},{end_time:-1},{}])
    assert.throws(()=>t.applyCloudResult(s,[{text:'不合法',definite:true,...fields}]),/时间戳/);
  assert.throws(()=>t.applyCloudResult(s,[{text:''},{text:'后续缺起点',end_time:1900,definite:true}]),/时间戳/);
  assert.equal(t.state.speeches.length,0);
});
test('结束本轮等待云端末句确认，再关闭会议且麦克风释放',()=>{
  let flush=false,stopped=false;const s={...cloudStub(),ready:true,input:{disconnect(){}},stream:{getTracks:()=>[{stop(){stopped=true}}]},processor:{port:{postMessage(v){flush=v==='flush'}},disconnect(){}}};
  t.setCloud(s);t.endMeeting();assert(flush);assert(stopped);assert.equal(t.state.meetingActive,true);
  t.applyCloudResult(s,[{text:'最后一句',start_time:0,end_time:500,definite:true}]);t.completeCloud(s);
  assert.equal(t.state.meetingActive,false);assert.equal(t.state.speeches[0].text,'最后一句');assert.equal(t.listening,false);
});
test('音频工作线程44.1/48kHz跨块重采样，200ms分包及尾包正确',()=>{
  for(const sampleRate of [44100,48000]){
    let Processor;const output=[];
    const worklet={sampleRate,AudioWorkletProcessor:class{constructor(){this.port={postMessage:msg=>output.push(msg)}}},registerProcessor(_,ctor){Processor=ctor}};
    vm.runInNewContext(t.CLOUD_WORKLET,worklet);const p=new Processor();
    const samples=sampleRate+1000;
    for(let i=0;i<samples;i+=128)p.process([[new Float32Array(Math.min(128,samples-i)).fill(.25)]]);
    p.port.onmessage({data:'flush'});const packets=output.filter(x=>x.pcm);
    assert.equal(packets.reduce((n,x)=>n+x.pcm.byteLength,0),Math.floor(samples*16000/sampleRate)*2);
    assert(packets.slice(0,-1).every(x=>x.pcm.byteLength===6400));assert.equal(new DataView(packets[0].pcm).getInt16(0,true),8192);assert(output.at(-1).flushed);
  }
});
function cloudFixture(auth={authMode:'shared',password:'fixture-password'}){
  const sockets=[];let stopped=0,closed=0,graphs=0;
  ctx.WebSocket=class {
    static OPEN=1;
    constructor(){this.readyState=1;this.bufferedAmount=0;this.sent=[];sockets.push(this)}
    send(data){this.sent.push(data)}close(){this.readyState=3;this.onclose?.()}
    message(data){this.onmessage({data:JSON.stringify(data)})}
  };
  const audio=()=>({connect(next){return next},disconnect(){}});
  ctx.AudioWorkletNode=class {constructor(){Object.assign(this,audio());this.port={postMessage(){}};graphs++}};
  const track={stop(){stopped++},addEventListener(){}};
  const s={round:t.state.meeting,url:'wss://fixture/api/asr',auth,channels:[],ready:false,finishing:false,
    stream:{getTracks:()=>[track],getAudioTracks:()=>[track]},context:{
      createMediaStreamSource:audio,createBiquadFilter:()=>({...audio(),frequency:{}}),createGain:()=>({...audio(),gain:{}}),
      createDynamicsCompressor:()=>({...audio(),threshold:{},ratio:{}}),close(){closed++;return Promise.resolve()}}};
  t.setCloud(s);t.connectCloudChannel(s);sockets[0].onopen();sockets[0].message({type:'ready',rolloverAfter:240});
  return {s,sockets,get stopped(){return stopped},get closed(){return closed},get graphs(){return graphs}};
}
test('个人凭据独立于网站口令，缺失或非法密钥不可回退',()=>{
  elements.get('#asrAuthMode').value='personal';elements.get('#asrPassword').value='site-password';
  elements.get('#asrResourceId').value='volc.seedasr.sauc.duration';
  for(const key of ['', 'bad key', 'bad\nkey', '中文', 'a'.repeat(2049)]){
    elements.get('#asrApiKey').value=key;assert.throws(()=>t.readCloudAuth(),/API Key/);
  }
  elements.get('#asrApiKey').value='visitor-private-key';const auth=t.readCloudAuth();
  assert.equal(auth.apiKey,'visitor-private-key');assert.equal(auth.password,undefined);
  elements.get('#asrResourceId').value='invalid';assert.throws(()=>t.readCloudAuth(),/服务版本/);
  elements.get('#asrAuthMode').value='shared';assert.equal(t.readCloudAuth().password,'site-password');
  assert.equal(t.readCloudAuth().apiKey,undefined);
});
test('个人密钥不进入存档，续接沿用本次凭据，结束后释放',()=>{
  const auth={authMode:'personal',apiKey:'visitor-private-key',resourceId:'volc.seedasr.sauc.duration'};
  const f=cloudFixture(auth);
  assert.equal(JSON.parse(f.sockets[0].sent[0]).apiKey,auth.apiKey);
  elements.get('#asrApiKey').value='different-key';
  timers.get(f.s.current.rollover).fn();f.sockets[1].onopen();
  const next=JSON.parse(f.sockets[1].sent[0]);assert.equal(next.apiKey,auth.apiKey);assert.equal(next.password,undefined);
  say(1,'我在厨房');t.archiveGame();
  assert(!JSON.stringify(t.state).includes('visitor-private-key'));
  assert(!JSON.stringify(t.history).includes('visitor-private-key'));
  assert(!Array.from(storage.values()).join('').includes('visitor-private-key'));
  t.stopMic(true);assert.equal(f.s.auth,null);
});
test('个人和网站输入切换显示，识别期间禁止修改凭据',()=>{
  elements.get('#asrAuthMode').value='personal';t.renderRecorder();
  assert.equal(elements.get('#asrSharedSettings').hidden,true);assert.equal(elements.get('#asrPersonalSettings').hidden,false);
  cloudFixture();t.renderRecorder();
  for(const id of ['asrAuthMode','asrApiKey','asrResourceId','clearAsrApiKey'])assert.equal(elements.get('#'+id).disabled,true);
  t.stopMic(true);elements.get('#asrAuthMode').value='shared';t.renderRecorder();
  assert.equal(elements.get('#asrPersonalSettings').hidden,true);assert.equal(elements.get('#asrApiKey').disabled,false);
});
test('云端续接不重开麦克风，音频切换后先等旧末句再归属新发言',()=>{
  const f=cloudFixture(),s=f.s,old=f.sockets[0],processor=s.processor;
  timers.get(s.current.rollover).fn();const next=f.sockets[1];next.onopen();
  processor.port.onmessage({data:{pcm:'before',rms:.2}});assert.equal(old.sent.at(-1),'before');
  next.message({type:'ready',rolloverAfter:240});
  assert.equal(JSON.parse(old.sent.at(-1)).type,'stop');
  processor.port.onmessage({data:{pcm:'after',rms:.2}});assert.equal(next.sent.at(-1),'after');
  const result=text=>({type:'result',utterances:[{text,start_time:0,end_time:1000,definite:true}]});
  next.message(result('我是工程师'));assert.equal(t.state.speeches.length,0);
  old.message(result('我在厨房，过麦'));assert.equal(t.state.speeches.length,1);
  old.message({type:'done'});assert.equal(t.state.speeches.length,2);
  assert.equal(t.state.speeches[0].playerId,t.state.players[0].id);
  assert.equal(t.state.speeches[1].playerId,t.state.players[1].id);
  next.message(result('我是工程师'));assert.equal(t.state.speeches.length,2);
  old.onclose();assert(t.listening);assert.equal(f.stopped,0);assert.equal(f.closed,0);assert.equal(f.graphs,1);assert.equal(s.processor,processor);
  t.finishCloudRecording();processor.port.onmessage({data:{flushed:true}});assert.equal(JSON.parse(next.sent.at(-1)).type,'stop');
  next.message({type:'done'});assert.equal(t.listening,false);assert.equal(f.closed,1);
});
test('续接准备中停止会取消新连接，并保留旧连接最后一句',()=>{
  const f=cloudFixture();timers.get(f.s.current.rollover).fn();const next=f.sockets[1];
  t.finishCloudRecording();assert.equal(next.readyState,3);
  next.message({type:'ready'});assert.equal(f.s.current.socket,f.sockets[0]);
  f.sockets[0].message({type:'result',utterances:[{text:'最后一句',start_time:0,end_time:500,definite:true}]});
  f.sockets[0].message({type:'done'});assert.equal(t.state.speeches.length,1);assert.equal(t.listening,false);assert.equal(f.graphs,1);
});
test('续接期间结束会议，要等两路定稿；迟到消息不能污染新局',()=>{
  const f=cloudFixture();timers.get(f.s.current.rollover).fn();const next=f.sockets[1];next.message({type:'ready'});
  let ended=0;t.finishCloudRecording(()=>ended++);
  next.message({type:'result',utterances:[{text:'新句',start_time:0,end_time:500,definite:true}]});next.message({type:'done'});
  assert.equal(ended,0);assert(t.listening);
  f.sockets[0].message({type:'done'});assert.equal(ended,1);assert.equal(t.state.speeches.length,1);
  t.newGame();next.message({type:'result',utterances:[{text:'迟到',start_time:0,end_time:500,definite:true}]});assert.equal(t.state.speeches.length,0);
});
test('共享音轨静音只提示不停止，有声音后恢复反馈',()=>{
  t.state.settings.audioSource='shared';const f=cloudFixture();f.s.signalAt-=9000;
  f.s.processor.port.onmessage({data:{pcm:'silence',rms:0}});
  assert(elements.get('#cloudLevel').textContent.includes('暂未检测到声音'));
  assert(!elements.get('#cloudLevel').textContent.includes('靠近电脑音箱'));assert(t.listening);
  f.s.processor.port.onmessage({data:{pcm:'speech',rms:.1}});
  assert(elements.get('#cloudLevel').textContent.includes('已检测到声音'));assert(t.listening);
});
test('平台提示匹配实际来源，豆包电脑模式不会误提示手机外放',()=>{
  const ua=ctx.navigator.userAgent;
  try{
    t.state.settings.asrProvider='doubao';t.state.settings.audioSource='shared';
    ctx.navigator.userAgent='Macintosh Chrome/159';t.renderAll();
    assert(elements.get('#audioHelp').textContent.includes('屏幕与系统音频录制'));
    assert(!elements.get('#audioHelp').textContent.includes('手机靠近音箱'));
    ctx.navigator.userAgent='Windows NT 10.0 Chrome/159';assert(t.audioInputHelp().includes('Windows'));
    t.selectScene('pc_phone');assert(t.audioInputHelp().includes('手机靠近音箱'));
  }finally{ctx.navigator.userAgent=ua;}
});
test('续接超时停止全部连接和采音，已确认内容保留',()=>{
  const f=cloudFixture();f.sockets[0].message({type:'result',utterances:[{text:'已确认',start_time:0,end_time:500,definite:true}]});
  timers.get(f.s.current.rollover).fn();const connecting=f.s.channels.at(-1);timers.get(connecting.timer).fn();
  assert.equal(t.listening,false);assert.equal(t.state.speeches.length,1);assert(f.sockets.every(ws=>ws.readyState===3));assert.equal(f.closed,1);
  delete ctx.WebSocket;delete ctx.AudioWorkletNode;
});
test('通用OCR从模型元数据读取字典，拒绝缺失或截断字段',()=>{
  const field=(tag,value)=>{const bytes=Buffer.from(value);return Buffer.concat([Buffer.from([tag,bytes.length]),bytes]);};
  const meta=Buffer.concat([field(10,'character'),field(18,'淼\nY\n々')]);
  const model=Buffer.concat([Buffer.from([8,6]),field(58,'unused graph'),field(114,meta)]);
  assert.equal(t.portableCharacters(model).join('|'),'|淼|Y|々| ');
  assert.throws(()=>t.portableCharacters(model.subarray(0,-1)),/不完整/);
  assert.throws(()=>t.portableCharacters(Buffer.from([8,6])),/缺少/);
});
test('通用OCR解码保留被空白隔开的重复字和符号，拒绝错配字典',()=>{
  const chars=['','淼','Y','々',' '],indices=[1,1,0,1,0,2,2,3,0];
  const data=new Float32Array(indices.length*chars.length);indices.forEach((v,i)=>data[i*chars.length+v]=.95);
  const output={dims:[1,indices.length,chars.length],data};
  const result=t.decodePortableText(output,chars);assert.equal(result.text,'淼淼Y々');assert(result.confidence>94);
  assert.throws(()=>t.decodePortableText(output,['','淼']),/不匹配/);
});
test('通用OCR输入使用BGR通道、高48、归一化与零补边',()=>{
  const data=new Uint8ClampedArray(2*48*4);data.set([255,0,0,255,0,0,255,255]);
  const result=t.portableTensor({width:2,height:48,data}),plane=48*320;
  assert.equal(result.dims.join(','),'1,3,48,320');
  assert.equal(result.data[0],-1);assert.equal(result.data[1],1);assert.equal(result.data[2*plane],1);assert.equal(result.data[plane],-1);
  assert.equal(result.data[2],0);assert.equal(result.data[plane+319],0);
});
(async()=>{
  t.reset();document.querySelector('#ocrEngine').value='portable';document.querySelector('#ocrLayout').value='auto';document.querySelector('#ocrFile').files=[{}];
  t.setOcrImage({width:100,height:100},[{x:.1,y:.2,w:.25,h:.2}]);
  let resolvePortable;t.setPortableSession(new Promise(resolve=>resolvePortable=resolve));
  const portable=t.runOcr();await new Promise(setImmediate);t.invalidateOcr();resolvePortable({session:{},characters:[]});await portable;
  assert.equal(elements.get('#ocrPreview').innerHTML,'');assert.equal(elements.get('#applyOcrBtn').disabled,true);
  t.setPortableSession(null);passed++;console.log('PASS 通用OCR取消后迟到的模型不恢复旧候选');
  t.reset();ctx.location.hostname='127.0.0.1';document.querySelector('meta[name="ggd-local-ocr"]').content='apple-vision';
  t.setSelfProfile({name:'本人',seat:0,included:false});
  document.querySelector('#ocrEngine').value='native';document.querySelector('#ocrLayout').value='auto';document.querySelector('#ocrFile').files=[{}];
  t.setOcrImage({width:100,height:100,toBlob:resolve=>resolve(new Blob(['image']))},[{x:.1,y:.2,w:.25,h:.2}]);
  let resolveFetch,signal;ctx.AbortController=AbortController;
  ctx.fetch=(_,options)=>{signal=options.signal;return new Promise(resolve=>resolveFetch=resolve)};
  const ocr=t.runOcr();await new Promise(setImmediate);t.invalidateOcr();assert(signal.aborted);
  resolveFetch({ok:true,json:async()=>({width:100,height:100,lines:[]})});await ocr;
  assert.equal(elements.get('#ocrPreview').innerHTML,'');assert.equal(elements.get('#applyOcrBtn').disabled,true);
  passed++;console.log('PASS 本机OCR取消后迟到的响应不恢复旧候选');
  const createElement=document.createElement;
  const previewQuery=elements.get('#ocrPreview').querySelector;
  elements.get('#ocrPreview').querySelector=()=>node();
  document.createElement=tag=>{const el=node();if(tag==='canvas'){el.getContext=()=>({drawImage(){}});el.setAttribute=()=>{};}return el;};
  ctx.fetch=async()=>({ok:true,json:async()=>({width:100,height:100,lines:[{x:.12,y:.22,w:.1,h:.1,candidates:[{text:'测试昵称',confidence:1}]}]})});
  try{await t.runOcr();assert.equal(elements.get('#applyOcrBtn').disabled,false);assert(elements.get('#ocrPreview').innerHTML.includes('测试昵称'));assert(elements.get('#ocrStatus').textContent.includes('本机高精度识别完成'));}
  finally{document.createElement=createElement;elements.get('#ocrPreview').querySelector=previewQuery;}
  passed++;console.log('PASS 本机OCR成功响应经过完整页面流程生成可填入名单');
  delete ctx.fetch;delete ctx.AbortController;delete ctx.location.hostname;
  const originalUA=ctx.navigator.userAgent;
  ctx.navigator.userAgent='Mozilla/5.0 Chrome/140.0.0.0';
  let finishPermission;
  ctx.navigator.mediaDevices={getUserMedia:()=>new Promise(resolve=>finishPermission=resolve)};
  t.reset();t.state.settings.audioSource='enhanced';t.startMic();t.stopMic();
  let released=false;finishPermission({getTracks:()=>[{stop(){released=true}}]});await new Promise(setImmediate);
  assert(released);assert.equal(t.audioSession,null);assert.equal(t.listening,false);passed++;console.log('PASS 取消录音后迟到的授权释放音轨');
  let closed=0,stopped=0;const track=()=>({kind:'audio',readyState:'live',enabled:true,listeners:new Set(),stop(){stopped++;this.readyState='ended'},addEventListener(_,fn){this.listeners.add(fn)},removeEventListener(_,fn){this.listeners.delete(fn)},end(){this.readyState='ended';for(const fn of [...this.listeners])fn()}});
  const sourceTrack=track();let outputTrack;
  const parameter=()=>({value:0,setTargetAtTime(){}});
  const audioNode=()=>({connect(next){return next},disconnect(){}});
  ctx.AudioContext=class {
    createMediaStreamSource(){return audioNode()}createBiquadFilter(){return {...audioNode(),frequency:parameter()}}
    createGain(){return {...audioNode(),gain:parameter()}}
    createDynamicsCompressor(){return {...audioNode(),threshold:parameter(),knee:parameter(),ratio:parameter(),attack:parameter(),release:parameter()}}
    createMediaStreamDestination(){const output=outputTrack=track();return {...audioNode(),stream:{getAudioTracks:()=>[output],getTracks:()=>[output]}}}
    resume(){return Promise.resolve()}close(){closed++;return Promise.resolve()}
  };
  let displayOptions,displayRequests=0;
  ctx.navigator.mediaDevices={getDisplayMedia:async options=>{displayOptions=options;displayRequests++;return {getTracks:()=>[sourceTrack],getAudioTracks:()=>[sourceTrack]}}};
  t.reset();t.state.settings.audioSource='shared';t.startMic();const r=t.recog;let received;
  r.start=track=>{received=track;r.onstart()};await new Promise(setImmediate);
  assert.equal(received,outputTrack);assert.notEqual(received,sourceTrack);assert.equal(t.audioSession.gain.gain.value,2);
  assert.equal(displayOptions.systemAudio,'include');assert.equal(displayOptions.audio.suppressLocalAudioPlayback,false);
  t.stopMic();assert.equal(closed,1);assert.equal(stopped,1);assert.equal(sourceTrack.enabled,false);assert.equal(sourceTrack.readyState,'live');
  assert(elements.get('#sharedAudioStatus').textContent.includes('已暂停上传'));assert.equal(sourceTrack.listeners.size,1);
  t.startMic();await new Promise(setImmediate);assert.equal(displayRequests,1);assert.equal(sourceTrack.enabled,true);
  assert.equal(t.audioSession.stream.getAudioTracks()[0],sourceTrack);
  t.endDesktopSharing();assert.equal(sourceTrack.readyState,'ended');assert.equal(closed,2);assert.equal(elements.get('#sharedAudioControls').hidden,true);
  passed++;console.log('PASS 浏览器识别暂停断开处理，继续复用授权，结束共享释放全部资源');
  t.reset();t.state.settings.audioSource='shared';const raceTrack=track();let raceRequests=0,resumeCount=0,resolveOldResume;
  ctx.navigator.mediaDevices={getDisplayMedia:async()=>{raceRequests++;return {getTracks:()=>[raceTrack],getAudioTracks:()=>[raceTrack]}}};
  const normalResume=ctx.AudioContext.prototype.resume;
  ctx.AudioContext.prototype.resume=function(){return ++resumeCount===1?new Promise(resolve=>resolveOldResume=resolve):Promise.resolve()};
  try{
    t.startMic();await new Promise(setImmediate);t.stopMic();assert.equal(raceTrack.enabled,false);
    t.startMic();await new Promise(setImmediate);assert.equal(raceRequests,1);assert.equal(raceTrack.enabled,true);
    const current=t.audioSession;resolveOldResume();await new Promise(setImmediate);
    assert.equal(t.audioSession,current);assert.equal(raceTrack.enabled,true);assert.equal(raceTrack.readyState,'live');
    t.stopMic(true);assert.equal(raceTrack.readyState,'ended');
  }finally{ctx.AudioContext.prototype.resume=normalResume;}
  passed++;console.log('PASS 快速暂停重开时，迟到的旧音频启动不会关掉新一轮共享');
  ctx.navigator.mediaDevices={getDisplayMedia:async()=>({getTracks:()=>[track()],getAudioTracks:()=>[]})};
  t.reset();t.state.settings.audioSource='shared';t.startMic();await new Promise(setImmediate);
  assert.equal(t.listening,false);assert(elements.get('#recStatus').textContent.includes('没有音轨'));passed++;console.log('PASS 无共享音轨明确报错');
  for(const platform of ['Macintosh','Windows NT 10.0']){
    ctx.navigator.userAgent=platform+' Chrome/159.0';
    t.reset();const f=cloudFixture();t.stopMic();t.reset();
    ctx.AudioContext.prototype.audioWorklet={addModule:async()=>{}};
    const audio=track(),video=track();video.kind='video';video.getSettings=()=>({displaySurface:'monitor'});
    ctx.navigator.mediaDevices={getDisplayMedia:async options=>{displayOptions=options;return {getTracks:()=>[audio,video],getAudioTracks:()=>[audio],getVideoTracks:()=>[video]}}};
    t.state.settings.asrProvider='doubao';t.state.settings.audioSource='shared';
    elements.get('#asrServer').value='https://fixture';elements.get('#asrPassword').value='fixture-password';
    await t.startCloudRecognition();const ws=f.sockets.at(-1);
    assert.equal(f.sockets.length,2);assert.equal(displayOptions.systemAudio,'include');
    assert.equal(displayOptions.windowAudio,'system');assert.equal(displayOptions.video.displaySurface,'monitor');
    assert.equal(displayOptions.audio.suppressLocalAudioPlayback,false);
    ws.onopen();ws.message({type:'ready'});video.end();
    assert(t.listening);assert.equal(audio.readyState,'ended');assert.equal(video.readyState,'ended');
    ws.message({type:'result',utterances:[{text:'最后一句',start_time:0,end_time:500,definite:true}]});
    ws.message({type:'done'});assert.equal(t.listening,false);assert.equal(t.state.speeches[0].text,'最后一句');
    passed++;console.log('PASS '+platform+' 豆包共享无需麦克风权限，停止共享画面保留末句');
  }
  t.reset();const reuse=cloudFixture();t.stopMic(true);t.reset();let sharedRequests=0;
  const sharedAudio=track(),sharedVideo=track();sharedVideo.kind='video';sharedVideo.getSettings=()=>({displaySurface:'monitor'});
  ctx.navigator.mediaDevices={getDisplayMedia:async()=>{sharedRequests++;return {getTracks:()=>[sharedAudio,sharedVideo],getAudioTracks:()=>[sharedAudio],getVideoTracks:()=>[sharedVideo]}}};
  t.state.settings.asrProvider='doubao';t.state.settings.audioSource='shared';
  const beginCloud=async()=>{elements.get('#asrServer').value='https://fixture';elements.get('#asrPassword').value='fixture-password';await t.startCloudRecognition();const ws=reuse.sockets.at(-1);ws.onopen();ws.message({type:'ready'});return ws;};
  let reuseSocket=await beginCloud();t.endMeeting();assert.equal(sharedAudio.enabled,false);assert.equal(sharedAudio.readyState,'live');
  reuseSocket.message({type:'done'});assert(!t.listening);assert.equal(t.state.meetingActive,false);assert.equal(reuseSocket.readyState,3);
  assert.equal(sharedAudio.listeners.size,1);assert.equal(sharedVideo.listeners.size,1);
  reuseSocket=await beginCloud();assert.equal(sharedRequests,1);assert.equal(sharedAudio.enabled,true);
  t.stopMic();reuseSocket.message({type:'done'});assert(!t.listening);assert.equal(sharedAudio.enabled,false);
  reuseSocket=await beginCloud();assert.equal(sharedRequests,1);
  t.endDesktopSharing();assert.equal(sharedAudio.readyState,'ended');assert.equal(sharedVideo.readyState,'ended');
  reuseSocket.message({type:'done'});assert(!t.listening);
  passed++;console.log('PASS 豆包跨轮和暂停复用一次共享，暂停关闭连接，主动结束释放声音和画面');
  t.reset();let stoppedStream;
  ctx.navigator.mediaDevices={getDisplayMedia:async()=>{const a=track(),v=track();v.kind='video';return stoppedStream={getTracks:()=>[a,v],getAudioTracks:()=>[a],getVideoTracks:()=>[v]}}};
  await t.captureDesktopAudio();t.newGame();assert(stoppedStream.getTracks().every(x=>x.readyState==='ended'));
  await t.captureDesktopAudio();t.selectScene('pc_phone');assert(stoppedStream.getTracks().every(x=>x.readyState==='ended'));
  await t.captureDesktopAudio();stoppedStream.getVideoTracks()[0].end();assert.equal(elements.get('#sharedAudioControls').hidden,true);
  passed++;console.log('PASS 新局、换场景和浏览器撤销授权清理保留共享');
  for(const surface of ['browser','monitor']){
    const audio=track(),video=track();video.getSettings=()=>({displaySurface:surface});
    ctx.navigator.mediaDevices={getDisplayMedia:async()=>({getTracks:()=>[audio,video],getAudioTracks:()=>surface==='browser'?[audio]:[],getVideoTracks:()=>[video]})};
    await assert.rejects(()=>t.captureDesktopAudio(),surface==='browser'?/浏览器标签页/:/没有音轨/);
    assert.equal(audio.readyState,'ended');assert.equal(video.readyState,'ended');
    passed++;console.log('PASS 错误共享目标 '+surface+' 拒绝并释放所有音轨');
  }
  ctx.navigator.userAgent='Macintosh Chrome/159';
  ctx.navigator.mediaDevices={getDisplayMedia:async()=>{throw Object.assign(Error('denied'),{name:'NotAllowedError'})}};
  await assert.rejects(()=>t.captureDesktopAudio(),/屏幕与系统音频录制/);passed++;console.log('PASS Mac 拒绝授权给出系统权限路径');
  t.reset();t.state.settings.asrProvider='doubao';t.state.settings.audioSource='shared';
  elements.get('#asrServer').value='https://fixture';elements.get('#asrPassword').value='fixture-password';
  ctx.navigator.mediaDevices={getDisplayMedia:()=>new Promise(resolve=>finishPermission=resolve)};
  const pendingCloud=t.startCloudRecognition();t.stopMic();
  const lateAudio=track(),lateVideo=track();lateVideo.getSettings=()=>({displaySurface:'monitor'});
  finishPermission({getTracks:()=>[lateAudio,lateVideo],getAudioTracks:()=>[lateAudio],getVideoTracks:()=>[lateVideo]});await pendingCloud;
  assert.equal(lateAudio.readyState,'ended');assert.equal(lateVideo.readyState,'ended');assert(!t.listening);
  passed++;console.log('PASS 豆包共享取消后迟到授权释放声音和画面');
  delete ctx.WebSocket;delete ctx.AudioWorkletNode;
  ctx.navigator.userAgent=originalUA;delete ctx.AudioContext;delete ctx.navigator.mediaDevices;
  t.reset();say(3,'我是工程师，我在餐厅');t.state.activeSpeakerId=t.state.players[2].id;
  let exported;ctx.URL={createObjectURL(blob){exported=blob;return 'blob:test'},revokeObjectURL(){}};
  elements.get('#asrApiKey').value='private-export-test';
  t.exportCurrentGame();const exportedText=await exported.text();
  assert(!exportedText.includes('private-export-test'));assert(!exportedText.includes('apiKey'));
  const restored=t.normalizeGame(JSON.parse(exportedText).state);
  assert.equal(restored.activeSpeakerId,t.state.activeSpeakerId);assert.equal(restored.startedAt,t.state.startedAt);
  assert.equal(restored.meeting,t.state.meeting);passed++;console.log('PASS 导出往返保留当前发言人、计时、地图与轮次');
  t.setMap('upstairs');t.saveRoleNote(t.state.players[0].id,'Spotter');say(1,'我在镜室门口');
  t.exportCurrentGame();const upstairsExport=await exported.text();t.reset();
  assert(await t.importCurrentGame({text:async()=>upstairsExport}));
  assert.equal(t.state.settings.mapId,'upstairs');assert.equal(t.state.roleNotes[0].role,'观察手');
  assert.equal(t.state.speeches.at(-1).mapId,'upstairs');assert.equal(t.state.speeches.at(-1).text,'我在镜室门口');
  passed++;console.log('PASS 楼上与新增模式职业真实 JSON 导出导入保留');
  t.reset();say(1,'我是工程师');const before=t.state;
  assert.equal(await t.importCurrentGame({text:async()=>JSON.stringify({players:[null],speeches:[]})}),false);assert.equal(t.state,before);
  console.log('PASS 原子导入失败不改动原局');
  t.state.settings.scene='phone_local';
  const payload=JSON.parse(JSON.stringify(t.state));payload.settings.scene='pc';payload.settings.mapId='jungle';payload.settings.customLocations.jungle=[{name:'神殿侧室',aliases:['侧室']}];payload.roleNotes=[{playerId:payload.players[0].id,role:'工程师',meeting:1,ts:Date.now()}];
  assert.equal(await t.importCurrentGame({text:async()=>JSON.stringify({version:3,state:payload})}),true);
  assert.equal(t.state.settings.scene,'phone_local');assert.equal(t.state.settings.mapId,'jungle');assert.equal(t.state.roleNotes.length,1);assert.equal(t.state.settings.customLocations.jungle[0].name,'神殿侧室');
  t.state.settings.scene='pc_phone';payload.settings.audioSource='shared';
  t.state.settings.asrProvider='doubao';t.state.settings.asrServer='https://trusted.example.test';payload.settings.asrProvider='browser';payload.settings.asrServer='https://imported.example.test';
  assert.equal(await t.importCurrentGame({text:async()=>JSON.stringify({version:3,state:payload})}),true);
  assert.equal(t.state.settings.scene,'pc_phone');assert.equal(t.state.settings.audioSource,'browser');passed++;console.log('PASS 手机记录导入电脑对局后仍使用手机麦克风');
  assert.equal(t.state.settings.asrProvider,'doubao');assert.equal(t.state.settings.asrServer,'https://trusted.example.test');passed++;console.log('PASS 导入对局不会替换本机云端地址或识别引擎');
  console.log(`PASS 有效导入保留地图别名与职业笔记，并保留本机场景\n${passed+2} 项通过`);
})().catch(e=>{console.error(e);process.exitCode=1});
