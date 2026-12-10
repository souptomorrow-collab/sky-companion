/* fetch-dbl-wiki.cjs — 抓社群 Wiki「Double Currency Events」頁，把雙倍蠟燭／雙倍愛心／染料加成這類
 * 不定期小活動寫進 dbl-events.json，由 build-skydata.cjs 併入 SKYDATA.bonusEvents，網頁雙倍橫幅自動顯示。
 *
 * 來源：Sky Wiki「Double_Currency_Events」頁（MediaWiki API 取原始碼，直接抓網頁會被擋）。
 *   頁面由新到舊，每場一個二級標題；有些場次內文是 {{#lst:頁名|段名}}（引用別頁的具名區段，
 *   例如 Days of Giving），要再抓那一頁、取 <section begin="段名" /> 到 <section end="段名" /> 之間。
 *
 * ⚠️ 解析規則（都是從實際頁面踩出來的）：
 *   - 日期只取年月日：取內文前兩個「'''星期, 月份 日, 年 at 時:分 …'''」粗體字串當開始／結束。
 *     Wiki 的星期與時區常寫錯（週四寫成 Friday），所以星期、時間一律忽略；
 *     '''14''' 這種不是日期的粗體會自然略過。
 *   - 結束早於開始、或長度超過 45 天＝Wiki 筆誤（例如把結束年份寫成前一年）：略過並印 log，不硬猜。
 *   - 認不出任何 kind 的場次略過並印 log。
 *   - 只留「結束日在今天往前 365 天以內，或還沒結束」的場次。
 *
 * 寫檔：內容沒變就不重寫（避免每天產生無意義的 commit），所以檔內不放更新時間。
 * 用法：node fetch-dbl-wiki.cjs
 * 結束碼：0 = 正常（有寫入或無需寫入）；1 = API 失敗或解析不出任何場次（頁面格式可能改了），不覆寫既有檔案。
 * 資料來源為社群 Wiki（CC BY-SA）。
 */
const fs = require('fs');
const path = require('path');
const https = require('https');

const OUT = path.join(__dirname, 'dbl-events.json');
const WIKI_PAGE = 'https://sky-children-of-the-light.fandom.com/wiki/Double_Currency_Events';
const api = page => `https://sky-children-of-the-light.fandom.com/api.php?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json&formatversion=2`;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MAX_DAYS = 45;
const KEEP_DAYS = 365;

function get(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'sky-companion-ts/1.0 (GitHub Actions)' }, timeout: 20000 }, res => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; });
      res.on('end', () => resolve(body));
    });
    req.on('timeout', () => req.destroy(new Error('逾時')));
    req.on('error', reject);
  });
}

// 去掉 [[File:…]]（說明文字裡可能再巢狀 [[連結]]，所以用括號深度掃，不能用單純正則）
function stripFiles(s) {
  let out = '', i = 0;
  while (i < s.length) {
    if (/^\[\[\s*(?:File|Image):/i.test(s.slice(i, i + 12))) {
      let depth = 0, j = i;
      while (j < s.length) {
        if (s.startsWith('[[', j)) { depth++; j += 2; }
        else if (s.startsWith(']]', j)) { depth--; j += 2; if (depth === 0) break; }
        else j++;
      }
      i = j;
    } else { out += s[i]; i++; }
  }
  return out;
}
const clean = s => stripFiles(String(s || '').replace(/<!--[\s\S]*?-->/g, ''));

// 「2026-12-04」格式的合法性
const isoOf = (y, mo, d) => {
  if (mo < 0 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo, d));
  if (dt.getUTCMonth() !== mo || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

// 內文前兩個日期粗體 → [start, end]（找不到兩個就回 null）
function parseDates(body) {
  const re = /'''\s*[A-Za-z]+,\s*([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s+at\s+\d{1,2}:\d{2}[^'\n]*'''/g;
  const out = [];
  let m;
  while ((m = re.exec(body)) && out.length < 2) {
    const iso = isoOf(Number(m[3]), MONTHS.indexOf(m[1].toLowerCase()), Number(m[2]));
    if (iso) out.push(iso);
  }
  return out.length === 2 ? out : null;
}

function parseKinds(text) {
  const t = text.toLowerCase();
  const kinds = [];
  if (/seasonal light|seasonal candle|season candle/.test(t)) kinds.push('season');
  if (/treasure candle/.test(t)) kinds.push('treasure');
  if (/heart/.test(t)) kinds.push('heart');
  const dyes = [];
  for (const m of text.matchAll(/\{\{\s*Dye\s*\|[^|}]*\|\s*([A-Za-z]+)\s*\}\}/gi)) {
    const c = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    if (!dyes.includes(c)) dyes.push(c);
  }
  if (/radiance|\{\{\s*dye/.test(t)) kinds.push('dye');
  return { kinds, dyes };
}

// 內文裡所有 {{#lst:頁名|段名}} 引用 → [{page, section}]（main 先抓好再交給 parseBonusEvents）
const LST = /\{\{\s*#lst:\s*([^|}]+?)\s*\|\s*([^|}]+?)\s*\}\}/g;
function findLstRefs(wikitext) {
  return [...clean(wikitext).matchAll(LST)].map(m => ({ page: m[1], section: m[2] }));
}

// 從被引用頁的原始碼取 <section begin="x" /> … <section end="x" /> 之間的文字（引號可有可無）
function extractSection(wikitext, name) {
  const esc = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('<section\\s+begin\\s*=\\s*["\']?' + esc + '["\']?\\s*/?>([\\s\\S]*?)<section\\s+end\\s*=\\s*["\']?' + esc + '["\']?\\s*/?>', 'i');
  const m = re.exec(String(wikitext || ''));
  return m ? m[1] : '';
}

/* 純函式：wikitext → 場次陣列（未排序、未依日期過濾）。resolveLst(page, section) 回傳被引用區段的文字。 */
function parseBonusEvents(wikitext, resolveLst, log) {
  const say = log || (() => {});
  const src = String(wikitext || '');
  const heads = [...src.matchAll(/^==(?!=)\s*(.+?)\s*==\s*$/gm)];
  const events = [];
  heads.forEach((h, i) => {
    const heading = h[1];
    const rawBody = src.slice(h.index + h[0].length, i + 1 < heads.length ? heads[i + 1].index : src.length);
    if (/^references?$/i.test(heading)) return;
    let body = clean(rawBody).replace(new RegExp(LST.source, 'g'), (_, page, section) => (resolveLst ? resolveLst(page, section) : '') || '');
    body = clean(body);
    const title = heading.replace(/\s*[-–—]\s*[A-Za-z]+\s+\d{4}\s*$/, '').trim();
    const dates = parseDates(body);
    if (!dates) { say(`… 略過「${heading}」：內文找不到兩個日期`); return; }
    const [start, end] = dates;
    if (end < start) { say(`… 略過「${heading}」：結束 ${end} 早於開始 ${start}（Wiki 筆誤？）`); return; }
    const span = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
    if (span > MAX_DAYS) { say(`… 略過「${heading}」：${start} ~ ${end} 長達 ${span} 天（Wiki 筆誤？）`); return; }
    const { kinds, dyes } = parseKinds(heading + '\n' + body);
    if (!kinds.length) { say(`… 略過「${heading}」：認不出是哪種加成`); return; }
    const ev = { start, end, title, kinds };
    if (dyes.length) ev.dyes = dyes;
    events.push(ev);
  });
  return events;
}

// 只留結束日在 today 往前 365 天以內（或還沒結束）的場次，依 start 由舊到新
function selectEvents(events, today) {
  const t = Date.parse(today) - KEEP_DAYS * 86400000;
  return events
    .filter(e => Date.parse(e.end) >= t)
    .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

function render(events) {
  const lines = events.map(e => '    ' + JSON.stringify(e));
  return '{\n'
    + '  "_source": ' + JSON.stringify(WIKI_PAGE + '（社群 Wiki，CC BY-SA）') + ',\n'
    + '  "_note": "由 fetch-dbl-wiki.cjs 自動產生，勿手改",\n'
    + '  "events": [\n' + lines.join(',\n') + '\n  ]\n}\n';
}

async function main() {
  let wikitext;
  try {
    wikitext = JSON.parse(await get(api('Double_Currency_Events'))).parse.wikitext;
  } catch (e) {
    console.error('✗ 取不到 Wiki 原始碼：' + e.message);
    process.exit(1);
  }
  // 先把 {{#lst:}} 引用的頁面抓好，解析本體保持同步純函式
  const cache = {};
  for (const r of findLstRefs(wikitext)) {
    const key = r.page + '|' + r.section;
    if (key in cache) continue;
    try {
      const pageText = JSON.parse(await get(api(r.page.replace(/ /g, '_')))).parse.wikitext;
      cache[key] = extractSection(pageText, r.section);
    } catch (e) {
      console.error(`✗ 取不到被引用的頁面「${r.page}」：${e.message}`);
      process.exit(1);
    }
  }
  const events = selectEvents(
    parseBonusEvents(wikitext, (p, s) => cache[p + '|' + s] || '', m => console.log(m)),
    new Date().toISOString().slice(0, 10)
  );
  if (!events.length) {
    console.error('✗ 解析不出任何場次（Wiki 頁面格式可能改了），不覆寫 dbl-events.json');
    process.exit(1);
  }
  const text = render(events);
  let old = '';
  try { old = fs.readFileSync(OUT, 'utf8'); } catch (e) { /* 沒有檔案就視為有變動 */ }
  if (old === text) {
    console.log(`✓ dbl-events.json 無變動（${events.length} 場）。`);
    return;
  }
  fs.writeFileSync(OUT, text, 'utf8');
  console.log(`＋ 已寫入 dbl-events.json：${events.length} 場（${events[0].start} ~ ${events[events.length - 1].end}）`);
}

module.exports = { parseBonusEvents, parseDates, parseKinds, findLstRefs, extractSection, selectEvents };
if (require.main === module) main();
