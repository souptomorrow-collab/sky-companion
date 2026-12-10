/* gen-zh.cjs — 由遊戲內建語言檔產生中文譯名對照（本機工具，CI 不會跑）
 *
 * 用法：node gen-zh.cjs [遊戲 Strings 目錄] [--allow-drop]
 *   Strings 目錄 = …/Sky Children of the Light/data/Strings（底下有 Base.lproj、zh-Hant.lproj）
 *   沒給參數時自動從 Steam 登錄檔與 libraryfolders.vdf 找安裝位置。
 *
 * 產出：
 *   zh-game.json  遊戲官方對照（只給人看與 git diff 用，瀏覽器不載入）
 *   zh.js         網站實際載入的對照；優先順序：遊戲官方 ＞ 本站自譯（zh-manual.json，含 items 區）＞ 自動組合
 *   quests-zh.js  每日任務英文標題 → 官方繁中（比對器 makeQuestMatcher 原樣嵌入，瀏覽器與 Node 共用）
 *
 * 原則：
 *   - 只收「網站實際會顯示的名稱」，清單由網站資料自動算出（skydata.js、workshop.js、shards.js、
 *     permcandles.js、app.js 的地名詞庫、現有 zh-manual.json 的 key）。資料更新後重跑就會補上新名稱。
 *   - 不把語言檔原文或大段遊戲文字放進專案；每日任務只收 *_desc 任務標題。
 *   - 每個名稱依類別只查指定前綴的 key（先祖只查 name_*、活動只查 eventboard_name_*…），
 *     避免 Light、Call、Dragon 這類短字撞到不相干的字串。
 *   - 不自創譯名。組合只用官方詞（先祖／季節／活動名＋類型等，標記 composed 與 rule）；唯一例外是
 *     <地名> Warp 的「傳送」（本站用詞，rule 標 place+warp(自譯)）。遊戲沒有名稱的物品放 zh-manual.json 的 items 區自譯。
 *   - zh-manual.json 的 "_keep" 陣列列出的英文 key 不被遊戲覆蓋（比對錯誤時的逃生門）。
 *   - 全部在記憶體算完才寫檔；找不到語言檔、或新 zh.js 少了舊 key（未加 --allow-drop）就不寫任何檔。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const P = __dirname;
const GAME_DIR = 'Sky Children of the Light';

/* ---------- 1. 找語言檔 ---------- */
const stringsOk = d => !!d && fs.existsSync(path.join(d, 'Base.lproj', 'Localizable.strings'))
  && fs.existsSync(path.join(d, 'zh-Hant.lproj', 'Localizable.strings'));

function steamRoots() {
  const roots = [];
  if (process.platform === 'win32') {
    for (const k of ['HKCU\\Software\\Valve\\Steam', 'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'HKLM\\SOFTWARE\\Valve\\Steam']) {
      for (const v of ['SteamPath', 'InstallPath']) {
        try {
          const out = execSync('reg query "' + k + '" /v ' + v, { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
          const m = out.match(/REG_SZ\s+(.+)/);
          if (m) roots.push(m[1].trim());
        } catch (e) { /* 沒有這個登錄值 */ }
      }
    }
    roots.push('C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam');
  } else {
    const h = process.env.HOME || '';
    roots.push(h + '/.steam/steam', h + '/.local/share/Steam', h + '/Library/Application Support/Steam');
  }
  return [...new Set(roots.map(r => path.normalize(r)))];
}

function findStringsDir() {
  const libs = new Set();
  for (const r of steamRoots()) {
    libs.add(r);
    const vdf = path.join(r, 'steamapps', 'libraryfolders.vdf');
    if (!fs.existsSync(vdf)) continue;
    for (const m of fs.readFileSync(vdf, 'utf8').matchAll(/"path"\s+"([^"]+)"/g)) libs.add(path.normalize(m[1].replace(/\\\\/g, '\\')));
  }
  if (process.platform === 'win32') for (const c of 'CDEFGHIJ') libs.add(c + ':\\SteamLibrary');
  const tried = [];
  for (const l of libs) {
    const d = path.join(l, 'steamapps', 'common', GAME_DIR, 'data', 'Strings');
    tried.push(d);
    if (stringsOk(d)) return { dir: d, tried };
  }
  return { dir: null, tried };
}

/* ---------- 2. 解析語言檔 ---------- */
function readText(f) {
  const b = fs.readFileSync(f);
  if (b[0] === 0xFF && b[1] === 0xFE) return b.toString('utf16le').replace(/^\uFEFF/, '');
  return b.toString('utf8').replace(/^\uFEFF/, '');
}
const unesc = s => s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, c) =>
  (c.length === 5 && c[0] === 'u') ? String.fromCharCode(parseInt(c.slice(1), 16)) : c === 'n' ? '\n' : c === 't' ? '\t' : c);
function parseStrings(f) {
  const m = new Map();
  const re = /^\s*"((?:[^"\\]|\\.)*)"\s*=\s*"((?:[^"\\]|\\.)*)"\s*;/;
  for (const line of readText(f).split(/\r?\n/)) { const r = line.match(re); if (r) m.set(unesc(r[1]), unesc(r[2])); }
  return m;
}
// 剝掉 <b>、<1>…</1>、<spendant …/> 這類標記，壓空白
const clean = s => String(s || '').replace(/<[^<>]*>/g, '').replace(/\s+/g, ' ').trim();
// 正規化：統一引號、去掉撇號前的空白（Prospector 's）、去結尾標點、轉小寫
const norm = s => clean(s).normalize('NFKC')
  .replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"')
  .replace(/\s+'s\b/g, "'s").replace(/[.!?。！？…]+$/, '')
  .replace(/\s+/g, ' ').trim().toLowerCase();

/* ---------- 3. 各類別的來源前綴（依序為優先順序） ---------- */
// name_* 裡有季節、季票吊飾樣板、好友欄位等非名稱的 key，先排除
const NAME_OK = k => /^name_/.test(k) && !/^name_(season_|spirit_season_|sky_award|friend_|tgc$|mainstreet_hidden$)/.test(k);
const SOURCES = {
  spirit: [NAME_OK],
  season: [k => /^name_season_\d+$/.test(k)],
  event: [k => /^eventboard_name_/.test(k), k => /^eventname_/.test(k)],
  place: [NAME_OK, k => /^title_/.test(k)],
  item: [
    k => /^commerce_item_name_/.test(k),
    k => /^accept_.*#2$/.test(k), // 友誼動作解鎖視窗「Unlock <2>Hug</2>?」擷取 <2> 內的名稱（見 withTagged）
    k => /^consumable_name_/.test(k),
    k => /^lootbox_name_/.test(k) || /^item_[a-z_]+$/.test(k) || /^currency_type_name_/.test(k),
    k => /^sheet_\d+$/.test(k) || /^star_pin_/.test(k) || /^placeable_.*_title$/.test(k),
    k => /^colosseum_vote_/.test(k), // 最弱：投票選項（樂器名只出現在這裡），命中時標 weak
  ],
};
SOURCES.furniture = SOURCES.item;
const WEAK_RANK = { item: 5, furniture: 5 };

// 友誼動作的名稱只出現在解鎖視窗句型裡：英文與中文都有 <2>名稱</2>，各取一段做成虛擬 key「accept_xxx#2」
function withTagged(B, Z) {
  const B2 = new Map(B), Z2 = new Map(Z);
  for (const [k, en] of B) {
    if (!/^accept_/.test(k)) continue;
    const a = en.match(/<2>([^<]+)<\/2>/), b = (Z.get(k) || '').match(/<2>([^<]+)<\/2>/);
    if (a && b && b[1].trim()) { B2.set(k + '#2', a[1]); Z2.set(k + '#2', b[1]); }
  }
  return { B2, Z2 };
}

// 衣櫃類型的官方名（組合物品名用）。英文尾詞必須與 key 的英文完全相同才算數。
const TYPE_WORDS = [
  ['Face Accessory', 'buff_effect_outfit_face'], ['Hair Accessory', 'buff_effect_outfit_hat'],
  ['Head Accessory', 'buff_effect_outfit_horn'], ['Necklace', 'buff_effect_outfit_neck'],
  ['Cape', 'buff_effect_outfit_wing'], ['Hair', 'buff_effect_outfit_hair'], ['Mask', 'buff_effect_outfit_mask'],
  ['Shoes', 'buff_effect_outfit_feet'], ['Prop', 'buff_effect_outfit_prop'],
  // 身體那格官方叫 Pants（褲子）；資料集的「Outfit」直接對英文字 Outfit 的官方譯名「服飾」
  ['Outfit', 'item_outfit'],
];

// 資料集與遊戲寫法不同、但確定是同一個對象的明列別名（不做通用詞幹化）。左邊資料集，右邊遊戲英文。
const ALIAS = {
  spirit: {
    'Prairie Elder': 'Elder of the Prairie', 'Forest Elder': 'Elder of the Forest', 'Valley Elder': 'Elder of the Valley',
    'Wasteland Elder': 'Elder of the Wasteland', 'Vault Elder': 'Elder of the Vault', 'Isle Elder': 'Elder of the Isle',
    'Lightseekers Guide': 'Lightseeker Guide', "The Musician's Legacy": 'The Musicians’ Legacy',
  },
  place: {
    'Treehouse': 'The Treehouse', 'Tree house': 'The Treehouse', 'Graveyard': 'The Graveyard',
    'Battlefield': 'The Battlefield', 'Wasteland Battlefield': 'The Battlefield',
    'Butterfly Field': 'Butterfly Fields', 'Sanctuary Island': 'Sanctuary Islands', 'Crabfield': 'Crab Fields',
    'Wasteland Temple': 'Temple of the Wasteland', 'Vault Temple': 'Temple of the Vault',
    'Void of Shattering': 'The Void of Shattering', 'Wind Paths': 'The Wind Paths',
  },
};

// <地名> Warp 的地名與遊戲寫法不同時的明列對應（左邊物品名裡的寫法，右邊遊戲英文）
const WARP_PLACE = {
  'Void': 'The Void of Shattering',
};

// 只出現在句子裡的官方名稱：明列「類別、英文、key、要擷取的中文」。腳本會驗證該 key 的英文含此英文
// （不分大小寫）、中文含此中文，遊戲改字就自動失效。輸出標 from=sentence。
const FROM_SENTENCE = [
  { cat: 'event', en: 'Days of Giving', key: 'notification_daysofgiving_title', zh: '奉獻節' },
  { cat: 'event', en: 'Days of Style', key: 'notification_style_start_title', zh: '風格節' },
  { cat: 'event', en: 'Days of Music', key: 'notification_music_title', zh: '音律節' },
  { cat: 'event', en: 'Sky Creator Awards', key: 'notification_anniversary_awards_title', zh: 'Sky 創作者大賞' },
  { cat: 'event', en: 'Cinnamoroll Pop-up Cafe', key: 'commerce_item_name_cafe_ivoryoveralls', zh: '大耳狗喜拿快閃咖啡廳' },
  { cat: 'place', en: 'Koi Pond', key: 'daily_quest_visit_day_koi_pond_desc', zh: '錦鯉池' },
  { cat: 'place', en: 'Forest Clearing', key: 'daily_quest_bluebirdchase_4_desc', zh: '雨林空地' },
  { cat: 'place', en: 'Concert Hall', key: 'ap23_quest05_aviary_hint6', zh: '音樂廳' },
  { cat: 'place', en: 'Nesting Workshop', key: 'ap22_quest_01_hint_07', zh: '築巢工坊' },
  { cat: 'place', en: 'Broken Temple', key: 'daily_quest_meditate_dusk_main_desc', zh: '破舊神廟' },
  { cat: 'place', en: 'Ice Rink', key: 'musicshop_search_instruments_ap02bell_01', zh: '溜冰場' },
  // 搗蛋節社群目標信件：「the Office krill」→「辦公室冥龍」（地點名只出現在這類句子）
  { cat: 'place', en: 'Office', key: 'Inbox_mischiefgoal_success1_26_body', zh: '辦公室' },
];

// 物品／先祖組合用的官方詞。exact = 該 key 的英文、中文要完全相等；否則是從句子取詞（英文含 en、中文含 zh）
const COMPOSE_WORDS = {
  blessing: { key: 'item_lootbox', en: 'Blessing', zh: '祝福', exact: true },
  challenge: { key: 'stage_tab_title_challenge', en: 'Challenge', zh: '挑戰', exact: true },
  quest: { key: 'trust_error_prereq_quest', en: 'quest', zh: '任務' },
  wingedLight: { key: 'system_loading_buff', en: 'Winged Light', zh: '翼之光' },
  // 「seasonal ultimate items」→「當季終極物品」：季節愛心（兌換季節終極物品的貨幣）的說明。
  // constellation_item_unlock_all_ap04 的「Ultimate Gift」譯「最終獎勵」只出現一次且講的是季末劇情，
  // 近期季節介紹（season_intro_5_12～5_27）也一律用「終極獎勵」，故取「終極物品」
  ultimate: { key: 'howtoplay_currencies_5_sheart', en: 'ultimate items', zh: '終極物品' },
  // 先祖同行機制：「Only one spirit may accompany you each day.」→「每天只能有一位先靈陪伴你。」
  accompany: { key: 'trust_companion_confirm_body', en: 'accompany', zh: '陪伴' },
  guide: { key: 'name_questtreasure', en: 'Guide', zh: '嚮導' },
};

// 帶 {{n}} 變數的任務句型（語言檔裡所有 key 含 quest 且帶變數的都看過，這裡列出任務標題性質的；use=false 的列出但不採用）
const QUEST_TEMPLATE_KEYS = [
  { key: 'daily_quest_help_spirit', use: true },          // Meet up with {{1}} in {{2}}
  { key: 'find_spirit_quest_activity', use: true },       // Seek out {{1}} in {{2}}...
  { key: 'daily_quest_spirit_template', use: true },      // {{1}} needs help with something in {{2}}
  { key: 'daily_quest_help_spirit_started', use: true },  // Help {{1}}（只在整段剛好是官方名時才算）
  { key: 'questhint_start_spirit_follow_specific', use: false }, // Follow the {{1}} to relive their memories：提示文字，不是任務標題
];

/* ---------- 4. 索引與查詢 ---------- */
function buildIndex(B, Z, preds) {
  const idx = { exact: new Map(), ci: new Map(), nm: new Map(), untr: new Map() };
  const push = (m, k, v) => { const a = m.get(k); a ? a.push(v) : m.set(k, [v]); };
  for (const [key, enRaw] of B) {
    const rank = preds.findIndex(p => p(key));
    if (rank < 0) continue;
    const en = clean(enRaw);
    if (!en || en.includes('{{')) continue;
    const zh = clean(Z.get(key));
    if (!zh) { push(idx.untr, norm(en), key); continue; } // 繁中空白／沒有這個 key → 視為未翻
    const c = { key, zh, rank };
    push(idx.exact, en, c); push(idx.ci, en.toLowerCase(), c); push(idx.nm, norm(en), c);
  }
  return idx;
}
function pick(cands) {
  const best = Math.min(...cands.map(c => c.rank));
  const top = cands.filter(c => c.rank === best);
  const cnt = new Map();
  for (const c of top) cnt.set(c.zh, (cnt.get(c.zh) || []).concat(c.key));
  const [zh, keys] = [...cnt.entries()].sort((a, b) => b[1].length - a[1].length || a[1][0].localeCompare(b[1][0]))[0];
  const distinct = [...new Set(cands.map(c => c.zh))];
  return { zh, key: keys.slice().sort()[0], rank: best, amb: distinct.length > 1 ? cands.map(c => c.key + '=' + c.zh) : null };
}
function lookup(idx, en) {
  const levels = [['exact', idx.exact.get(clean(en))], ['ci', idx.ci.get(clean(en).toLowerCase())], ['norm', idx.nm.get(norm(en))]];
  for (const [level, cands] of levels) if (cands && cands.length) return Object.assign(pick(cands), { level });
  return null;
}

/* ---------- 5. 從網站資料算出需要翻譯的英文清單 ---------- */
const read = f => fs.readFileSync(path.join(P, f), 'utf8');
const loadWin = (f, name) => (new Function('window', read(f) + ';return window.' + name + ';'))({});

function collectNeeds(manual) {
  const need = new Map(); // en -> { cats:Set, src:Set }
  const add = (en, cat, src, type) => {
    if (typeof en !== 'string') return;
    en = en.trim();
    if (!en || !/[A-Za-z]/.test(en)) return;
    const e = need.get(en) || { cats: new Set(), src: new Set(), types: new Set() };
    e.cats.add(cat); e.src.add(src); if (type) e.types.add(type); need.set(en, e);
  };
  const SD = loadWin('skydata.js', 'SKYDATA');
  const items = (arr, src) => (arr || []).forEach(i => i && add(i.name, 'item', src, i.type));
  (SD.spirits || []).forEach(s => {
    add(s.name, 'spirit', 'spirits');
    if (s.loc) { add(s.loc.realm, 'place', 'spirits.loc'); add(s.loc.area, 'place', 'spirits.loc'); }
    items(s.items, 'spirits.items');
  });
  (SD.seasons || []).forEach(s => {
    add(s.name, 'season', 'seasons'); add(s.short, 'seasonShort', 'seasons.short');
    (s.spirits || []).forEach(n => add(n, 'spirit', 'seasons.spirits'));
  });
  (SD.realms || []).forEach(r => {
    add(r.name, 'place', 'realms');
    (r.areas || []).forEach(a => add(a, 'place', 'realms.areas'));
    (r.areaLocs || []).forEach(a => add(a.name, 'place', 'realms.areaLocs'));
  });
  (SD.mapShrines || []).forEach(m => { add(m.area, 'place', 'mapShrines'); add(m.realm, 'place', 'mapShrines'); });
  (SD.events || []).forEach(e => add(e.name, 'event', 'events'));
  (SD.bonusEvents || []).forEach(e => add(e.title, 'event', 'bonusEvents'));
  (SD.travelingSpirits || []).forEach(t => { add(t.spirit, 'spirit', 'travelingSpirits'); items(t.items, 'travelingSpirits.items'); });
  (SD.specialVisits || []).forEach(v => (v.spirits || []).forEach(s => { add(s.name, 'spirit', 'specialVisits'); items(s.items, 'specialVisits.items'); }));
  Object.values(SD.tsCosts || {}).forEach(v => items(v.items, 'tsCosts.items'));
  Object.keys(SD.shardImages || {}).forEach(n => add(n, 'place', 'shardImages'));
  (SD.candleMaps || []).forEach(c => c && add(c.name, 'place', 'candleMaps')); // 地圖分頁的大蠟路線圖名稱

  (loadWin('workshop.js', 'WORKSHOP_ROTATION') || []).forEach(w => (w || []).forEach(f => add(f.n, 'furniture', 'workshop.js')));

  const shards = read('shards.js');
  for (const m of shards.matchAll(/\[\s*'([^']+)'\s*,\s*'[^']*'\s*\]/g)) add(m[1], 'place', 'shards.js');

  (loadWin('permcandles.js', 'PERM_CANDLES') || []).forEach(r => {
    add(r.realm, 'place', 'permcandles.js');
    (r.candles || []).forEach(c => add(c.area, 'place', 'permcandles.js'));
  });

  // app.js：QUEST_VOCAB 的地名（regex 轉回字面）與 QUEST_AREA_ALIAS 的區域名
  const app = read('app.js');
  const sec = (start) => { const i = app.indexOf(start); return i < 0 ? '' : app.slice(i, app.indexOf('];', i)); };
  for (const m of sec('const QUEST_VOCAB').matchAll(/\[\/((?:\\.|[^\/\\])+)\/[a-z]*\s*,\s*'[^']*'\]/g)) {
    const lit = m[1].replace(/\\b/g, '').replace(/\(\?:[^()]*\)\?/g, '').replace(/\['’\]\?s\?/g, '')
      .replace(/\['’\]\?s/g, "'s").replace(/\[- \]\?/g, ' ').replace(/s\?/g, '').trim();
    if (/^[A-Z][A-Za-z' ]+$/.test(lit)) add(lit, 'place', 'app.js QUEST_VOCAB');
  }
  for (const m of sec('const QUEST_AREA_ALIAS').matchAll(/,\s*'([^']+)'\]/g)) add(m[1], 'place', 'app.js QUEST_AREA_ALIAS');

  for (const k of Object.keys(manual)) add(k, 'misc', 'zh-manual.json');
  return need;
}

/* ---------- 6. 主流程（只算，不寫檔） ---------- */
const ORDER = ['spirit', 'season', 'event', 'place', 'furniture', 'item', 'seasonShort', 'misc'];
const primaryCat = cats => ORDER.find(c => cats.has(c));

function build(dir) {
  const B = parseStrings(path.join(dir, 'Base.lproj', 'Localizable.strings'));
  const Z = parseStrings(path.join(dir, 'zh-Hant.lproj', 'Localizable.strings'));
  const manualRaw = JSON.parse(read('zh-manual.json'));
  const keep = new Set(manualRaw._keep || []);
  const manual = {};
  for (const [k, v] of Object.entries(manualRaw)) if (!k.startsWith('_') && k !== 'items') manual[k] = v;
  // "items" 區：遊戲內沒有顯示名稱的物品，本站依英文原名自譯（攤平後與上面的手動值同一層）
  const itemsManual = {};
  if (manualRaw.items && typeof manualRaw.items === 'object') {
    for (const [k, v] of Object.entries(manualRaw.items)) if (!k.startsWith('_') && typeof v === 'string') itemsManual[k] = v;
  }

  const { B2, Z2 } = withTagged(B, Z);
  const IDX = {};
  for (const c of Object.keys(SOURCES)) IDX[c] = buildIndex(B2, Z2, SOURCES[c]);

  // 衣櫃類型
  const types = [];
  const typeMissing = [];
  for (const [word, key] of TYPE_WORDS) {
    const zh = clean(Z.get(key));
    if (clean(B.get(key)) === word && zh) types.push({ word, key, zh }); else typeMissing.push(word + '（' + key + '）');
  }
  const typeRe = types.length ? new RegExp('^(.+?) (' + types.map(t => t.word).join('|') + ')(?: (\\d+))?$') : null;

  const need = collectNeeds(manual);
  const SD = loadWin('skydata.js', 'SKYDATA');
  const seasonByShort = new Map((SD.seasons || []).map(s => [s.short, s.name]));

  // types = 資料集的物品類型；投票選項這種弱來源只准用在樂器（手持物），表情名撞到投票選項不算
  const direct = (cat, en, types) => {
    if (cat === 'misc') {
      for (const c of ['spirit', 'event', 'place', 'item']) { const r = direct(c, en, new Set()); if (r) return Object.assign(r, { via: c }); }
      return null;
    }
    if (!IDX[cat]) return null;
    const al = (ALIAS[cat] || {})[en];
    let r = lookup(IDX[cat], al || en);
    if (r && al) r.alias = al;
    if (r && WEAK_RANK[cat] === r.rank) {
      if (types && types.has('手持物')) r.weak = true; else r = null;
    }
    if (!r) {
      const f = FROM_SENTENCE.find(x => x.cat === cat && x.en === en);
      if (f && clean(B.get(f.key)).toLowerCase().includes(f.en.toLowerCase()) && clean(Z.get(f.key)).includes(f.zh)) return { zh: f.zh, key: f.key, level: 'sentence', from: 'sentence' };
    }
    return r;
  };
  const prefixZh = p => {
    const s = lookup(IDX.spirit, ALIAS.spirit[p] || p);
    if (s) return s;
    const full = seasonByShort.get(p);
    return full ? lookup(IDX.season, full) : null;
  };
  const compose = en => {
    if (!typeRe) return null;
    const m = en.match(typeRe);
    if (!m) return null;
    const pre = prefixZh(m[1]);
    if (!pre) return null;
    const t = types.find(x => x.word === m[2]);
    return { zh: pre.zh + t.zh + (m[3] ? ' ' + m[3] : ''), key: pre.key + '+' + t.key, composed: true };
  };
  const numbered = (cat, en, types) => {
    const m = en.match(/^(.+) (\d+)$/);
    if (!m) return null;
    const r = direct(cat, m[1], types);
    return r && !r.weak ? { zh: r.zh + ' ' + m[2], key: r.key, composed: true, rule: 'generic', amb: r.amb } : null;
  };

  // 組合用的官方詞：每個都驗證英文確實在該 key 裡、中文確實含這個詞；對不上就當作沒有
  const WORDS = {};
  const wordMissing = [];
  for (const [id, w] of Object.entries(COMPOSE_WORDS)) {
    const en = clean(B.get(w.key)), zh = clean(Z.get(w.key));
    const ok = w.exact ? en === w.en && zh === w.zh : en.toLowerCase().includes(w.en.toLowerCase()) && zh.includes(w.zh);
    if (ok) WORDS[id] = { zh: w.zh, key: w.key }; else wordMissing.push(id + '（' + w.key + '）');
  }

  // 物品的擁有者（先祖）與該先祖樹裡的物品類型；復刻／特別造訪／tsCosts 都對回同一位先祖
  const owners = new Map(), otypes = new Map(), ult = new Set();
  const own = (it, sp) => {
    if (!it || !it.name || !sp) return;
    (owners.get(it.name) || owners.set(it.name, new Set()).get(it.name)).add(sp);
    const k = it.name + '\u0000' + sp;
    (otypes.get(k) || otypes.set(k, new Set()).get(k)).add(it.type);
    if (it.ult) ult.add(it.name);
  };
  (SD.spirits || []).forEach(s => (s.items || []).forEach(it => own(it, s.name)));
  (SD.travelingSpirits || []).forEach(t => (t.items || []).forEach(it => own(it, t.spirit)));
  (SD.specialVisits || []).forEach(v => (v.spirits || []).forEach(s => (s.items || []).forEach(it => own(it, s.name))));
  Object.entries(SD.tsCosts || {}).forEach(([sp, v]) => (v.items || []).forEach(it => own(it, sp)));
  const guideSeason = new Map((SD.spirits || []).filter(s => s.type === 'Guide' && s.season).map(s => [s.name, s.season]));
  const seasonShorts = (SD.seasons || []).map(s => s.short).filter(Boolean).sort((a, b) => b.length - a.length);
  const spiritZh = n => lookup(IDX.spirit, ALIAS.spirit[n] || n);
  const seasonZh = short => { const full = seasonByShort.get(short); return full ? lookup(IDX.season, full) : null; };
  const numOf = en => { const m = en.match(/ (\d+)$/); return m ? ' ' + m[1] : ''; };
  const multiOwner = [];

  // 通用物品：祝福、任務 N、挑戰 N、翼之光
  const generic = en => {
    let m;
    if ((m = en.match(/^(?:Small |Special )?Blessing(?: (\d+))?$/)) && WORDS.blessing) return { zh: WORDS.blessing.zh + (m[1] ? ' ' + m[1] : ''), key: WORDS.blessing.key };
    if ((m = en.match(/^Quest (\d+)$/)) && WORDS.quest) return { zh: WORDS.quest.zh + ' ' + m[1], key: WORDS.quest.key };
    if ((m = en.match(/^Challenge (\d+)$/)) && WORDS.challenge) return { zh: WORDS.challenge.zh + ' ' + m[1], key: WORDS.challenge.key };
    if (en === 'Wing Buff' && WORDS.wingedLight) return { zh: WORDS.wingedLight.zh, key: WORDS.wingedLight.key };
    return null;
  };
  const itemCompose = en => {
    let m, r;
    if ((r = generic(en))) return Object.assign(r, { composed: true, rule: 'generic' });
    // 已移除的舊版物品（Quest 2 (removed 0.25.0)）：括號說明沒有官方譯法，組了會撞名又丟失版本號，保留英文
    if (/\(removed [^)]*\)$/.test(en)) return null;
    // <地名> Warp → <地名官方名>傳送。語言檔沒有「地點傳送」的官方詞（瞬移、傳送魔法都是別的機制），
    // 「傳送」是協調者決定的本站用詞，所以 rule 標 place+warp(自譯)；地名查不到官方名就不組
    if ((m = en.match(/^(.+) Warp$/))) {
      const p = direct('place', WARP_PLACE[m[1]] || m[1], new Set());
      return p ? { zh: p.zh + '傳送', key: p.key + '+自譯:傳送', composed: true, rule: 'place+warp(自譯)' } : null;
    }
    // 珍珠季的同行機制：Accompany <先祖> → <陪伴><先祖官方名>
    if ((m = en.match(/^Accompany (.+)$/))) {
      const s = spiritZh(m[1]);
      return s && WORDS.accompany ? { zh: WORDS.accompany.zh + s.zh, key: WORDS.accompany.key + '+' + s.key, composed: true, rule: 'accompany' } : null;
    }
    const os = owners.get(en);
    if (!os) return compose(en) && Object.assign(compose(en), { rule: 'name+type' });
    const ol = [...os];
    // 季節嚮導的物品、英文以季節名開頭 → <季節官方全名>（終極物品：）<類型>
    if (ol.length === 1 && guideSeason.has(ol[0])) {
      // 季節短名可能帶 The（The Little Prince），物品名則常省略（Little Prince Ultimate Outfit）
      const short = seasonShorts.find(s => en.startsWith(s + ' ') || en.startsWith(s.replace(/^The /, '') + ' '));
      const ts = [...(otypes.get(en + '\u0000' + ol[0]) || [])];
      const sz = short && seasonZh(short);
      if (sz && ts.length === 1 && ts[0] !== '特殊') {
        const isUlt = ult.has(en) || /\bUltimate\b/.test(en);
        if (isUlt && !WORDS.ultimate) return null;
        return {
          zh: sz.zh + (isUlt ? WORDS.ultimate.zh + '：' : '') + ts[0] + numOf(en),
          key: sz.key + (isUlt ? '+' + WORDS.ultimate.key : ''), composed: true, rule: isUlt ? 'season ultimate' : 'season+type',
        };
      }
    }
    // 只屬於一位先祖 → <先祖官方名><類型>（類型取 skydata 的 type，已是官方詞；「特殊」不組）
    if (ol.length === 1) {
      const s = spiritZh(ol[0]);
      const ts = [...(otypes.get(en + '\u0000' + ol[0]) || [])];
      if (s && ts.length === 1 && ts[0] !== '特殊') return { zh: s.zh + ts[0] + numOf(en), key: s.key + '+type:' + ts[0], composed: true, rule: 'owner+type' };
    } else multiOwner.push({ en, owners: ol });
    // 擁有者沒有官方名或多位先祖共有：退回上一輪的「英文尾詞是衣櫃類型」組合
    const c = compose(en);
    return c ? Object.assign(c, { rule: 'name+type' }) : null;
  };
  // Days of X (IAP) Guide → <活動官方名>嚮導（IAP 保留 (IAP)）；嚮導取自 Gratitude Guide→感恩嚮導 這類官方名的固定譯法
  const eventGuide = en => {
    const m = en.match(/^(Days of .+?)( IAP)? Guide$/);
    if (!m || !WORDS.guide) return null;
    const e = direct('event', m[1]);
    return e ? { zh: e.zh + WORDS.guide.zh + (m[2] ? ' (IAP)' : ''), key: e.key + '+' + WORDS.guide.key, composed: true, rule: 'event+guide' } : null;
  };

  const map = {};
  const rows = []; // 給報告用：每個英文的歸屬與結果
  for (const [en, info] of need) {
    const cat = primaryCat(info.cats);
    let res = null, via = null, cand = null;
    if (info.cats.has('seasonShort')) {
      // 季節短名（Gratitude、Moomin…）遊戲裡沒有短名，用同一季的官方全名（感恩季、姆明季），標 alias = 季節全名；
      // 不去其他類別硬找（會撞到投票選項、傳送門名）
      const full = seasonByShort.get(en) || en;
      res = lookup(IDX.season, full);
      if (res) { if (full !== en) res.alias = full; via = 'season'; }
    } else {
      // misc（只出現在 zh-manual.json、不知道類別的 key）不自動套用；跨類別候選只記下來給人看
      for (const c of ORDER.filter(c => c !== 'misc' && info.cats.has(c))) {
        res = direct(c, en, info.types);
        if (!res && (c === 'item' || c === 'furniture')) res = itemCompose(en) || numbered(c, en, info.types);
        if (!res && c === 'spirit') res = eventGuide(en);
        if (res) { via = c; break; }
      }
      if (!res && info.cats.has('misc')) cand = direct('misc', en, new Set());
    }
    rows.push({ en, cat, cats: [...info.cats], src: [...info.src], res, via, cand, manual: manual[en] || itemsManual[en] });
    if (res) {
      const o = { zh: res.zh, key: res.key };
      if (res.composed) { o.composed = true; if (res.rule) o.rule = res.rule; }
      if (res.from) o.from = res.from;
      if (res.weak) o.weak = true;
      if (res.alias) o.alias = res.alias;
      o.cat = cat === 'seasonShort' ? 'seasonShort' : via;
      if (res.amb) o.amb = res.amb;
      map[en] = o;
    }
  }

  // 每日任務標題
  const quests = {};
  const qAmb = [];
  let qTmpl = 0, qUntr = 0;
  const qc = new Map();
  for (const [key, enRaw] of B) {
    // 一般每日任務、重溫先祖記憶、daily_quest_spirit_*（幫先祖的任務步驟，SkyHelper 會拿來當「 - 」後半段）
    if (!/^daily_quest_.*_desc$/.test(key)) continue;
    if (enRaw.includes('{{')) { qTmpl++; continue; }
    const zh = clean(Z.get(key));
    if (!zh) { qUntr++; continue; }
    const n = norm(enRaw);
    if (!n) continue;
    (qc.get(n) || qc.set(n, []).get(n)).push({ key, zh });
  }
  for (const [n, list] of qc) {
    const cnt = new Map();
    list.forEach(x => cnt.set(x.zh, (cnt.get(x.zh) || []).concat(x.key)));
    const [zh, keys] = [...cnt.entries()].sort((a, b) => b[1].length - a[1].length || a[1][0].localeCompare(b[1][0]))[0];
    quests[n] = { zh, key: keys.slice().sort()[0] };
    if (cnt.size > 1) { quests[n].amb = list.map(x => x.key + '=' + x.zh); qAmb.push(n); }
  }

  // 帶變數的任務句型：英文、中文的 {{n}} 必須一致；變數值在瀏覽器端用 qNames（官方名稱）代入，查不到就整句不採用
  const qTemplates = [];
  const qTemplateSkip = [];
  for (const { key, use } of QUEST_TEMPLATE_KEYS) {
    const en = clean(B.get(key)), zh = clean(Z.get(key)).replace(/[….]+$/, '');
    const vars = s => (s.match(/\{\{\d+\}\}/g) || []).sort().join();
    if (!use) { qTemplateSkip.push(key); continue; }
    if (!en || !zh || vars(en) !== vars(zh) || !vars(en)) { qTemplateSkip.push(key + '（語言檔不符）'); continue; }
    qTemplates.push({ key, en: norm(en), zh });
  }
  // 官方名稱表（先祖、國度、區域；只收語言檔的 name_*／title_*，不含自譯與組合），給句型代入與關鍵詞比對的地名詞組
  const qNames = {};
  const addNames = idx => {
    for (const [n, cands] of idx.nm) {
      const best = Math.min(...cands.map(c => c.rank));
      const zs = [...new Set(cands.filter(c => c.rank === best).map(c => c.zh))];
      if (zs.length !== 1) continue; // 同名不同譯 → 不收
      if (!(n in qNames)) qNames[n] = zs[0];
    }
  };
  addNames(IDX.spirit); addNames(IDX.place);
  for (const cat of ['spirit', 'place']) for (const [a, b] of Object.entries(ALIAS[cat])) {
    const r = lookup(IDX[cat], b);
    if (r && !r.amb && !(norm(a) in qNames)) qNames[norm(a)] = r.zh;
  }

  // 合併優先順序：遊戲官方 ＞ 本站自譯（zh-manual.json，含 items 區）＞ 自動組合；_keep 的 key 連官方也不覆蓋
  const selfTr = Object.assign({}, manual, itemsManual);
  const out = Object.assign({}, selfTr);
  const kept = [];
  for (const [en, o] of Object.entries(map)) {
    if (keep.has(en) && en in manual) { if (manual[en] !== o.zh) kept.push(en); continue; }
    if (o.composed && en in selfTr) continue;
    out[en] = o.zh;
  }
  const itemsStale = Object.keys(itemsManual).filter(k => !need.has(k)); // 網站資料已不再出現的自譯
  return { B, Z, manual, itemsManual, itemsStale, selfTr, keep, kept, map, quests, qAmb, qTmpl, qUntr, qTemplates, qTemplateSkip, qNames, rows, out, types, typeMissing, multiOwner, wordMissing, WORDS };
}

/* ---------- 7. 輸出 ---------- */
const byEn = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
function renderGameJson(r) {
  const L = [];
  L.push('{');
  L.push('  "_note": ' + JSON.stringify('由 gen-zh.cjs 從《Sky 光·遇》Steam 版內建語言檔（Base / zh-Hant）產生，勿手改。'
    + 'map = 網站會顯示的名稱 → 遊戲官方繁中（key 為語言檔來源 key；composed = 由官方詞組合，rule 說明組法：'
    + 'owner+type = 擁有者先祖官方名＋物品類型、season ultimate／season+type = 季節官方全名（＋終極物品：）＋類型、'
    + 'generic = 通用物品官方詞＋編號、accompany = 陪伴＋先祖、event+guide = 活動官方名＋嚮導、name+type = 英文尾詞是衣櫃類型；'
    + 'weak = 來源只是投票選項；from=sentence = 從句子擷取；amb = 同一英文在語言檔有多種中文）。'
    + 'quests = 每日任務標題（英文正規化：剝標記、統一撇號、去結尾標點、轉小寫）→ 官方繁中，瀏覽器版本見 quests-zh.js。此檔瀏覽器不載入。') + ',');
  const block = (name, obj, last) => {
    const ks = Object.keys(obj).sort(byEn);
    L.push('  ' + JSON.stringify(name) + ': {');
    ks.forEach((k, i) => L.push('    ' + JSON.stringify(k) + ': ' + JSON.stringify(obj[k]) + (i < ks.length - 1 ? ',' : '')));
    L.push('  }' + (last ? '' : ','));
  };
  block('map', r.map, false);
  block('quests', r.quests, true);
  L.push('}');
  return L.join('\n') + '\n';
}
/// 每日任務比對器：瀏覽器與 Node 共用。renderQuestsJs 用 toString() 原樣嵌入 quests-zh.js，
// 所以這個函式不能引用外部變數，只能用參數：Q＝正規化英文任務句 → 官方繁中、T＝帶變數句型、N＝官方名稱表。
// 由上往下：精確 → 放寬（去 the、去結尾 for a short while，唯一才算）→ 句型（變數全查得到官方名才算）
//   → 「 - 」分段（每段都對到才組合）→ 關鍵詞（內容詞全包含、剛好一種中文才算）。寧可對不到也不要對錯。
function makeQuestMatcher(Q, T, N) {
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  function norm(s) {
    s = String(s || '').replace(/<[^<>]*>/g, '').replace(/\s+/g, ' ').trim();
    if (s.normalize) s = s.normalize('NFKC');
    return s.replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"')
      .replace(/\s+'s\b/g, "'s").replace(/[.!?。！？…]+$/, '')
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function loose(s) { return s.replace(/\bthe /g, '').replace(/ for a short while$/, '').replace(/\s+/g, ' ').trim(); }
  var LOOSE = null;
  function looseGet(n) {
    if (!LOOSE) {
      LOOSE = {};
      for (var k in Q) if (has(Q, k)) { var l = loose(k); LOOSE[l] = has(LOOSE, l) && LOOSE[l] !== Q[k] ? null : Q[k]; } // 撞號就作廢
    }
    var x = loose(n);
    return has(LOOSE, x) ? LOOSE[x] : null;
  }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  var TPL = T.map(function (t) {
    var ids = [];
    var body = t.en.split(/(\{\{\d+\}\})/).map(function (p) {
      var m = p.match(/^\{\{(\d+)\}\}$/);
      if (m) { ids.push(m[1]); return '(.+?)'; }
      return esc(p);
    }).join('');
    return { res: [new RegExp('^' + body + '$'), new RegExp('^' + body.split('(.+?)').join('(.+)') + '$')], ids: ids, zh: t.zh };
  });
  function nameZh(v) {
    v = String(v || '').trim();
    var b = v.replace(/^the /, '');
    if (has(N, v)) return N[v];
    if (has(N, b)) return N[b];
    if (has(N, 'the ' + b)) return N['the ' + b];
    return '';
  }
  function tpl(n) {
    for (var i = 0; i < TPL.length; i++) {
      var t = TPL[i];
      for (var j = 0; j < t.res.length; j++) {
        var m = n.match(t.res[j]);
        if (!m) continue;
        var vals = {}, ok = true;
        for (var x = 0; x < t.ids.length; x++) { var z = nameZh(m[x + 1]); if (!z) { ok = false; break; } vals[t.ids[x]] = z; }
        if (ok) return t.zh.replace(/\{\{(\d+)\}\}/g, function (_, d) { return vals[d]; });
      }
    }
    return '';
  }
  function one(s) {
    var n = norm(s);
    if (!n) return null;
    if (has(Q, n)) return { zh: Q[n], layer: 'exact' };
    var l = looseGet(n);
    if (l) return { zh: l, layer: 'loose' };
    var t = tpl(n);
    return t ? { zh: t, layer: 'template' } : null;
  }
  // 關鍵詞層
  var STOP = { the: 1, a: 1, an: 1, in: 1, at: 1, of: 1, to: 1, with: 1, for: 1, by: 1, on: 1, from: 1, and: 1, near: 1, around: 1, along: 1, your: 1 };
  var FILL = /\b(?:days of [a-z']+(?: \d{4})?|daily quests?|quests?|guides?|locations?|video)\b/g;
  var bare = function (s) { return ' ' + s.replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' '; };
  var NAMES = null, SENT = null;
  function names() {
    if (NAMES) return NAMES;
    var set = {};
    for (var k in N) if (has(N, k)) { var b = k.replace(/^the /, ''); if (b.indexOf(' ') > 0) set[b] = 1; }
    NAMES = Object.keys(set).sort(function (a, b) { return b.length - a.length; }); // 長的先比
    return NAMES;
  }
  function keyword(s) {
    var t = bare(norm(s).replace(FILL, ' '));
    var units = [], nonName = 0;
    names().forEach(function (nm) {
      var p = ' ' + nm + ' ';
      if (t.indexOf(p) >= 0) { units.push(nm); t = t.split(p).join(' | '); }
    });
    t.split(/[ |]+/).forEach(function (w) {
      if (!w || has(STOP, w)) return;
      units.push(w);
      if (!has(N, w)) nonName++;
    });
    if (units.length < 2 || !nonName) return '';
    if (!SENT) { SENT = []; for (var k in Q) if (has(Q, k)) SENT.push([bare(k), Q[k]]); }
    var hit = {}, cnt = 0, last = '';
    SENT.forEach(function (e) {
      for (var i = 0; i < units.length; i++) if (e[0].indexOf(' ' + units[i] + ' ') < 0) return;
      if (!has(hit, e[1])) { hit[e[1]] = 1; cnt++; last = e[1]; }
    });
    return cnt === 1 ? last : '';
  }
  var VERBS = /\b(?:meditate|catch|collect|melt|light|forge|reliv|relieve|fly|ride|visit|meet|bow|wave|make|read|tidy|propose|practice|pay|sit|hug|seek|help|admire|find)\w*\b/i;
  function pre(title) {
    var s = String(title || '').replace(/<[^<>]*>/g, '').replace(/[☀-➿️‍]|[\ud83c-\ud83e][\udc00-\udfff]/g, ' ')
      .replace(/\s*[-–]\s*video guide\s*$/i, '').replace(/\s*[-–]\s*$/, '').replace(/^[^A-Za-z0-9]+/, '').trim();
    s = s.replace(/^daily quest guide\s*[-–]\s*/i, '').replace(/^days of [a-z' ]+?(?:\s+\d{4})?\s*[-–]\s*/i, '').trim();
    var par = s.match(/\(([^()]{6,})\)\s*$/);
    if (par && VERBS.test(par[1])) s = par[1].trim();
    var m = s.match(/^Relive Spirit Quest\s+(.+?)\s*[-–]\s*(.+)$/i);
    if (m) s = 'Relive ' + m[2] + "'s memory from " + m[1];
    return s;
  }
  function explain(title) {
    var s = pre(title);
    if (!s) return { zh: '', layer: 'none' };
    var r = one(s);
    if (r) return r;
    var segs = s.split(/\s+[-–]\s+/);
    if (segs.length > 1) {
      var out = [];
      for (var i = 0; i < segs.length; i++) { var x = one(segs[i]); if (!x) { out = null; break; } out.push(x.zh); }
      if (out) return { zh: out[0] + '（' + out.slice(1).join('；') + '）', layer: 'segments' };
    }
    var k = keyword(s);
    return k ? { zh: k, layer: 'keyword' } : { zh: '', layer: 'none' };
  }
  function questOfficialZh(title) { return explain(title).zh; }
  questOfficialZh.explain = explain;
  return questOfficialZh;
}
// quests-zh.js：瀏覽器（classic script）與 Node 都能用；載入時不碰 DOM。
function renderQuestsJs(r) {
  const obj = (o, ind) => '{\n' + Object.keys(o).sort(byEn).map(k => ind + '  ' + JSON.stringify(k) + ': ' + JSON.stringify(o[k])).join(',\n') + '\n' + ind + '}';
  const Q = {};
  for (const [k, v] of Object.entries(r.quests)) Q[k] = v.zh;
  const T = r.qTemplates.map(t => ({ en: t.en, zh: t.zh }));
  return [
    '/* quests-zh.js — 每日任務英文標題（SkyHelper API）→ 遊戲官方繁中任務文字。',
    ' * 由 gen-zh.cjs 產生，勿手改；資料來自遊戲語言檔的 daily_quest_*_desc、帶變數的任務句型，與先祖／地點的官方名稱。',
    ' * 用法：questOfficialZh(英文標題) → 官方繁中；對不到回傳 \'\'。questOfficialZh.explain(標題) → { zh, layer } 看走哪一層。',
    ' * 比對層：exact 精確 → loose 放寬 → template 句型 → segments「 - 」分段 → keyword 關鍵詞 → none 未中。 */',
    '(function (root) {',
    '  var Q = ' + obj(Q, '  ') + ';',
    '  var T = ' + JSON.stringify(T, null, 1).replace(/\n\s*/g, ' ') + ';',
    '  var N = ' + obj(r.qNames, '  ') + ';',
    '  var questOfficialZh = (' + makeQuestMatcher.toString() + ')(Q, T, N);',
    '  root.questOfficialZh = questOfficialZh;',
    '  if (typeof module !== \'undefined\' && module.exports) module.exports = questOfficialZh;',
    '})(typeof window !== \'undefined\' ? window : globalThis);',
  ].join('\n') + '\n';
}
function renderZhJs(out) {
  const ks = Object.keys(out).sort(byEn);
  const L = ['/* zh.js — 英文名 → 中文對照。由 gen-zh.cjs 產生，勿手改；',
    ' * 手動備援請改 zh-manual.json，遊戲官方譯名來源見 zh-game.json，改完重跑 node gen-zh.cjs。 */',
    'window.SKYZH = {'];
  ks.forEach((k, i) => L.push(JSON.stringify(k) + ': ' + JSON.stringify(out[k]) + (i < ks.length - 1 ? ',' : '')));
  L.push('};');
  return L.join('\n') + '\n';
}

function stats(r) {
  const S = {};
  for (const row of r.rows) {
    const s = S[row.cat] || (S[row.cat] = { total: 0, official: 0, composed: 0, manual: 0, english: 0 });
    s.total++;
    // 與合併順序一致：官方 ＞ 自譯 ＞ 組合
    if (row.res && !row.res.composed) s.official++;
    else if (row.manual) s.manual++;
    else if (row.res) s.composed++;
    else s.english++;
  }
  return S;
}

function main() {
  const args = process.argv.slice(2);
  const allowDrop = args.includes('--allow-drop');
  const argDir = args.find(a => !a.startsWith('--'));
  let dir;
  if (argDir) {
    dir = path.resolve(argDir);
    if (!stringsOk(dir)) {
      console.error('✗ 找不到語言檔：' + dir);
      console.error('  這個目錄底下應該要有 Base.lproj/Localizable.strings 與 zh-Hant.lproj/Localizable.strings。');
      process.exit(1);
    }
  } else {
    const f = findStringsDir();
    if (!f.dir) {
      console.error('✗ 自動找不到《Sky Children of the Light》的語言檔。已找過：');
      f.tried.forEach(t => console.error('    ' + t));
      console.error('  請在 Steam 安裝遊戲，或直接指定目錄：');
      console.error('    node gen-zh.cjs "<Steam 資料庫>/steamapps/common/Sky Children of the Light/data/Strings"');
      process.exit(1);
    }
    dir = f.dir;
  }
  if (!fs.existsSync(path.join(P, 'zh-manual.json'))) { console.error('✗ 缺少 zh-manual.json（手動備援）'); process.exit(1); }
  console.log('語言檔：' + dir);

  const r = build(dir);

  // 舊 key 一個都不能少
  let cur = {};
  try { cur = loadWin('zh.js', 'SKYZH') || {}; } catch (e) { cur = {}; }
  const dropped = Object.keys(cur).filter(k => !(k in r.out));
  if (dropped.length && !allowDrop) {
    console.error('✗ 新的 zh.js 會少掉 ' + dropped.length + ' 個舊 key（例如 ' + dropped.slice(0, 5).join('、') + '），未寫入任何檔案。');
    console.error('  若確定要刪，先從 zh-manual.json 移除，再加 --allow-drop 重跑。');
    process.exit(1);
  }
  const changed = Object.keys(cur).filter(k => k in r.out && cur[k] !== r.out[k]);
  const added = Object.keys(r.out).filter(k => !(k in cur));

  // 先寫暫存檔，全部成功才 rename
  const files = [['zh-game.json', renderGameJson(r)], ['zh.js', renderZhJs(r.out)], ['quests-zh.js', renderQuestsJs(r)]];
  // 自我檢查：每一句官方英文原句餵回比對器，都要拿回自己的中文（歧義句以表內值為準）
  const qm = makeQuestMatcher(Object.fromEntries(Object.entries(r.quests).map(([k, v]) => [k, v.zh])), r.qTemplates, r.qNames);
  const qBad = Object.entries(r.quests).filter(([k, v]) => qm(r.B.get(v.key)) !== v.zh);
  if (qBad.length) {
    console.error('✗ 任務比對器自我檢查失敗 ' + qBad.length + ' 句（例如 ' + qBad.slice(0, 3).map(([k]) => k + ' → ' + qm(k)).join('；') + '），未寫入任何檔案。');
    process.exit(1);
  }
  for (const [f, s] of files) fs.writeFileSync(path.join(P, f + '.tmp'), s, 'utf8');
  for (const [f] of files) fs.renameSync(path.join(P, f + '.tmp'), path.join(P, f));

  const S = stats(r);
  const label = { spirit: '先祖', season: '季節', seasonShort: '季節短名', event: '活動', place: '國度／區域', item: '物品', furniture: '家具', misc: '其他（只在 zh-manual）' };
  console.log('\n 總數  官方  組合  沿用手動  仍是英文  類別');
  for (const c of ORDER) {
    const s = S[c]; if (!s) continue;
    console.log(String(s.total).padStart(5) + String(s.official).padStart(6) + String(s.composed).padStart(6)
      + String(s.manual).padStart(10) + String(s.english).padStart(10) + '  ' + label[c]);
  }
  if (r.typeMissing.length) console.log('⚠ 找不到官方說法的衣櫃類型：' + r.typeMissing.join('、'));
  if (r.wordMissing.length) console.log('⚠ 組合用官方詞驗證失敗（已停用）：' + r.wordMissing.join('、'));
  const rules = {};
  Object.values(r.map).forEach(o => { if (o.composed) rules[o.rule] = (rules[o.rule] || 0) + 1; });
  console.log('組合規則：' + Object.entries(rules).map(([k, v]) => k + ' ' + v).join('、'));
  const amb = Object.keys(r.map).filter(k => r.map[k].amb).length;
  console.log('\n遊戲官方對到 ' + Object.keys(r.map).length + ' 筆（歧義 ' + amb + ' 筆，見 zh-game.json 的 amb）；每日任務 '
    + Object.keys(r.quests).length + ' 筆（含變數略過 ' + r.qTmpl + '、繁中未翻略過 ' + r.qUntr + '）；任務句型 '
    + r.qTemplates.length + ' 個（' + r.qTemplates.map(t => t.key).join('、') + '）；官方名稱表 ' + Object.keys(r.qNames).length + ' 筆');
  console.log('zh.js：' + Object.keys(r.out).length + ' 筆（新增 ' + added.length + '、值變更 ' + changed.length + '）'
    + (r.kept.length ? '；_keep 保留手動 ' + r.kept.length + ' 筆' : ''));
  console.log('✓ 已寫入 zh-game.json、zh.js、quests-zh.js');
}

module.exports = { build, parseStrings, clean, norm, findStringsDir, stats, makeQuestMatcher, SOURCES, TYPE_WORDS, ALIAS, FROM_SENTENCE, QUEST_TEMPLATE_KEYS };
if (require.main === module) main();
