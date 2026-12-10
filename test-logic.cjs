/* test-logic.cjs — 核心計算邏輯的回歸測試。用法：node test-logic.cjs
 *
 * 為什麼需要這支：verify.cjs 驗的是「檔案在不在、語法過不過」，驗不到「算得對不對」。
 * 而這個專案最容易默默算錯的就是那些週期計算 —— 輪換公式、錨點、換輪邊界。算錯了
 * 畫面照樣顯示，不會報錯，只是數字是假的。其中彩染店的錨點還是靠兩次實際觀測定出來的，
 * 更需要釘住。
 *
 * 作法：用最小 DOM shim 載入「真正的 app.js」，呼叫產品程式碼本身，不另寫一份邏輯來測。
 * （曾經在測試裡複製過一份任務過濾邏輯，結果產品程式碼改了、測試卻照舊通過 —— 測到的
 * 是副本不是本體。）
 *
 * 任一項失敗 → exit 1。
 */
const fs = require('fs');
const path = require('path');

const P = __dirname;
const LF = String.fromCharCode(10);
const read = f => fs.readFileSync(path.join(P, f), 'utf8');

/* ---------- 最小 DOM shim ---------- */
const boxes = {};
const mkBox = () => ({ innerHTML: '', dataset: {}, addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } });
for (const id of ['#ts-list', '#ov-workshop .card-body', '#ov-dye .card-body', '#ov-events .card-body']) boxes[id] = mkBox();
const stub = Object.assign(mkBox(), { classList: { add() {}, remove() {}, contains() { return false; } }, style: {}, hidden: false });
global.document = {
  querySelector: s => boxes[s] || stub,
  querySelectorAll: () => [], getElementById: () => stub,
  addEventListener() {}, createElement: () => stub, documentElement: stub, body: stub,
};
global.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
global.navigator = { onLine: true };
global.window = { addEventListener() {}, location: { search: '' }, matchMedia: () => ({ matches: false, addEventListener() {} }) };

eval(read('skydata.js').replace('window.SKYDATA', 'globalThis.__SD'));
eval(read('zh.js').replace('window.SKYZH', 'globalThis.__SZ'));
eval(read('workshop.js').replace('window.WORKSHOP_ROTATION', 'globalThis.__WR').replace('window.WORKSHOP_ANCHOR', 'globalThis.__WA'));
global.window.SKYDATA = globalThis.__SD;
global.window.SKYZH = globalThis.__SZ;
global.window.WORKSHOP_ROTATION = globalThis.__WR;
global.window.WORKSHOP_ANCHOR = globalThis.__WA;

// util/shards/app 必須串成同一次 eval：分開 eval 時 const 宣告的作用域會被關在各自的 eval 內
eval([
  read('util.js'), read('shards.js'), read('app.js'), read('skyenc.js'),
  'globalThis.__api = { nm, zhName, itemZh, itemRowHTML, dexMatch, dexState, shrineDescZh, realmZhIn, workshopWeek, nextWorkshopFlip, dyeWeek, renderWorkshop, renderDye,'
  + ' renderTsCalendar, tsArrival, tsCurrentK, dedupeQuests, qZh, questQueryZh, isGuideRow, isBrokenRow,'
  + ' treeNeedsPass, seasonTreeSpirits, treeToggle, treeStats, candlePlan,'
  + ' DOUBLE_EVENTS, bonusEvents, bonusNote, activeBonusEvents, activeDoubleEvent, doubleEventHTML, upcomingEvents, renderEvents };',
].join(LF + ';' + LF));
const api = globalThis.__api;
const { parseBonusEvents } = require('./fetch-dbl-wiki.cjs');

/* ---------- 斷言 ---------- */
let fails = 0, passes = 0;
const ok = m => { passes++; console.log('  ✓ ' + m); };
const bad = m => { fails++; console.log('  ✗ ' + m); };
const eq = (got, want, m) => (String(got) === String(want) ? ok(m) : bad(m + '（得到 ' + got + '，應為 ' + want + '）'));
const at = iso => new Date(iso + 'T19:00:00Z'); // 太平洋中午，避開換日邊界

/* ---------- 1. 築巢工坊 13 週輪換 ---------- */
console.log('[1] 築巢工坊家具輪換');
// 錨點驗證：2026-10-23 的輪次曾與 Wiki 自己標的 (current) 比對一致
eq(api.workshopWeek(at('2026-10-23')).week, 3, '2026-10-23 → 第 3 輪（對照過 Wiki 的 current 標記）');
// 換輪在週五
eq(api.workshopWeek(at('2026-10-22')).week, 2, '10-22（週四）仍是第 2 輪');
eq(api.workshopWeek(at('2026-10-23')).week, 3, '10-23（週五）換成第 3 輪');
eq(api.workshopWeek(at('2026-10-29')).week, 3, '10-29（週四）仍是第 3 輪');
eq(api.workshopWeek(at('2026-10-30')).week, 4, '10-30（週五）換成第 4 輪');
// 13 週循環
eq(api.workshopWeek(at('2027-01-22')).week, api.workshopWeek(at('2026-10-23')).week, '相隔 91 天（13 週）同輪');
// 錨點之前不能算爆
const wOld = api.workshopWeek(at('2023-06-15'));
(wOld && wOld.week >= 1 && wOld.week <= 13) ? ok('錨點之前的日期仍落在 1~13 輪') : bad('錨點之前算出 ' + JSON.stringify(wOld));
// 每輪件數不是固定 4（Wiki 內文說 4，實際 2~6）
const counts = (global.window.WORKSHOP_ROTATION || []).map(w => w.length);
eq(counts.length, 13, '資料共 13 輪');
(counts.some(c => c !== 4)) ? ok('每輪件數不固定（' + counts.join(',') + '），渲染實際件數而非寫死 4') : bad('每輪都是 4 件，與觀察不符');
// 下次換輪必為未來的太平洋週五
['2026-10-23', '2026-10-26', '2026-11-01'].forEach(d => {
  const f = api.nextWorkshopFlip(at(d));
  const s = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: '2-digit', hour12: false }).format(f);
  (s.indexOf('Fri') >= 0 && f.getTime() > at(d).getTime()) ? ok(d + ' 的下次換輪是未來的週五（' + s + '）') : bad(d + ' 下次換輪 = ' + s);
});

/* ---------- 2. 彩染店 3 週輪換 ---------- */
console.log('[2] 彩染店輪換');
// 錨點來自兩次實際觀測（見 app.js 的 DYE_ANCHOR 註解），這兩項是整個功能的地基
const d1 = api.dyeWeek(at('2026-10-23'));
eq(d1.week, 2, '2026-10-23 → 第 2 輪（觀測：黃←4綠、紫←4紅、黑←3黃）');
eq(d1.common.join(','), 'green,red', '  常見色 綠/紅');
eq(d1.rare.join(','), 'yellow,purple', '  稀有色 黃/紫');
const d2 = api.dyeWeek(at('2026-10-16'));
eq(d2.week, 1, '2026-10-16 → 第 1 輪（觀測：紫←4紅、青←4藍、黑←3紫）');
eq(d2.common.join(','), 'red,blue', '  常見色 紅/藍');
eq(d2.rare.join(','), 'purple,cyan', '  稀有色 紫/青');
// 換輪在週日
eq(api.dyeWeek(at('2026-10-17')).week, 1, '10-17（週六）仍是第 1 輪');
eq(api.dyeWeek(at('2026-10-18')).week, 2, '10-18（週日）換成第 2 輪');
eq(api.dyeWeek(at('2026-10-25')).week, 3, '10-25（週日）換成第 3 輪');
eq(api.dyeWeek(at('2026-11-13')).week, api.dyeWeek(at('2026-10-23')).week, '相隔 21 天（3 週）同輪');
const dOld = api.dyeWeek(at('2025-01-05'));
(dOld.week >= 1 && dOld.week <= 3) ? ok('錨點之前的日期仍落在 1~3 輪') : bad('錨點之前算出 ' + JSON.stringify(dOld));

/* ---------- 3. 復刻先祖行事曆 ---------- */
console.log('[3] 復刻先祖行事曆');
const ALL = (global.window.SKYDATA.travelingSpirits || []);
const tsBox = boxes['#ts-list'];
tsBox.dataset = {}; tsBox.innerHTML = '';
const now3 = at('2026-10-23');
api.renderTsCalendar(now3, api.tsArrival(api.tsCurrentK(now3)));
const html3 = tsBox.innerHTML;
const dates = [...html3.matchAll(/<span class="d-date">([0-9-]+)/g)].map(m => m[1]);
(dates.length >= ALL.length) ? ok('全部 ' + ALL.length + ' 場歷史都在（列數 ' + dates.length + '）') : bad('列數 ' + dates.length + ' 少於場次 ' + ALL.length);
eq(new Set(dates).size, dates.length, '無重複日期');
const pending = (html3.match(/待官方公布/g) || []).length;
(pending <= 2) ? ok('待公布列 ' + pending + ' 列（上限 2：這一場與下一場）') : bad('待公布 ' + pending + ' 列，過多');
eq(dates[dates.length - 1], '2020-01-31', '最舊一列是 2020-01-31');
(html3.indexOf('更早的場次') >= 0) ? ok('有「更早的場次」收合區') : bad('缺收合區');
// 兌換內容必須延後載入：176 列 × 約 10 項會一次做出上千個節點
eq((html3.match(/dex-items/g) || []).length, 0, '沒有預先產生兌換項目節點');
eq((html3.match(/ts-cal-body/g) || []).length, (html3.match(/載入中…/g) || []).length, '每個展開區都還是待載入狀態');
// 每秒 tick 不得重建（否則使用者展開的那列會被關掉）
tsBox.innerHTML = '__SENTINEL__';
for (let i = 1; i <= 3; i++) { const t = new Date(now3.getTime() + i * 1000); api.renderTsCalendar(t, api.tsArrival(api.tsCurrentK(t))); }
eq(tsBox.innerHTML, '__SENTINEL__', '同一天連續 tick 不重建（展開狀態不會被關掉）');
const nextDay = at('2026-10-24');
api.renderTsCalendar(nextDay, api.tsArrival(api.tsCurrentK(nextDay)));
(tsBox.innerHTML !== '__SENTINEL__') ? ok('跨日會重建（徽章能更新）') : bad('跨日未重建');

/* ---------- 4. 每日任務過濾與翻譯 ---------- */
console.log('[4] 每日任務過濾與翻譯');
// 「Daily Quest Guide」後面接了內容就是真任務，不能當圖解濾掉（2026-10-23 曾整列消失）
eq(api.isGuideRow({ title: 'Daily Quest Guide' }), true, '純「Daily Quest Guide」判為圖解');
eq(api.isGuideRow({ title: 'Daily Quest Guide - Wave to a Friend' }), false, '帶後綴的不是圖解，是真任務');
eq(api.isBrokenRow({ title: '[Quest Title Error]: Unknown' }), true, '來源錯誤字串判為壞列');
eq(api.isBrokenRow({ title: '' }), true, '空標題判為壞列');
eq(api.isBrokenRow({ title: 'Pick up a Crab' }), false, '正常任務不被誤判');
// 去重：SkyHelper 把每則 Discord 訊息當一筆，同一任務常出現兩次
const dup = api.dedupeQuests([
  { title: 'Fly with many butterflies in Butterfly Fields', images: [] },
  { title: 'Fly with many butterflies in the Butterfly Fields', images: [{ url: 'a.jpg' }] },
  { title: 'Ride a Manta in Daylight Prairie', images: [] },
  { title: 'Ride A Manta Quest in Daylight Prairie', images: [{ url: 'b.jpg' }] },
]);
eq(dup.length, 2, '4 筆重複合併為 2 筆');
eq(dup[0].images.length, 1, '合併後保留帶圖那筆的附件');
(dup[0].title.length <= 'Fly with many butterflies in the Butterfly Fields'.length) ? ok('標題取較短（純文字版才是任務原名）') : bad('標題沒取短的');
// 翻譯：這些句型都是從實際來源資料踩出來的
[
  ['Daily Quest Guide - Wave to a Friend', '向朋友揮手'],
  // Treasure Reef 的遊戲官方譯名是「寶礁」（name_dusktriangle / title_dusk_triangle_01），原本自譯「藏寶礁」
  ['Days of Rainbow 2022 - Admire the Rainbow in the Treasure Reef', '在寶礁欣賞彩虹'],
  ['Catch the wandering lights under the sea in Treasure Reef', '在寶礁海底捕捉四散的光'],
  ['Pick up a Crab', '抱起一隻暗蟹'],
  ['Meditation Quest Guide Valley of Triumph - Ice Rink (Meditate overlooking the Frozen Lake)', '在俯瞰冰封湖的位置冥想'],
  ['Catch the wandering lights along the Lower Valley Track', '沿著霞谷下層賽道捕捉四散的光'],
  ['Relive Spirit Quest Valley of Triumph - Bowing Medalist', '重溫鞠躬季軍在霞谷的記憶'],
].forEach(([en, want]) => eq(api.qZh(en), want, '「' + en.slice(0, 46) + (en.length > 46 ? '…' : '') + '」'));
// 翻完不該殘留英文（半英半中最常見的回歸）
['Pick up a Crab', 'Catch the wandering lights under the sea in Treasure Reef'].forEach(en => {
  /[A-Za-z]/.test(api.qZh(en)) ? bad('翻譯殘留英文：' + api.qZh(en)) : ok('「' + en.slice(0, 40) + '」翻譯無殘留英文');
});

/* ---------- 5. 蠟燭預算：兌換樹 ---------- */
console.log('[5] 蠟燭預算：兌換樹與試算');
// 全部用假資料造期望值，資料集每天更新也不會壞
const tierSp = { name: 'T', items: [
  { id: 'a', p: [0, 1], t: 1, cost: { sc: 3 } },
  { id: 'b', p: [1, 1], t: 1, cost: { sc: 5, h: 1 } },
  { id: 'c', p: [2, 0], t: 2, cost: { c: 2 }, sp: 1 },
  { id: 'd', p: [3, 2], t: 2, cost: { sh: 4 }, ult: 1 },
] };
const nodeSp = { name: 'N', items: [
  { id: 'r', p: [0, 1], cost: {} },
  { id: 'x', p: [1, 1], par: 0, cost: { sc: 2 } },
  { id: 'y', p: [2, 1], par: 1, cost: { sc: 4 } },
  { id: 'z', p: [1, 0], par: 0, cost: { sc: 8 } },
] };
eq(api.treeNeedsPass({ sp: 1 }), true, '季卡限定節點需要季卡');
eq(api.treeNeedsPass({ ult: 1 }), true, '終極禮物需要季卡');
eq(api.treeNeedsPass({ name: 'x' }), false, '一般節點不需要季卡');
// tier：單純切換，且不改動傳入的 Set
const s0 = new Set(['a']);
const s1 = api.treeToggle(tierSp, 'b', s0);
eq([...s1].sort().join(','), 'a,b', 'tier 格式：點未解鎖 → 只加該節點');
eq([...s0].join(','), 'a', '  傳入的 Set 沒被改動');
eq([...api.treeToggle(tierSp, 'a', s1)].join(','), 'b', 'tier 格式：點已解鎖 → 只取消該節點');
eq(api.treeToggle(tierSp, 'nope', s0).size, 1, '不存在的 id 不影響結果');
// node：解鎖連祖先、取消連子孫
const n1 = api.treeToggle(nodeSp, 'y', new Set());
eq([...n1].sort().join(','), 'r,x,y', 'node 格式：解鎖末端 → 連祖先一起解鎖');
const n2 = api.treeToggle(nodeSp, 'x', new Set(['r', 'x', 'y', 'z']));
eq([...n2].sort().join(','), 'r,z', 'node 格式：取消中間 → 連子孫取消，其他分支不動');
const nIn = new Set(['r']);
api.treeToggle(nodeSp, 'y', nIn);
eq(nIn.size, 1, 'node 格式也不改動傳入的 Set');
// treeStats
const st1 = api.treeStats([tierSp], new Set(['a', 'c']), true);
eq(st1.total, 4, '有季卡：total 含季卡節點');
eq(st1.done, 2, '  done 計已解鎖');
eq(JSON.stringify(st1.spent), JSON.stringify({ sc: 3, c: 2 }), '  spent 逐鍵加總');
eq(JSON.stringify(st1.remain), JSON.stringify({ sc: 5, h: 1, sh: 4 }), '  remain 逐鍵加總');
const st2 = api.treeStats([tierSp], new Set(['a', 'c']), false);
eq(st2.total, 2, '沒季卡：季卡節點不計入 total');
eq(st2.done, 1, '  季卡節點即使被標記也不計 done');
eq(JSON.stringify(st2.spent), JSON.stringify({ sc: 3 }), '  spent 不含季卡節點');
eq(JSON.stringify(st2.remain), JSON.stringify({ sc: 5, h: 1 }), '  remain 不含季卡節點');
const st3 = api.treeStats([tierSp, nodeSp], new Set(), true);
eq(st3.remain.sc, 3 + 5 + 2 + 4 + 8, '多位先祖的 remain 會合併加總');
// seasonTreeSpirits（用假季節＋暫時塞進假先祖）
const realSp = global.window.SKYDATA.spirits;
global.window.SKYDATA.spirits = [tierSp, nodeSp, { name: 'E', items: [] }, { name: 'M', items: [{ name: 'noid' }] }];
eq(api.seasonTreeSpirits({ spirits: ['N', 'E', 'M', 'T', 'ghost'] }).map(s => s.name).join(','), 'N,T', 'seasonTreeSpirits：依季節順序，略過空樹／缺 id／不存在的先祖');
eq(api.seasonTreeSpirits(null).length, 0, 'seasonTreeSpirits(null) → []');
global.window.SKYDATA.spirits = realSp;
// candlePlan
const pl1 = api.candlePlan({ have: 10, target: 50, perDay: 5, daysLeft: 8 });
eq(pl1.need, 40, 'candlePlan：need = target - have');
eq(pl1.obtainable, 50, '  obtainable = have + perDay × daysLeft');
eq(pl1.ok, true, '  剛好夠 → ok');
eq(pl1.perDayNeeded, 5, '  perDayNeeded = need / daysLeft');
eq(api.candlePlan({ have: 10, target: 51, perDay: 5, daysLeft: 8 }).ok, false, '差 1 根 → 不 ok');
const pl2 = api.candlePlan({ have: 60, target: 50, perDay: 0, daysLeft: 0 });
eq(pl2.need + ',' + pl2.ok + ',' + pl2.perDayNeeded, '0,true,0', '已經夠了：need 0、ok、每天 0');
eq(api.candlePlan({ have: 0, target: 5, perDay: 9, daysLeft: 0 }).perDayNeeded, Infinity, '季節已結束且還差 → perDayNeeded = Infinity');

/* ---------- 6. 雙倍活動：Wiki 解析（fetch-dbl-wiki.cjs） ---------- */
console.log('[6] 雙倍活動：Wiki 解析');
// 全部用自造的 wikitext 與假的 {{#lst:}} 解析器，不碰真實頁面
const WT = [
  "==Radiance Event - December 2030==",
  "From '''Friday, December 4, 2030 at 00:00 PDT (UTC-8)''' through '''Friday, December 17, 2030 at 23:59 PDT (UTC-8)''', players can collect {{Dye||green}} green and {{Dye||White}} white dyes. {{Dye||GREEN}}",
  "",
  "==Days of Giving - December 2030==",
  "{{#lst:Days of Giving|2030}}",
  "{{Clear}}",
  "",
  "==Double Hearts - November 2030==",
  "<!-- Heart note: '''Monday, January 1, 1999 at 00:00 PST''' -->Hearts and Gifts of Light will be doubled starting on '''Friday, November 13, 2030 at 00:00 PDT (UTC-7)''' until '''Thursday, November 26, 2030 at 23:59 PDT (UTC-7)'''.",
  "",
  "==Days of Typo - February 2030==",
  "[[File:Typo.png|left|thumb|180px|Double hearts [[Promo]] image]]From '''Monday, February 10, 2030 at 00:00 PST''' to '''Friday, February 23, 2029 at 23:59 PST''', Hearts are doubled.",
  "",
  "==Days of Nothing - January 2030==",
  "From '''Monday, January 6, 2030 at 00:00 PST''' to '''Sunday, January 12, 2030 at 23:59 PST''', something unrelated happens.",
  "",
  "==Long Event - October 2029==",
  "From '''Monday, October 1, 2029 at 00:00 PDT''' to '''Friday, December 14, 2029 at 23:59 PST''', Hearts are doubled.",
  "",
  "==Double Treasure Candles and Seasonal Light - September 2029==",
  "From '''Friday, September 11, 2029 at 23:59 PDT''' through '''Friday, September 24, 2029 at 23:59 PDT''', eight Seasonal Candle Bunches and eight [[Treasure Candles]].",
  "",
  "==References==",
  "<references />",
].join(LF);
const LST_BODY = "The event began on '''Friday, December 4, 2030 at 00:00 PST (UTC-8)''' and will continue until '''Thursday, December 17, 2030 at 23:59 PST (UTC-8)''', lasting '''14''' days. The event also included a doubling of Seasonal Light and Treasure Candles, and Hearts.";
const lstCalls = [];
const logs = [];
const parsed = parseBonusEvents(WT, (pg, sec) => { lstCalls.push(pg + '|' + sec); return LST_BODY; }, m => logs.push(m));
const byTitle = t => parsed.find(e => e.title === t);
eq(parsed.map(e => e.title).join(','), 'Radiance Event,Days of Giving,Double Hearts,Double Treasure Candles and Seasonal Light', '只留下 4 場有效場次（依頁面順序）');
eq(JSON.stringify(byTitle('Double Hearts')), JSON.stringify({ start: '2030-11-13', end: '2030-11-26', title: 'Double Hearts', kinds: ['heart'] }), '一般場次：日期、title 去掉結尾月份年份、kinds');
eq(JSON.stringify(byTitle('Double Hearts').start), '"2030-11-13"', '  HTML 註解裡的日期不算（註解在日期之前也不會搶走開始日）');
eq(byTitle('Double Treasure Candles and Seasonal Light').kinds.join(','), 'season,treasure', '標題＋內文判斷：season、treasure（順序固定）');
eq(lstCalls.join(';'), 'Days of Giving|2030', '{{#lst:頁名|段名}} 以頁名與段名呼叫解析器');
const dog = byTitle('Days of Giving');
eq(dog.start + '~' + dog.end, '2030-12-04~2030-12-17', '  引用內文的日期（略過 \'\'\'14\'\'\' 這種非日期粗體）');
eq(dog.kinds.join(','), 'season,treasure,heart', '  引用內文的 kinds 依 season、treasure、heart 順序');
eq(dog.dyes, undefined, '  沒有染料就沒有 dyes 欄位');
const rad = byTitle('Radiance Event');
eq(rad.kinds.join(','), 'dye', '染料場次：kinds 只有 dye');
eq(rad.dyes.join(','), 'Green,White', '  dyes 首字大寫、去重（green／GREEN 併成 Green）');
eq(logs.some(l => l.indexOf('Days of Typo') >= 0 && l.indexOf('早於') >= 0), true, '結束早於開始的筆誤場次：略過並印 log（且 File 連結內的巢狀 [[ ]] 不影響解析）');
eq(logs.some(l => l.indexOf('Long Event') >= 0), true, '超過 45 天的場次：略過並印 log');
eq(logs.some(l => l.indexOf('Days of Nothing') >= 0), true, '認不出 kind 的場次：略過並印 log');
eq(parsed.some(e => /references/i.test(e.title)), false, '==References== 不是活動');
eq(parseBonusEvents('沒有任何標題', () => '').length, 0, '頁面格式不對 → 0 場（main 會據此拒絕覆寫檔案）');

/* ---------- 7. 雙倍活動：合併與橫幅（app.js） ---------- */
console.log('[7] 雙倍活動：合併、橫幅、總覽列');
const SDATA = global.window.SKYDATA, SZH = global.window.SKYZH;
const saveBonus = SDATA.bonusEvents, saveEvents = SDATA.events, saveManual = api.DOUBLE_EVENTS.slice(), saveZh = SZH['Days of Giving'];
api.DOUBLE_EVENTS.splice(0, api.DOUBLE_EVENTS.length,
  { start: '2030-01-10', end: '2030-01-20', treasure: 8, note: '手動甲' },
  { start: '2030-03-01', end: '2030-03-10', note: '手動乙' });
SDATA.bonusEvents = [
  { start: '2030-01-10', end: '2030-01-25', title: 'X', kinds: ['heart'] },
  { start: '2030-02-01', end: '2030-02-14', title: 'Days of Giving', kinds: ['season', 'treasure', 'heart'] },
  { start: '2030-02-01', end: '2030-02-14', title: 'Radiance Event', kinds: ['dye'], dyes: ['Green', 'White'] },
  { start: '2030-04-01', end: '2030-04-10', title: 'Radiance Event', kinds: ['dye'], dyes: ['Red', 'Black'] },
  { start: '2030-05-01', end: '2030-05-10', title: 'Radiance Event', kinds: ['dye'] },
];
const merged = api.bonusEvents();
eq(merged.map(e => e.start).join(','), '2030-01-10,2030-02-01,2030-02-01,2030-03-01,2030-04-01,2030-05-01', '合併後依 start 排序；手動有、自動沒有的保留');
eq(merged[0].note + '|' + merged[0].title, '手動甲|undefined', '同 start：手動整筆取代自動（title 也不殘留）');
eq(merged.filter(e => e.start === '2030-01-10').length, 1, '  取代而不是並存');
eq(merged[1].treasure, 8, '自動資料 kinds 含 treasure → treasure 為 8');
eq(merged[2].treasure, undefined, '  沒有 treasure 的場次不帶 treasure');
eq(merged[1].note, '雙倍季節蠟燭🌙（每日任務國度 8 束，平常 4）＋雙倍寶藏蠟燭🕯️（8 根，平常 4）＋雙倍愛心❤️（好友互送的愛心加倍；活動開始前送出的不算）', 'note：season＋treasure＋heart 用「＋」串接');
eq(merged[2].note, '染料加成🎨（綠、白色染料掉落增加）', 'note：染料顏色用中文');
eq(merged[5].note, '染料加成🎨（染料掉落增加）', 'note：沒有 dyes 時的通用寫法');
eq(api.bonusNote(['heart'], []), '雙倍愛心❤️（好友互送的愛心加倍；活動開始前送出的不算）', 'note：只有 heart');
// 同一天兩場都要回傳
eq(api.activeBonusEvents(at('2030-02-05')).map(e => e.title).join(','), 'Days of Giving,Radiance Event', 'activeBonusEvents：同一天兩場都回傳');
eq(api.activeBonusEvents(at('2030-02-01')).length + ',' + api.activeBonusEvents(at('2030-02-14')).length, '2,2', '  開始日與結束日（含）都算進行中');
eq(api.activeBonusEvents(at('2030-02-15')).length, 0, '  結束日隔天不算');
eq(api.activeDoubleEvent(at('2030-02-05')).title, 'Days of Giving', 'activeDoubleEvent：回傳有 treasure 的那一場');
eq(api.activeDoubleEvent(at('2030-02-05')).treasure, 8, '  treasure 為 8');
eq(api.activeDoubleEvent(at('2030-04-05')), null, '  只有染料加成 → null');
eq(api.activeDoubleEvent(at('2030-03-05')), null, '  手動場次沒有 treasure → null');
eq(api.activeDoubleEvent(at('2030-01-15')).note, '手動甲', '  手動場次有 treasure → 回傳');
// 橫幅
SZH['Days of Giving'] = '測試活動名';
const bn = api.doubleEventHTML(at('2030-02-05'));
eq(bn.split('class="dbl-row"').length - 1, 2, '橫幅：進行中的每一場各一塊（2 塊）');
eq(bn.indexOf('雙倍活動進行中') >= 0 && bn.indexOf('染料加成活動進行中') >= 0, true, '  有雙倍項目叫「雙倍活動進行中」，只有染料叫「染料加成活動進行中」');
eq(bn.indexOf('（測試活動名）') >= 0, true, '  title 在 SKYZH 有中文就顯示活動名');
eq(bn.indexOf('至 2030-02-14（太平洋）') >= 0, true, '  結尾顯示「至 YYYY-MM-DD（太平洋）」');
const bn2 = api.doubleEventHTML(at('2030-02-20'));
eq(bn2.indexOf('<details') >= 0 && bn2.indexOf('下一場 <b>2030-03-01</b>：手動乙') >= 0, true, '沒有進行中 → 摺疊說明，下一場取自合併後清單');
// 總覽活動卡
SDATA.events = [
  { name: 'Days of Giving', wiki: 'https://example.test/dog', instances: [{ date: '2030-02-01', end: '2030-02-14' }] },
  { name: 'Radiance Event', instances: [{ date: '2030-02-01', end: '2030-02-16' }] },
  { name: 'Old', instances: [{ date: '2029-01-01', end: '2029-01-05' }] },
];
const up = api.upcomingEvents(at('2030-02-05'));
eq(up.map(r => r.name).join(','), 'Days of Giving,Radiance Event,染料加成,雙倍活動,染料加成,染料加成', '總覽：同名同日期的併入該列、否則自成一列（中文名），已結束的不列');
eq(up[0].note, merged[1].note, '  併入的 note 附在資料集那一列');
eq(up[2].note, '染料加成🎨（綠、白色染料掉落增加）', '  結束日不同 → 不併入，自成一列');
eq(up.filter(r => r.start === '2030-02-01' && r.name === 'Days of Giving').length, 1, '  Days of Giving 沒有重複列');
SDATA.events = Array.from({ length: 12 }, (_, i) => ({ name: 'E' + i, instances: [{ date: '2030-06-' + String(i + 1).padStart(2, '0'), end: '2030-06-28' }] }));
eq(api.upcomingEvents(at('2030-02-05')).length, 8, '總覽列數上限為 8');
SDATA.events = [{ name: 'Days of Giving', instances: [{ date: '2030-02-01', end: '2030-02-14' }] }];
api.renderEvents(at('2030-02-05'));
eq(boxes['#ov-events .card-body'].innerHTML.indexOf('染料加成🎨（綠、白色染料掉落增加）') >= 0, true, 'renderEvents 會把 note 畫出來');
// 還原，避免影響後面的測試
SDATA.bonusEvents = saveBonus; SDATA.events = saveEvents;
api.DOUBLE_EVENTS.splice(0, api.DOUBLE_EVENTS.length, ...saveManual);
if (saveZh === undefined) delete SZH['Days of Giving']; else SZH['Days of Giving'] = saveZh;

/* ---------- 8. 名稱顯示：中文為主，英文放 title ---------- */
console.log('[8] 名稱顯示（中文為主）');
const strip = h => h.replace(/<[^>]*>/g, '');
SZH['Fake Spirit'] = '假先祖'; SZH['Fake Cape'] = '假斗篷';
eq(api.nm('Fake Spirit'), '<span class="zh" title="Fake Spirit">假先祖</span>', 'nm：有中文 → 只出中文，英文放 title');
eq(strip(api.nm('Fake Spirit')), '假先祖', '  去掉標籤後看不到英文');
eq(api.nm('No <Such> Name'), 'No &lt;Such&gt; Name', 'nm：查不到中文 → 輸出（已跳脫的）英文');
eq(api.nm(null), '', 'nm(null) → 空字串');
eq(api.itemZh('Fake Cape'), '假斗篷', 'itemZh：有中文用中文');
eq(api.itemZh('Unknown Item'), 'Unknown Item', 'itemZh：查不到退回英文');
eq(api.zhName('Fake Spirit'), '假先祖', 'zhName：有中文');
eq(api.zhName('Nope', '備用'), '備用', 'zhName：查不到用 fb');
const row = api.itemRowHTML({ name: 'Fake Cape', type: '斗篷', cost: { c: 1 } });
eq(strip(row).indexOf('Fake Cape'), -1, 'itemRowHTML：畫面文字沒有英文名');
eq(row.indexOf('title="Fake Cape"') >= 0, true, '  英文名在 title');
eq(strip(api.itemRowHTML({ name: 'Unknown Item', type: '斗篷', cost: {} })).indexOf('Unknown Item') >= 0, true, '  查不到中文才顯示英文');
// 先祖圖鑑搜尋：先祖英中文名、季節、物品英中文名都要能搜到
const fakeSp = { name: 'Fake Spirit', season: 'Fake Season', realm: '', type: 'Season', items: [{ name: 'Fake Cape' }] };
const dm = q => { api.dexState.q = q; api.dexState.filter = 'all'; return api.dexMatch(fakeSp); };
eq([dm('fake spirit'), dm('假先祖'), dm('fake cape'), dm('假斗篷'), dm('fake season')].join(','), 'true,true,true,true,true', 'dexMatch：英文名／中文名／物品中英文／季節都搜得到');
eq(dm('zzz-nothing'), false, '  不相干的字串不命中');
api.dexState.q = '';
// 祭壇說明翻成中文；查不到整句保留英文
eq(api.shrineDescZh('At the Butterfly Fields.').indexOf('在') === 0 && !/[A-Za-z]/.test(api.shrineDescZh('At the Butterfly Fields.')), true, 'shrineDescZh：已知句翻成中文');
eq(api.shrineDescZh('Some brand new sentence.'), 'Some brand new sentence.', '  不認得的句子保留英文');
// qZh 優先採用官方任務名（用假函式注入，不依賴真實資料）
const savedQ = global.window.questOfficialZh;
global.window.questOfficialZh = t => (t === 'Fake Quest Title' ? '假任務名' : '');
eq(api.qZh('Fake Quest Title'), '假任務名', 'qZh：questOfficialZh 有回傳就用它');
eq(api.qZh('Fake Quest Title - video guide'), '假任務名', '  原字串查不到時，用剝掉影片後綴的字串再試');
eq(api.qZh('Pick up a Crab'), '抱起一隻暗蟹', '  官方查不到（空字串）→ 走樣板翻譯');
global.window.questOfficialZh = () => { throw new Error('boom'); };
eq(api.qZh('Pick up a Crab'), '抱起一隻暗蟹', '  questOfficialZh 丟錯也不影響樣板翻譯');
delete global.window.questOfficialZh;
eq(api.qZh('Pick up a Crab'), '抱起一隻暗蟹', '  沒有 questOfficialZh（quests-zh.js 未載入）→ 照常翻譯');
if (savedQ !== undefined) global.window.questOfficialZh = savedQ;
delete SZH['Fake Spirit']; delete SZH['Fake Cape'];

// qZh 最後一道清理：官方查不到、樣板翻不乾淨時不准留英文碎片（2026-12 曾顯示「在Boneyard - Seek out …會合」）
const savedQ2 = global.window.questOfficialZh;
delete global.window.questOfficialZh;
SZH['Zqx Pioneer'] = '假拓荒者';
global.window.SKYDATA.spirits.push({ name: 'Zqx Pioneer', items: [] });
const tidy1 = api.qZh('Meet up with Zqx Pioneer in Zqx Yard - Seek out Zqx Lumberjack');
eq(/[A-Za-z]{3,}/.test(tidy1), false, 'qZh 清理：句中有查不到的名稱 → 不留連續英文（得到 ' + tidy1 + '）');
eq(tidy1, '會合', '  改用「任務種類」通用說法（偵測不到地點時只有種類）');
eq(api.qZh('Zqx Frobnicate the Wobbler'), '今日任務（名稱待對照）', '  種類也偵測不到 →「今日任務（名稱待對照）」');
eq(api.qZh('Bow to Zqx Pioneer'), '向假拓荒者鞠躬', '  已知先祖英文名換成中文後就沒有殘留 → 保留樣板結果');
eq(api.qZh('Catch the wandering lights near Zqx Ruins in Hidden Forest'), '抓光（雨林）', '  殘留英文時帶上偵測到的國度');
eq(api.questQueryZh('Zqx Frobnicate the Wobbler', '').indexOf('名稱待對照'), -1, '  通用說法不拿去當 YouTube 搜尋詞');
global.window.SKYDATA.spirits.pop(); delete SZH['Zqx Pioneer'];

// quests-zh.js 的官方任務比對（直接 require 產品檔，測固定案例；資料來自遊戲語言檔）
const qoz = require('./quests-zh.js');
const qx = t => qoz.explain(t);
eq(qx('Pick up a Crab').layer + '|' + qx('Pick up a Crab').zh, 'exact|抱起一隻暗蟹', 'questOfficialZh：精確');
eq(qx('Fly with many butterflies in the Butterfly Fields').layer, 'loose', '  放寬（多一個 the）');
eq(qx("Seek out Hide'n'Seek Pioneer in Boneyard").zh, '在埋骨之地找到躲貓貓拓荒者', '  帶變數句型：變數用官方名代入');
eq(qx('Meet up with Nobody Special in Boneyard').zh, '', '  句型變數查不到官方名 → 整句不採用');
eq(qx("Meet up with Hide'n'Seek Pioneer in Boneyard - Seek out Apologetic Lumberjack").zh, '與躲貓貓拓荒者在埋骨之地見面（尋找歉意伐木工）', '  「 - 」分段各自對到 → 組合');
eq(qx('🌸 Days of Bloom 2021 - Admire Sapling Quest - Hidden Forest').zh, '欣賞一下雨林小樹苗', '  關鍵詞：剝掉 emoji／活動前綴／Quest 後只剩一句符合');
eq(qx('Days of Rainbow 2021 - Daily Quest, Rainbow Location - Hidden Forest').zh, '找到雨林的彩虹蠟燭', '  關鍵詞：rainbow＋hidden forest 只有一句');
eq(qx('Admire Sapling Quest').zh, '', '  關鍵詞：五個國度都有樹苗（多句符合）→ 不採用');
eq(qx('Daily Quest - Hidden Forest').zh, '', '  關鍵詞：只剩地名 → 不採用');
eq(qx('Ride a Manta in Daylight Prairie').zh, '', '  官方沒有的任務句 → 回傳空字串');
delete global.window.questOfficialZh;
if (savedQ2 !== undefined) global.window.questOfficialZh = savedQ2;

console.log('');
console.log('結果：' + (fails ? '✗ ' + fails + ' 項失敗（通過 ' + passes + '）' : '✓ 全部通過（' + passes + ' 項）'));
process.exit(fails ? 1 : 0);
