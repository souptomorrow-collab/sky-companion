/* build-skydata.cjs
 * 把 Silverfeelin/SkyGame-Data 的 everything.json（MIT 授權）處理成精簡的 skydata.js，
 * 供前端以 <script> 載入（window.SKYDATA），file:// 與 GitHub Pages 皆可用。
 * 用法：node build-skydata.cjs   （需先放置 everything.json 於同目錄）
 */
const fs = require('fs');
const path = require('path');

const all = JSON.parse(fs.readFileSync(path.join(__dirname, 'everything.json'), 'utf8'));
const get = k => (all[k] && all[k].items) || [];
// 光之翼描述的繁中翻譯（由 sky-wl-translate workflow 產生，可選）
let WL_DESC_ZH = {};
try { WL_DESC_ZH = JSON.parse(fs.readFileSync(path.join(__dirname, 'wl-desc-zh.json'), 'utf8')); } catch (e) {}
// 光之翼位置照片對應（order → {url,c}），由 sky-wl-photos workflow 產生，可選
let WL_IMG = {};
try { WL_IMG = JSON.parse(fs.readFileSync(path.join(__dirname, 'wl-img.json'), 'utf8')); } catch (e) {}
// 碎石地點區域照片（英文地點名 → 本地路徑），可選
let SHARD_IMG = {};
try { SHARD_IMG = JSON.parse(fs.readFileSync(path.join(__dirname, 'shard-img.json'), 'utf8')); } catch (e) {}
// 碎石地點在世界地圖的座標（英文地點名 → [lat,lng]），可選
let SHARD_POS = {};
try { SHARD_POS = JSON.parse(fs.readFileSync(path.join(__dirname, 'shard-pos.json'), 'utf8')); } catch (e) {}
// 國度實景圖（國度名 → 本地路徑），可選
let REALM_IMG = {};
try { REALM_IMG = JSON.parse(fs.readFileSync(path.join(__dirname, 'realm-img.json'), 'utf8')); } catch (e) {}
// 區域實景照片（area guid → 本地路徑 img/area/*.webp，來源 sky-planner），可選
let AREA_IMG = {};
try { AREA_IMG = JSON.parse(fs.readFileSync(path.join(__dirname, 'area-img.json'), 'utf8')); } catch (e) {}
// 地圖祭壇（神像）照片（shrine guid → 本地路徑 img/shrine/*.webp），可選
let SHRINE_IMG = {};
try { SHRINE_IMG = JSON.parse(fs.readFileSync(path.join(__dirname, 'shrine-img.json'), 'utf8')); } catch (e) {}
// 每日大蠟路線圖（國度名 → 本地路徑 img/candle/*.webp，來源 sky-planner/solsuga），可選
let CANDLE_IMG = {};
try { CANDLE_IMG = JSON.parse(fs.readFileSync(path.join(__dirname, 'candle-img.json'), 'utf8')); } catch (e) {}
// 先祖位置教學圖（spirit guid → wiki 圖網址；由 fetch-spirit-locimg.cjs 產生），可選
let SPIRIT_LOCIMG = {};
try { SPIRIT_LOCIMG = JSON.parse(fs.readFileSync(path.join(__dirname, 'spirit-locimg.json'), 'utf8')); } catch (e) {}

const itemsMap = new Map(get('items').map(x => [x.guid, x]));
const nodesMap = new Map(get('nodes').map(x => [x.guid, x]));
const treesMap = new Map(get('spiritTrees').map(x => [x.guid, x]));
const areasMap = new Map(get('areas').map(x => [x.guid, x]));
const eventInst = new Map(get('eventInstances').map(x => [x.guid, x]));
const spiritName = new Map(get('spirits').map(x => [x.guid, x.name]));
const spiritImgG = new Map(get('spirits').map(x => [x.guid, x.imageUrl || '']));

// 先祖 → 季節 shortName
const spiritSeason = new Map();
get('seasons').forEach(s => (s.spirits || []).forEach(g => spiritSeason.set(g, s.shortName || s.name)));

// 常駐先祖 → 國度（由 constellations 的圖檔名判斷）
const REALM_FOLDER_ZH = { isle: '晨島', prairie: '雲野', forest: '雨林', valley: '霞谷', wasteland: '暮土', vault: '禁閣', eden: '暴風眼', aviary: '雲巢' };
const folderOf = url => { const m = /\/(\w+)\.webp/.exec(url || ''); return m ? m[1].toLowerCase() : null; };
const spiritRealm = new Map();
get('constellations').forEach(c => {
  const rk = folderOf(c.imageUrl);
  (c.icons || []).forEach(ic => { if (ic.spirit) spiritRealm.set(ic.spirit, REALM_FOLDER_ZH[rk] || rk); });
});

// 先祖 → 所在區域(area) → 國度，含世界地圖座標 [lat,lng]
// areas[].spirits 列出該區域的先祖；realms[].areas 列出該國度的區域。
const spiritArea = new Map();
get('areas').forEach(a => (a.spirits || []).forEach(g => { if (!spiritArea.has(g)) spiritArea.set(g, a); }));
const areaRealmName = new Map();
get('realms').forEach(r => (r.areas || []).forEach(ag => areaRealmName.set(ag, r.name)));
function spiritLoc(guid) {
  const a = spiritArea.get(guid);
  if (!a) return null;
  return { realm: areaRealmName.get(a.guid) || null, area: a.name, pos: (a.mapData && a.mapData.position) || null, img: AREA_IMG[a.guid] || '' };
}

// 先祖 → 復刻(旅行)日期
const spiritTraveled = new Map();
get('travelingSpirits').forEach(t => {
  if (!t.spirit) return;
  if (!spiritTraveled.has(t.spirit)) spiritTraveled.set(t.spirit, []);
  spiritTraveled.get(t.spirit).push(t.date);
});

// 物品類型中文：有遊戲官方說法的用官方詞（括號內為語言檔 key），查不到的維持原本自譯
const TYPE_ZH = {
  Outfit: '服飾' /* item_outfit */, Shoes: '鞋子' /* buff_effect_outfit_feet */, Mask: '面具' /* buff_effect_outfit_mask */,
  FaceAccessory: '臉部配件' /* buff_effect_outfit_face */, Necklace: '項鍊' /* buff_effect_outfit_neck */,
  Hair: '髮型' /* buff_effect_outfit_hair */, HairAccessory: '髮飾' /* buff_effect_outfit_hat */,
  Cape: '斗篷' /* buff_effect_outfit_wing */, Held: '手持物', Prop: '道具' /* buff_effect_outfit_prop */,
  Emote: '表情' /* relationship_unlock_required */, Stance: '站姿', Call: '呼喊' /* buff_effect_shout */,
  Spell: '魔法' /* item_consumable */, Music: '樂譜' /* item_music */, Quest: '任務' /* trust_error_prereq_quest */,
  WingBuff: '翼之光' /* system_loading_buff */, Special: '特殊', Instrument: '樂器' /* lootbox_name_instrument */,
  Necktie: '頸飾', HighFive: '互動',
  OutfitShoes: '服飾' /* item_outfit */, HeadAccessory: '頭飾' /* buff_effect_outfit_horn */,
  Furniture: '家具' /* stage_tab_title_furniture */, // OutfitShoes＝連鞋一體的服裝，物品名本身就叫 Outfit
};
const COST_KEYS = ['c', 'h', 'ac', 'sc', 'sh', 'ec'];

function costOf(node) {
  const o = {};
  for (const k of COST_KEYS) if (node[k]) o[k] = node[k];
  return o;
}
// 物品圖網址去掉共同 wikia 前綴只存路徑（前端再補回），縮小 skydata 體積
const WIKIA_PREFIX = 'https://static.wikia.nocookie.net/sky-children-of-the-light/images/';
function stripWikia(u) { return u && u.startsWith(WIKIA_PREFIX) ? u.slice(WIKIA_PREFIX.length) : (u || ''); }

const tiersMap = new Map(get('spiritTreeTiers').map(x => [x.guid, x]));
let lastCollide = false; // 最近一次 walkTree 的 node 格式是否有兩節點落在同一 [row,col]

// 由節點與物品組出輸出項目；略過無名或 Placeholder
function makeItem(node) {
  const it = itemsMap.get(node.item);
  if (!(it && it.name && it.name !== 'Placeholder')) return null;
  const o = { name: it.name, type: TYPE_ZH[it.type] || it.type || '', cost: costOf(node) };
  const ic = stripWikia(it.icon), pv = stripWikia(it.previewUrl);
  if (ic) o.icon = ic;     // 物品小圖
  if (pv) o.prev = pv;     // 外觀預覽（部分物品）
  return { o, it };
}
// 版面欄位：id/p（依 withLayout）、sp/ult 旗標
function addLayout(o, it, guid, p) {
  o.id = guid;
  o.p = p;
  if (it.group === 'SeasonPass') o.sp = 1;
  if (it.group === 'Ultimate') o.ult = 1;
}

// 走訪先祖樹，收集物品與花費（保序）。支援兩種格式：
//  - node 格式：tree.node 為根；DFS（自己 → nw → n → ne）、去重
//  - tier 格式：tree.tier 為第一層；依 next 串接，每層 rows 依序、每列左中右
// withLayout 為 true 時加上版面欄位（id/p/t/par/sp/ult）
function walkTree(tree, withLayout) {
  const out = [];
  lastCollide = false;
  if (!tree) return out;
  if (tree.node) {
    const seen = new Set();
    const posSeen = new Set();
    (function visit(g, row, col, parIdx) {
      if (!g || seen.has(g)) return;
      seen.add(g);
      const node = nodesMap.get(g);
      if (!node) return;
      const key = row + ',' + col;
      if (posSeen.has(key)) lastCollide = true;
      posSeen.add(key);
      let myIdx = parIdx;
      const r = makeItem(node);
      if (r) {
        const o = r.o;
        if (withLayout) {
          addLayout(o, r.it, g, [row, col]);
          if (parIdx != null) o.par = parIdx;
        }
        out.push(o);
        myIdx = out.length - 1;
      }
      visit(node.nw, row, 0, myIdx); visit(node.n, row + 1, col, myIdx); visit(node.ne, row, 2, myIdx);
    })(tree.node, 0, 1, null);
  } else if (tree.tier) {
    const seenT = new Set();
    let tg = tree.tier, t = 0, rowBase = 0;
    while (tg && !seenT.has(tg)) {
      seenT.add(tg);
      const tier = tiersMap.get(tg);
      if (!tier) break;
      t++;
      (tier.rows || []).forEach((row, k) => {
        (row || []).forEach((ng, c) => {
          if (!ng) return;
          const node = nodesMap.get(ng);
          if (!node) return;
          const r = makeItem(node);
          if (!r) return;
          if (withLayout) { addLayout(r.o, r.it, ng, [rowBase + k, c]); r.o.t = t; }
          out.push(r.o);
        });
      });
      rowBase += (tier.rows || []).length;
      tg = tier.next;
    }
  }
  return out;
}

// ---------- 先祖圖鑑 ----------
const collideNames = []; // node 格式中版面座標碰撞的先祖（只統計用）
const spirits = get('spirits')
  .filter(s => s.name && s.name !== 'Placeholder')
  .map(s => {
    const tree = s.tree ? treesMap.get(s.tree) : null;
    const items = walkTree(tree, true);
    if (lastCollide) collideNames.push(s.name);
    const totals = {};
    items.forEach(t => { for (const k in t.cost) totals[k] = (totals[k] || 0) + t.cost[k]; });
    return {
      name: s.name,
      type: s.type,
      season: spiritSeason.get(s.guid) || null,
      realm: spiritRealm.get(s.guid) || null,
      img: s.imageUrl || null,
      items,
      totals,
      traveled: spiritTraveled.get(s.guid) || [],
      wiki: s._wiki ? s._wiki.href : null,
      loc: spiritLoc(s.guid), // {realm,area,pos:[lat,lng]} 或 null（活動先祖等無固定點）
      locImg: SPIRIT_LOCIMG[s.guid] || '', // 位置教學圖（含箭頭/標記，Wiki 來源），可能無
    };
  });

// ---------- 復刻先祖「實際復刻價」覆寫（資料庫存季節原價；ts-cost.json 由 Wiki 校正）----------
let TS_COST = {};
try { TS_COST = JSON.parse(fs.readFileSync(path.join(__dirname, 'ts-cost.json'), 'utf8')); } catch (e) {}
const spiritsByNm = new Map(spirits.map(s => [s.name, s]));
const tsCosts = {};
Object.keys(TS_COST).forEach(name => {
  if (name.startsWith('_')) return;
  const o = TS_COST[name], base = spiritsByNm.get(name);
  const items = (o.items || []).map(it => {
    const m = base && base.items.find(x => x.name === it.name); // 依物品名帶入既有圖示
    const out = { name: it.name, type: TYPE_ZH[it.type] || it.type || '', cost: it.cost || {} };
    if (m && m.icon) out.icon = m.icon;
    if (m && m.prev) out.prev = m.prev;
    return out;
  });
  tsCosts[name] = { items, totals: o.totals || {} };
  if (o.est) tsCosts[name].est = true; // Wiki 估算，前端標示「待校正」
});

// ---------- 季節 ----------
const seasons = get('seasons').map(s => ({
  name: s.name, short: s.shortName, year: s.year, start: s.date, end: s.endDate, icon: s.iconUrl || '',
  spirits: (s.spirits || []).map(g => spiritName.get(g)).filter(Boolean),
  wiki: s._wiki ? s._wiki.href : null,
})).sort((a, b) => (a.start || '').localeCompare(b.start || ''));

// ---------- 國度（含光之翼數）----------
const wlByFolder = {};
get('wingedLights').forEach(w => {
  const v = w.mapData && w.mapData.videoUrl;
  const f = v ? v.split('/')[0].toLowerCase() : null;
  if (f) wlByFolder[f] = (wlByFolder[f] || 0) + 1;
});
const realms = get('realms').map(r => {
  const f = folderOf(r.imageUrl) || (r.shortName || '').toLowerCase();
  return {
    name: r.name, short: r.shortName,
    img: REALM_IMG[r.name] || '',
    areas: (r.areas || []).map(g => areasMap.get(g) && areasMap.get(g).name).filter(Boolean),
    areaLocs: (r.areas || []).map(g => { const a = areasMap.get(g); return a && a.mapData && a.mapData.position ? { name: a.name, pos: a.mapData.position, img: AREA_IMG[g] || '' } : null; }).filter(Boolean),
    wingedLight: wlByFolder[f] || 0,
    wiki: r._wiki ? r._wiki.href : null,
  };
});

// ---------- 地圖祭壇（神像）：點亮即開啟該區域地圖 ----------
const shrineArea = new Map();
get('areas').forEach(a => (a.mapShrines || []).forEach(sg => { if (!shrineArea.has(sg)) shrineArea.set(sg, a); }));
const mapShrines = get('mapShrines')
  .filter(s => s.mapData && s.mapData.position)
  .map(s => {
    const a = shrineArea.get(s.guid);
    return {
      pos: s.mapData.position,
      area: a ? a.name : null,
      realm: a ? (areaRealmName.get(a.guid) || null) : null,
      img: SHRINE_IMG[s.guid] || '',
      desc: s.description || '',
    };
  });

// ---------- 每日大蠟路線圖（各國度大蠟燭位置圖）----------
const candleMaps = get('candles')
  .map(c => ({ name: c.name, img: CANDLE_IMG[c.name] || '', attribution: c.imageAttribution || '' }))
  .filter(c => c.img);

// ---------- 光之翼 + 國度輪廓（地圖用）----------
const FOLDER_ZH = { aviary: '雲巢', prairie: '雲野', forest: '雨林', valley: '霞谷', wasteland: '暮土', vault: '禁閣', isle: '晨島', dawn: '晨島', eden: '暴風眼', void: '上古記憶', home: '遇境' }; // void＝墜落碎片裡的記憶（鯨魚、長老），地點標題 title_stormy_void_memeory_01
const wingedLights = get('wingedLights').map(w => {
  const v = w.mapData && w.mapData.videoUrl;
  const folder = v ? v.split('/')[0].toLowerCase() : null;
  return {
    realm: folder ? (FOLDER_ZH[folder] || folder) : '其他',
    order: w.order, desc: w.description || '',
    descZh: WL_DESC_ZH[w.description] || '',
    wiki: w._wiki ? w._wiki.href : null, // 連到 wiki 該地點（有實際位置照片）
    img: WL_IMG[w.order] ? ('img/wl/' + w.order + '.webp') : '', // 自 host 的位置照片（避免 wikia 防盜連、可離線）
    imgC: (WL_IMG[w.order] && WL_IMG[w.order].c) || '', // 配對信心 high/medium/low
    pos: (w.mapData && w.mapData.position) || null,
  };
}).sort((a, b) => (a.order || 0) - (b.order || 0));
const realmShapes = get('realms').filter(r => r.mapData && r.mapData.boundary).map(r => ({
  name: r.name, short: r.shortName, color: r.mapData.boundaryColor || '#7aa8ff',
  boundary: r.mapData.boundary, pos: r.mapData.position || null,
}));

// ---------- 活動 ----------
const events = get('events').map(e => ({
  name: e.name, short: e.shortName, recurring: !!e.recurring, img: e.imageUrl || '',
  instances: (e.instances || []).map(g => { const i = eventInst.get(g); return i ? { date: i.date, end: i.endDate } : null; }).filter(Boolean),
  wiki: e._wiki ? e._wiki.href : null,
}));

// ---------- 復刻先祖歷史 ----------
// 每場 travelingSpirit 都帶該「次復刻」專屬兌換樹(t.tree)，walk 它取得實際復刻價(普通蠟燭/愛心/昇華燭)。
const travelingSpirits = get('travelingSpirits')
  .map(t => {
    const tree = t.tree ? treesMap.get(t.tree) : null;
    const items = walkTree(tree);
    const totals = {};
    items.forEach(x => { for (const k in x.cost) totals[k] = (totals[k] || 0) + x.cost[k]; });
    return { date: t.date, spirit: spiritName.get(t.spirit) || null, img: spiritImgG.get(t.spirit) || '', items, totals };
  })
  .filter(t => t.spirit)
  .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
// 補充近期復刻先祖 ts-extra.json {date:先祖名}。資料集通常到達『當天』才收錄，
// refresh-data 排程會先跑 fetch-ts-wiki.cjs，依社群 Wiki 公告自動寫入（也可手動補）。
let TS_EXTRA = {};
try { TS_EXTRA = JSON.parse(fs.readFileSync(path.join(__dirname, 'ts-extra.json'), 'utf8')); } catch (e) {}
const spiritByName = new Map(get('spirits').map(s => [s.name, s]));
Object.keys(TS_EXTRA).forEach(date => {
  if (travelingSpirits.some(t => t.date === date)) return; // 資料集已有就不覆蓋
  const name = TS_EXTRA[date];
  const s = spiritByName.get(name);
  if (s) travelingSpirits.push({ date, spirit: name, img: s.imageUrl || '', items: [], totals: {} }); // 手動補的場次無專屬樹 → 前端退回 ts-cost/季節原價
});
travelingSpirits.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

// ---------- 集體復刻（Returning Spirits / Special Visits，一次回來一組先祖）----------
// specialVisits[].spirits 存的是 specialVisitSpirits 的 guid（中介表）；每筆有 spirit(真正先祖) 與
// tree(該「次復刻」專屬兌換樹，含實際復刻價：普通蠟燭/愛心/升華，與季節原價不同)。
const svRec = new Map(get('specialVisitSpirits').map(x => [x.guid, x]));
const specialVisits = get('specialVisits')
  .filter(sv => sv.date && sv.endDate && sv.endDate > sv.date && (sv.spirits || []).length >= 2) // 排除 "TS Error" 等異常單筆
  .map(sv => {
    const m = /#(\d+)/.exec(sv.name || '');
    return {
      n: m ? Number(m[1]) : null,
      start: sv.date,
      end: sv.endDate,
      spirits: (sv.spirits || [])
        .map(g => {
          const rec = svRec.get(g);
          if (!rec || !rec.spirit) return null;
          const tree = rec.tree ? treesMap.get(rec.tree) : null;
          const items = walkTree(tree);
          const totals = {};
          items.forEach(t => { for (const k in t.cost) totals[k] = (totals[k] || 0) + t.cost[k]; });
          return { name: spiritName.get(rec.spirit) || null, img: spiritImgG.get(rec.spirit) || '', items, totals };
        })
        .filter(x => x && x.name),
      wiki: sv._wiki ? sv._wiki.href : null,
    };
  })
  .filter(sv => sv.spirits.length)
  .sort((a, b) => (a.start || '').localeCompare(b.start || ''));
// 補充近期集體復刻（資料集快照較舊時，由 sv-extra.json 手動補上；est=社群整理待官方收錄）
let SV_EXTRA = {};
try { SV_EXTRA = JSON.parse(fs.readFileSync(path.join(__dirname, 'sv-extra.json'), 'utf8')); } catch (e) {}
Object.keys(SV_EXTRA).forEach(start => {
  if (start.startsWith('_')) return;
  if (specialVisits.some(sv => sv.start === start)) return; // 資料集已有同起始日就不覆蓋
  const o = SV_EXTRA[start];
  const sp = (o.spirits || []).map(name => { const s = spiritByName.get(name); return { name, img: (s && s.imageUrl) || '', items: [], totals: {} }; }); // 無專屬復刻樹，items 留空 → 前端退回季節原價
  if (sp.length) specialVisits.push({ n: o.n || null, start, end: o.end || start, spirits: sp, wiki: o.wiki || null, est: true });
});
specialVisits.sort((a, b) => (a.start || '').localeCompare(b.start || ''));

// ---------- 人工整理：貨幣 / 碎石獎勵 / 每日攻略（資料集無，採社群/官方整理）----------
const currencies = [
  { name: '蠟燭', en: 'Candle', earn: '收集各國度的燭光（光之碎片）於先祖星座旁火堆鍛造；完成每日任務、跑酷競速、和聲大廳音樂挑戰、黑石碎石等亦可得。每日 00:00 PT 重置。', cap: '約 20 根/天（「每日之光」系統，右上角 3 個箭頭越早收越便宜）', use: '通用貨幣：加好友、向先祖兌換動作/外觀/魔法、購買祝福；可 3 蠟燭換 1 愛心。' },
  { name: '愛心', en: 'Heart', earn: '好友透過星座互贈（每位好友每天 1 顆，先累積愛心碎片）；或以 3 蠟燭向先祖購買。', cap: '每位好友每天 1 顆（向先祖購買無上限，受蠟燭量限制）', use: '向先祖兌換較高階外觀與裝飾。' },
  { name: '昇華燭', en: 'Ascended Candle', earn: '最稀有常駐貨幣。於暴風眼把翼之光獻給沉淪雕像（每尊約 0.25 根，共約 63 尊）；完成紅石碎石亦可得。雕像每週日 00:00 PT 重置。', cap: '週上限約 15.75～16 根（每週日重置）', use: '兌換進階好友動作/外觀、各國度星座「終極禮物」、部分魔法。' },
  { name: '季節蠟燭', en: 'Season Candle', earn: '限季節期間。完成每日季節任務(4 根)＋當日領域 4 叢季節蠟燭(額外 1 根)；季卡每日再 +1。', cap: '免費 5 根/天、季卡 6 根/天', use: '向當季季節先祖兌換季節限定外觀/動作。季末未用通常轉為普通愛心。' },
  { name: '季節愛心', en: 'Season Heart', earn: '需當季季卡。每位當季先祖可用 3 季節蠟燭兌換 1 顆。', cap: '受當季先祖數與季節蠟燭量限制', use: '季節先祖的季卡限定升級。' },
  { name: '活動代幣', en: 'Event Currency', earn: '活動期間透過活動任務/活動區域取得。', cap: '依各活動設計', use: '向活動商店兌換活動限定外觀。' },
  { name: '翼之光', en: 'Winged Light', earn: '散布於各國度（約 125 處）。每收集一定數量提升斗篷飛行能量上限。', cap: '依國度分布', use: '提升飛行能量；在暴風眼可獻給雕像換昇華燭。' },
];

const shards = {
  intro: '碎石風暴每天在預定國度與時間落下，分黑石與紅石。',
  black: { name: '黑石', reward: '一塊蠟燭蛋糕（大量燭光），可鍛造出數根普通蠟燭。', danger: '較安全，碎石不會主動傷害你。' },
  red: { name: '紅石', reward: '昇華燭所需的燭光（較珍貴）。', danger: '較危險：場地天空轉紅、有墜落碎石會把你擊飛並造成「驚嚇」，被擊中會掉落正在收集的光。' },
  tips: ['用「碎石」分頁查今天紅/黑石的國度、地圖與三場時間。', '紅石建議結伴或快速進出，注意閃避墜石。', '時間以遊戲時間（太平洋）為準，本工具已換算成你的當地時間。'],
};

const daily = {
  candles: '每日普通蠟燭：用「每日之光」系統，右上角 3 個箭頭越多鍛造越便宜，務必趁 3 個箭頭時先清地熱噴泉、奶奶等大型光源。合理一輪約 13 根、全力約 20 根/天。經典路線：雲野 → 雨林聖域群島地熱噴泉 → 每日任務區 → 雨林 → 奶奶 → 當日加成蠟燭國度 → 霞谷飛行賽。',
  quests: '每日任務：每天 4 個（社交/季節/生態/先祖），在遇境的返回神像或雲巢拱門咖啡館櫃台領取。完成每個給 1 根蠟燭（季節期間改給季節蠟燭），4 個共 4 根。',
  seasonCandles: '季節蠟燭最大化：每天上線把 4 個季節任務 +「當日領域」4 叢季節蠟燭清完（額外 1 根），季卡再 +1。錯過當天份額無法補回，季末季節蠟燭作廢。',
  eden: '暴風眼每週日 00:00 PT 重置（按每座雕像計）。一週內可多次進入補滿尚未獻光的雕像，最大化昇華燭。',
};

// 每日任務（今天的具體任務無法預測；以下為類型、領取地點與獎勵的通用整理）
const dailyQuests = {
  types: [
    { name: '社交', desc: '和朋友一起做有趣的事' },
    { name: '季節', desc: '呼應當前季節主題的任務' },
    { name: '生態', desc: '與世界與生物互動' },
    { name: '先祖', desc: '尋找或重訪某位先祖、體驗其回憶' },
  ],
  reward: '每個任務 1 根蠟燭（季節期間改給季節蠟燭），4 個共 4 根。',
  claim: [
    { place: '遇境 · 返回神像', desc: '在遇境的返回神像領取', img: 'img/quest-home.webp' },
    { place: '雲巢 · 拱門咖啡館櫃台', desc: '到雲巢的拱門咖啡館櫃台找等待的先祖領取', img: 'img/quest-cafe.webp' },
  ],
  note: '今天的 4 個具體任務無法預測（官方每天決定，只有重置後才知道）；任務地點每天輪換，上線後用各國度的「地圖神像」就會以黃色圖示標出當天任務位置。',
};

// 雙倍蠟燭／雙倍愛心／染料加成等小活動 dbl-events.json {events:[…]}，由 refresh-data 排程的
// fetch-dbl-wiki.cjs 讀社群 Wiki 自動產生（檔案可有可無，讀不到就當沒有）。
let bonusEvents = [];
try { bonusEvents = JSON.parse(fs.readFileSync(path.join(__dirname, 'dbl-events.json'), 'utf8')).events || []; } catch (e) {}

// ---------- 輸出 ----------
const SKYDATA = {
  meta: {
    source: 'Silverfeelin/SkyGame-Data (MIT License)',
    url: 'https://github.com/Silverfeelin/SkyGame-Data',
    note: '先祖/季節/物品/花費/國度/活動為資料集擷取；貨幣/碎石/每日攻略為社群整理。數值可能隨遊戲更新而變動。',
    counts: { spirits: spirits.length, seasons: seasons.length, realms: realms.length, events: events.length, travelingSpirits: travelingSpirits.length, specialVisits: specialVisits.length, wingedLights: wingedLights.length },
  },
  seasons, spirits, realms, events, travelingSpirits, specialVisits, currencies, shards, daily, dailyQuests,
  wingedLights, realmShapes, mapShrines, candleMaps, tsCosts, shardImages: SHARD_IMG, shardPos: SHARD_POS,
  bonusEvents,
};

const outPath = path.join(__dirname, 'skydata.js');
fs.writeFileSync(outPath, 'window.SKYDATA = ' + JSON.stringify(SKYDATA) + ';\n', 'utf8');
const kb = (fs.statSync(outPath).size / 1024).toFixed(0);
console.log(`skydata.js 產生完成（${kb} KB）`);
console.log('counts:', JSON.stringify(SKYDATA.meta.counts));
// 抽樣檢查
const sample = spirits.find(s => s.season === 'Gratitude' && s.items.length);
console.log('範例先祖:', sample ? JSON.stringify({ name: sample.name, season: sample.season, items: sample.items.slice(0, 3), totals: sample.totals }) : '(none)');
console.log('node 格式座標碰撞的樹:', collideNames.length, '棵；前 5:', collideNames.slice(0, 5).join(', ') || '(none)');
