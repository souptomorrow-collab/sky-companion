/* app.js — 主程式：分頁、時鐘、倒數、各功能渲染與本機儲存 */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const pad = n => String(n).padStart(2, '0');
const TS_ANCHOR_DEFAULT = '2026-06-04'; // 已知某次復刻先祖到達日（週四）

/* 日曆加減天數（回傳 {y,mo,d}） */
function addDays(y, mo, d, n) {
  const dt = new Date(Date.UTC(y, mo - 1, d) + n * 86400000);
  return { y: dt.getUTCFullYear(), mo: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}
const dateKey = c => `${c.y}-${pad(c.mo)}-${pad(c.d)}`;

/* 官方中文名（純文字）：查翻譯表 window.SKYZH，查不到回 fb（預設退回英文原名）。 */
function zhName(en, fb) {
  if (en == null) return '';
  const zh = (typeof window !== 'undefined' && window.SKYZH && window.SKYZH[en]) || '';
  return zh || (fb != null ? fb : en);
}
/* 物品名（純文字）：有官方中文就用中文，否則英文原名 */
function itemZh(name) { return zhName(name); }
/* 名稱顯示：有中文只出中文（英文放 title，滑鼠停留可對照 Wiki）；查不到才出英文。回傳 HTML。 */
function nm(name) {
  if (name == null) return '';
  const zh = (typeof window !== 'undefined' && window.SKYZH && window.SKYZH[name]) || null;
  return zh ? `<span class="zh" title="${escapeHtml(name)}">${escapeHtml(zh)}</span>` : escapeHtml(name);
}

/* 圖片縮圖（點開燈箱）。wikia 圖用 no-referrer 避開防盜連；載入失敗自動隱藏。 */
function imgThumb(url, cap, cls) {
  if (!url) return '';
  return `<img class="wl-thumb ${cls || ''}" src="${escapeHtml(url)}" data-full="${escapeHtml(url)}" data-cap="${escapeHtml(cap || '')}" loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="${escapeHtml(cap || '照片')}" onerror="this.style.display='none'" />`;
}
function shardImg(loc) { return (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.shardImages && window.SKYDATA.shardImages[loc]) || ''; }
// 物品圖路徑 → 完整 wikia 網址（build 已去掉共同前綴）
function iconUrl(p) { return p ? (p.indexOf('http') === 0 ? p : 'https://static.wikia.nocookie.net/sky-children-of-the-light/images/' + p) : ''; }
// 兌換物品一列（小圖 + 名稱 + 類型 + 花費），先祖圖鑑與復刻先祖共用
function itemRowHTML(it) {
  const ic = iconUrl(it.icon), pv = iconUrl(it.prev) || ic;
  const fc = (typeof fmtCost === 'function') ? fmtCost : () => '';
  const img = ic ? `<img class="item-ic" src="${escapeHtml(ic)}"${pv ? ` data-full="${escapeHtml(pv)}" data-cap="${escapeHtml(itemZh(it.name))}"` : ''} loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" onerror="this.style.display='none'" />` : '';
  // 名稱本身就等於類型時（祝福以外的通用物品，如「翼之光」）不重複印類型
  const zhN = itemZh(it.name);
  const typ = (it.type && it.type !== zhN) ? ` <span class="muted">${escapeHtml(it.type)}</span>` : '';
  return `<div class="dex-item"><span class="di-name">${img}<span title="${escapeHtml(it.name)}">${escapeHtml(zhN)}</span>${typ}</span><span class="cost">${fc(it.cost)}</span></div>`;
}
// 世界地圖小圖 + 脈動紅點（pos=[lat,lng]）。整塊可點擊 → 開全螢幕可縮放地圖（含該地點實景照片）。
function posMiniMap(pos, cap, img) {
  if (!pos || pos.length < 2) return '';
  const x = pos[1], y = -pos[0]; // Leaflet CRS.Simple：x=lng, y=-lat
  return `<div class="shard-map mini-map" data-mappos="${pos[0]},${pos[1]}" data-mapcap="${escapeHtml(cap || '')}"${img ? ` data-mapimg="${escapeHtml(img)}"` : ''} role="button" tabindex="0" title="點擊放大查看">
    <img class="wl-map-bg" src="img/map.webp" alt="世界地圖" draggable="false" loading="lazy" />
    <svg class="wl-map-svg" viewBox="0 0 540 540" preserveAspectRatio="none" aria-label="位置">
      <circle cx="${x}" cy="${y}" r="8" fill="none" stroke="#ff5a5a" stroke-width="2"><animate attributeName="r" values="6;14;6" dur="1.5s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;.2;1" dur="1.5s" repeatCount="indefinite"/></circle>
      <circle cx="${x}" cy="${y}" r="4.5" fill="#ff5a5a" stroke="#fff" stroke-width="1.2"/>
    </svg>
    <span class="mini-map-hint">🔍 放大</span>
  </div>`;
}
function shardMiniMap(loc, cap) {
  const pos = (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.shardPos && window.SKYDATA.shardPos[loc]);
  if (!pos) return '';
  return posMiniMap(pos, cap || loc);
}
// 全螢幕可縮放地圖（重用 skyenc.js 的 setupMapZoom）。每次重建內容→不殘留舊監聽。含該地點實景照片。
function openMapZoom(pos, cap, img) {
  const lb = document.getElementById('map-lightbox');
  const host = document.getElementById('map-lightbox-host');
  if (!lb || !host || !pos) return;
  const x = pos[1], y = -pos[0];
  host.innerHTML = `${img ? `<img class="ml-photo" src="${escapeHtml(img)}" referrerpolicy="no-referrer" alt="${escapeHtml(cap || '地點照片')}" onerror="this.style.display='none'" />` : ''}
    <div class="wl-map-wrap">
    <div class="wl-zoom-ctrl"><button type="button" data-z="in" aria-label="放大">＋</button><button type="button" data-z="out" aria-label="縮小">－</button><button type="button" data-z="reset" aria-label="重設">⟲</button></div>
    <div class="wl-map">
      <img class="wl-map-bg" src="img/map.webp" alt="世界地圖" draggable="false" />
      <svg class="wl-map-svg" viewBox="0 0 540 540" preserveAspectRatio="none">
        <circle cx="${x}" cy="${y}" r="9" fill="none" stroke="#ff5a5a" stroke-width="2"><animate attributeName="r" values="7;17;7" dur="1.5s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;.2;1" dur="1.5s" repeatCount="indefinite"/></circle>
        <circle cx="${x}" cy="${y}" r="5" fill="#ff5a5a" stroke="#fff" stroke-width="1.3"/>
      </svg>
    </div></div>`;
  const cap2 = document.getElementById('map-lightbox-cap');
  if (cap2) cap2.textContent = cap || '';
  lb.classList.add('open');
  if (typeof setupMapZoom === 'function') setupMapZoom(host.querySelector('.wl-map-wrap'));
}
// 全螢幕可縮放看任意圖片（給大蠟路線圖等大圖用，可滾輪/雙指放大、拖曳平移）
function openImageZoom(url, cap) {
  const lb = document.getElementById('map-lightbox');
  const host = document.getElementById('map-lightbox-host');
  if (!lb || !host || !url) return;
  host.innerHTML = `<div class="wl-map-wrap wide">
    <div class="wl-zoom-ctrl"><button type="button" data-z="in" aria-label="放大">＋</button><button type="button" data-z="out" aria-label="縮小">－</button><button type="button" data-z="reset" aria-label="重設">⟲</button></div>
    <div class="wl-map"><img class="wl-map-bg" src="${escapeHtml(url)}" alt="${escapeHtml(cap || '')}" draggable="false" /></div>
  </div>`;
  const cap2 = document.getElementById('map-lightbox-cap');
  if (cap2) cap2.textContent = cap || '';
  lb.classList.add('open');
  if (typeof setupMapZoom === 'function') setupMapZoom(host.querySelector('.wl-map-wrap'));
}
// 依先祖名查所在地點 {realm,area,pos}（資料來自 skydata 的 spirits[].loc）
function spLoc(name) {
  const list = (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.spirits) || [];
  const s = list.find(x => x.name === name);
  return (s && s.loc) || null;
}
// 依先祖名查完整資料（含兌換物品 items / 總花費 totals）
function spiritByName(name) {
  const list = (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.spirits) || [];
  return list.find(x => x.name === name) || null;
}
// 復刻先祖花費警語：資料庫存的是「季節原價」，復刻時遊戲多改以普通蠟燭/愛心重新計價
const TS_COST_NOTE = '<p class="note" style="color:var(--ink-pink)">⚠️ 下列花費為該先祖「季節原價」（季節蠟燭🌙）。<b>復刻先祖實際多改以普通蠟燭🕯️＋愛心❤️重新計價</b>，項目與總額可能不同，請以遊戲內為準。</p>';
// 復刻先祖兌換內容（物品清單 + 總花費）。fmtCost/fmtTotals 由 skyenc.js 提供
const TS_REAL_NOTE = '<p class="note" style="color:var(--green)">✅ 以下為「實際復刻價」（普通蠟燭🕯️＋愛心❤️），已由遊戲內樹狀圖校正，可信。</p>';
const TS_EST_NOTE = '<p class="note" style="color:var(--ink)">🔶 以下為「Wiki 估算復刻價」：飾品價取自 Wiki，表情/祝福/愛心/翅膀節點以常見標準推估，<b>總額可能略有出入</b>。看到遊戲內樹狀圖歡迎丟給我校正成精準版，請以遊戲內為準。</p>';
// 取復刻花費資料：優先用「該場專屬樹」的實際復刻價(visit.items)；其次 ts-cost.json 手動覆寫；
// 都沒有才退回資料庫季節原價(season-original)。est=Wiki估算待校正。
function tsCostData(name, visit) {
  if (visit && visit.items && visit.items.length) return { items: visit.items, totals: visit.totals || {}, real: true, est: false };
  const tc = (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.tsCosts && window.SKYDATA.tsCosts[name]);
  if (tc && tc.items && tc.items.length) return { items: tc.items, totals: tc.totals || {}, real: true, est: !!tc.est };
  const sp = name ? spiritByName(name) : null;
  return { items: (sp && sp.items) || [], totals: (sp && sp.totals) || {}, real: false, est: false };
}
// 依資料狀態挑：警語、總花費標題
function tsCostMeta(d) {
  if (!d.real) return { note: TS_COST_NOTE, label: '季節原價總花費' };
  if (d.est) return { note: TS_EST_NOTE, label: '復刻估算總花費（待校正）' };
  return { note: TS_REAL_NOTE, label: '復刻實際總花費' };
}
function tsTreeHTML(name, visit) {
  const d = name ? tsCostData(name, visit) : null;
  if (!d || !d.items.length) return '';
  const ft = (typeof fmtTotals === 'function') ? fmtTotals : () => '';
  const legend = (typeof costLegendHTML === 'function') ? costLegendHTML() : '';
  const meta = tsCostMeta(d);
  return `<div class="kv"><span class="k">${meta.label}</span><span class="v">${ft(d.totals)}</span></div>
    <details class="wiki-card" style="margin-top:6px"><summary><b>🎁 兌換內容（${d.items.length} 項）· 點開</b></summary><div class="sp-body">${meta.note}${legend}${d.items.map(itemRowHTML).join('')}</div></details>`;
}
// 復刻先祖兌換內容（直接列出，給行事曆展開用，不再多一層收合）
function tsItemsInline(name, visit) {
  const d = name ? tsCostData(name, visit) : null;
  if (!d || !d.items.length) return '<p class="note">（此先祖無兌換資料）</p>';
  const ft = (typeof fmtTotals === 'function') ? fmtTotals : () => '';
  const legend = (typeof costLegendHTML === 'function') ? costLegendHTML() : '';
  const meta = tsCostMeta(d);
  return `<div class="kv"><span class="k">${meta.label}</span><span class="v">${ft(d.totals)}</span></div>${meta.note}${legend}<div class="dex-items">${d.items.map(itemRowHTML).join('')}</div>`;
}
// 地點文字（只出中文，查不到才退回英文）："暮土 · 寶礁"
function locText(loc) {
  if (!loc) return '';
  const zh = n => (typeof window !== 'undefined' && window.SKYZH && window.SKYZH[n]) || n;
  return [loc.realm && zh(loc.realm), loc.area && zh(loc.area)].filter(Boolean).join(' · ');
}

/* ---------- 定時蠟燭點：饅頭（雨林團圓飯）/ 海膽（聖島污染噴泉）----------
 * 兩者皆每 2 小時、於「太平洋偶數整點」的固定分鐘出現，持續約 10 分鐘。
 * 海膽：偶數整點 :05 噴發；饅頭：偶數整點 :35 出現。每天各 12 次。
 */
const WAX_EVENTS = [
  { key: 'urchin', name: '海膽', char: '膽', emoji: '🦔', color: '#a371ff', realm: 'Daylight Prairie', area: 'Sanctuary Islands', pos: [-352.25, 206.25], img: 'img/area/prairie-sanctuary.webp', minute: 5, dur: 10, note: '聖域群島受污染的間歇泉，燒掉噴出的污染物可得大量燭光' },
  { key: 'bun', name: '饅頭', char: '饅', emoji: '🥟', color: '#ff9d42', realm: 'Hidden Forest', area: 'Forest Clearing', pos: [-366.19, 117.44], img: 'img/area/forest-clearing.webp', minute: 35, dur: 10, note: '雨林「奶奶聚餐」長桌：先祖約 :30 現身、:35 開飯，建議提早到；點燃饅頭可得大量燭光' },
];
// 下一次出現（太平洋偶數整點的第 minute 分），逐一以 skyWallToDate 計算，DST 正確
function nextWaxTime(minute, now) {
  const p = skyParts(now);
  for (let day = 0; day < 2; day++) {
    const d = addDays(p.year, p.month, p.day, day);
    for (let h = 0; h < 24; h += 2) {
      const t = skyWallToDate(d.y, d.mo, d.d, h, minute, 0);
      if (t.getTime() > now.getTime()) return t;
    }
  }
  return null;
}
function waxEventsInfo(now) {
  return WAX_EVENTS.map(w => {
    const next = nextWaxTime(w.minute, now);
    const prev = next ? new Date(next.getTime() - 2 * 3600 * 1000) : null;
    const activeUntil = (prev && now.getTime() < prev.getTime() + w.dur * 60000) ? prev.getTime() + w.dur * 60000 : null;
    // 地點中文名每次由 SKYZH 查（zh.js 在 app.js 之前載入，更新譯名不必改這裡）
    return Object.assign({}, w, { next, activeUntil, realmZh: zhName(w.realm) + ' · ' + zhName(w.area) });
  });
}
// 總覽卡：饅頭/海膽 下次出現（台灣時間）+ 即時倒數
function waxSummaryHTML(now) {
  const list = waxEventsInfo(now);
  const rows = list.map(w => {
    const status = w.activeUntil
      ? `<span class="badge live">出現中</span> 結束 ${cd(w.activeUntil)}`
      : (w.next ? `<b>${fmtLocalTime(w.next)}</b> ${cd(w.next.getTime())}` : '—');
    return `<div class="kv"><span class="k">${w.emoji} ${w.name} <span class="muted">${w.realmZh}</span></span><span class="v">${status}</span></div>`;
  }).join('');
  return rows + `<p class="note">每 2 小時一次（台灣時間），持續約 10 分鐘，可得大量燭光。地圖分頁可看位置。</p>`;
}
// 今日跑圖建議（整合大蠟/任務/定時蠟燭/碎石/季節，順序為一般建議）
function dailyRouteHTML(now) {
  const p = skyParts(now);
  const wax = (typeof waxEventsInfo === 'function') ? waxEventsInfo(now) : [];
  const waxLine = wax.map(w => `${w.emoji}${w.name} ${w.activeUntil ? '出現中' : fmtLocalTime(w.next)}`).join('、');
  const s = SHARD.forDate(p.year, p.month, p.day);
  const shardLine = s.hasShard
    ? `${s.type === 'red' ? '🔴 紅石' : '⚫ 黑石'}　${s.realmZh} · ${s.location[1]}　首次 ${fmtLocalTime(s.eruptions[0].start)}（台灣）`
    : '今日無碎石';
  const cur = currentSeason(now);
  const li = h => `<li style="margin:5px 0">${h}</li>`;
  return `<ol style="padding-left:20px;margin:6px 0;font-size:13.5px;line-height:1.6">
    ${li('<b>趁「每日之光」收大蠟</b>：剛上線右上 3 個箭頭最多、鍛造最便宜，先清大蠟。經典路線 雲野 → 雨林（聖域群島地熱噴泉、奶奶）→ 當日加成國度。<a class="wiki-link" data-tab-link="map">看大蠟地圖↗</a>')}
    ${li('<b>每日任務 ×4</b>：照上方「📋 每日任務」的地點順路做（每個 1 根蠟燭，季節期間給季節蠟燭）。')}
    ${li(`<b>卡定時蠟燭</b>：${waxLine || '—'}（順路去燒，一次量大）。`)}
    ${li(`<b>碎石</b>：${shardLine}（紅石給昇華燭、較值得特地去）。`)}
    ${cur ? li('<b>季節任務</b>：做當季 4 個季節任務＋領「當日領域」的季節蠟燭叢（季末作廢，每天記得清）。') : ''}
    ${li('<b>暴風眼</b>（每週日重置）：把光獻給沉淪雕像換昇華燭。')}
  </ol>
  <p class="note">順序為一般建議、非最佳化路徑；實際依你的進度與當天任務調整。</p>`;
}
function tsImgOn(dateStr) {
  const list = (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.travelingSpirits) || [];
  for (const t of list) if (t.date === dateStr) return t.img || '';
  return '';
}

/* ---------- 重置時間 ---------- */
function nextDailyReset(now) {
  const p = skyParts(now);
  const t = addDays(p.year, p.month, p.day, 1);
  return skyWallToDate(t.y, t.mo, t.d, 0, 0, 0);
}
function nextWeeklyReset(now) { // 週日 00:00 太平洋
  const p = skyParts(now);
  const wd = skyWeekday(p.year, p.month, p.day);
  const add = wd === 0 ? 7 : (7 - wd);
  const t = addDays(p.year, p.month, p.day, add);
  return skyWallToDate(t.y, t.mo, t.d, 0, 0, 0);
}

/* ---------- 復刻先祖 ---------- */
function tsAnchor() {
  const raw = Store.get('ts_anchor', TS_ANCHOR_DEFAULT);
  const str = (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw)) ? raw : TS_ANCHOR_DEFAULT;
  const [y, mo, d] = str.split('-').map(Number);
  return { y, mo, d };
}
function tsArrival(k) {
  const a = tsAnchor();
  const cal = addDays(a.y, a.mo, a.d, 14 * k);
  const arrivalInst = skyWallToDate(cal.y, cal.mo, cal.d, 0, 0, 0);
  const dep = addDays(cal.y, cal.mo, cal.d, 4);
  const departInst = skyWallToDate(dep.y, dep.mo, dep.d, 0, 0, 0);
  return { k, cal, arrivalInst, departInst };
}
function tsCurrentK(now) {
  const a = tsAnchor();
  const anchorInst = skyWallToDate(a.y, a.mo, a.d, 0, 0, 0).getTime();
  let k = Math.floor((now.getTime() - anchorInst) / (14 * 86400000));
  for (let i = 0; i < 4; i++) { if (tsArrival(k + 1).arrivalInst.getTime() <= now.getTime()) k++; else break; }
  for (let i = 0; i < 4; i++) { if (tsArrival(k).arrivalInst.getTime() > now.getTime()) k--; else break; }
  return k;
}

/* ---------- 倒數 span ---------- */
function cd(targetMs, opts) {
  opts = opts || {};
  return `<span class="cd" data-target="${targetMs}"${opts.done ? ` data-done="${opts.done}"` : ''}>--:--:--</span>`;
}
function updateCountdowns(now) {
  $$('.cd[data-target]').forEach(el => {
    const diff = +el.dataset.target - now.getTime();
    if (diff <= 0) { el.textContent = el.dataset.done || '進行中'; el.classList.add('done'); }
    else { el.classList.remove('done'); el.textContent = fmtDuration(diff); }
  });
}

/* ---------- 時鐘 ---------- */
function updateClocks(now) {
  $('#clock-sky').textContent = now.toLocaleTimeString('en-GB', { timeZone: SKY_TZ, hour12: false });
  $('#clock-local').textContent = now.toLocaleTimeString('zh-TW', { hour12: false });
  const p = skyParts(now);
  $('#footer-date').textContent = `遊戲時間 ${p.year}/${pad(p.month)}/${pad(p.day)}（週${WD_ZH[skyWeekday(p.year, p.month, p.day)]}）`;
}

/* ---------- 渲染：總覽 ---------- */
function renderOverview(now) {
  // 重置
  const daily = nextDailyReset(now), weekly = nextWeeklyReset(now);
  $('#ov-resets .card-body').innerHTML =
    `<div class="kv"><span class="k">每日重置</span><span class="v big">${cd(daily.getTime())}</span></div>
     <div class="kv"><span class="k">週重置（週日）</span><span class="v">${cd(weekly.getTime())}</span></div>
     <p class="note">重置為每日 00:00 太平洋時間。</p>`;

  // 碎石
  const p = skyParts(now);
  const s = SHARD.forDate(p.year, p.month, p.day);
  $('#ov-shard .card-body').innerHTML = shardSummaryHTML(s, now);

  // 復刻先祖
  $('#ov-ts .card-body').innerHTML = tsSummaryHTML(now);

  // 季節
  $('#ov-season .card-body').innerHTML = seasonSummaryHTML(now);

  // 定時蠟燭（饅頭/海膽）
  const ow = $('#ov-wax .card-body'); if (ow) ow.innerHTML = waxSummaryHTML(now);

  // 今日跑圖建議
  const orb = $('#ov-route-body'); if (orb) orb.innerHTML = dailyRouteHTML(now);

  // 每日任務參考卡
  renderQuests(now);
}

// 每日任務即時中譯（標題為 SkyHelper 英文、每天變動）。先套「完整句型模板」讓語序自然，未命中再退回逐詞詞庫。
// 詞庫：地點/物件/顏色（給 qLoc 翻譯句中片段用；長詞先放）
const QUEST_VOCAB = [
  [/Vault of Knowledge/gi, '禁閣'], [/Daylight Prairie/gi, '雲野'], [/Hidden Forest/gi, '雨林'],
  [/Valley of Triumph/gi, '霞谷'], [/Golden Wasteland/gi, '暮土'], [/Isle of Dawn/gi, '晨島'],
  [/Eye of Eden/gi, '暴風眼'], [/Aviary Village/gi, '雲巢'],
  [/Ancestor['’]?s Table of Belonging/gi, '群擁季先祖長桌'], [/Table of Belonging/gi, '群擁季長桌'],
  [/Prairie Heights/gi, '雲野高地'], [/Sanctuary Islands?/gi, '聖域群島'], [/Butterfly Fields?/gi, '蝴蝶原野'],
  [/Bird['’]?s? Nest/gi, '浮石鳥巢'], [/Koi Pond/gi, '錦鯉池'], [/Vault Entrance/gi, '禁閣入口'],
  [/elevated clearing/gi, '樹林高處'], [/Forest Clearing/gi, '雨林空地'], [/(?:big )?Tree[- ]?house/gi, '大樹屋'],
  [/Social Space/gi, '社交空間'], [/Spirit Mantas?/gi, '蝠鱝精靈'], [/\bMantas?\b/gi, '蝠鱝'],
  [/Flight Guide/gi, '飛行季嚮導'],
  [/Purple Light/gi, '紫光'], [/Green Light/gi, '綠光'], [/Blue Light/gi, '藍光'], [/Red Light/gi, '紅光'],
  [/Yellow Light/gi, '黃光'], [/Orange Light/gi, '橙光'], [/White Light/gi, '白光'],
  [/\bPrairie\b/gi, '雲野'], [/\bForest\b/gi, '雨林'], [/\bValley\b/gi, '霞谷'],
  [/\bWasteland\b/gi, '暮土'], [/\bVault\b/gi, '禁閣'], [/\bIsle\b/gi, '晨島'],
  [/\bCrabs?\b/gi, '暗蟹'], [/\bRainbows?\b/gi, '彩虹'],
  [/\bcandles?\b/gi, '蠟燭'], [/\bdarkness\b/gi, '黑暗'], [/\bcave\b/gi, '洞穴'], [/\bshrine\b/gi, '神壇'],
  [/\bfriends?\b/gi, '朋友'], [/\bstrangers?\b/gi, '陌生人'], [/\bplayers?\b/gi, '玩家'], [/\bsomeone\b/gi, '某人'],
  [/\bTemple\b/gi, '神廟'], [/\bGuide\b/gi, '嚮導'], [/\bLight\b/gi, '光'],
  [/['’]s\b/g, ''], [/\b(?:the|a|an)\b/gi, ''],
];
// 翻譯句中地點/物件片段
function qLoc(s) {
  let out = (s || '').trim();
  // 先查 SKYZH（zh.js 的 449 筆官方對照，涵蓋區域名與先祖名）。QUEST_VOCAB 只是逐詞替換的
  // 粗略退路，碰到 Frozen Lake／Lower Valley Track／Bowing Medalist 這種專有名詞翻不出來。
  const zhOf = n => (typeof window !== 'undefined' && window.SKYZH && window.SKYZH[n]) || '';
  const bare = out.replace(/^(?:the|a|an)\s+/i, '').replace(/[.,;:!?]+$/, '').trim();
  const exact = zhOf(bare) || zhOf(out);
  if (exact) return exact;
  for (const [re, zh] of QUEST_VOCAB) out = out.replace(re, zh);
  // 只把「中文與中文之間」的空白拿掉（雲野 洞穴 → 雲野洞穴）。原本是無差別移除所有空白，
  // 導致沒翻到的英文專有名詞被黏成一團（Tumbling Troublemaker → TumblingTroublemaker）。
  out = out.replace(/\s+/g, ' ').trim().replace(/([㐀-鿿])\s+(?=[㐀-鿿])/g, '$1');
  return out || (s || '').trim();
}
// 完整句型模板（語序自然）
const QUEST_TEMPLATES = [
  [/^Daily Quest Guide/i, () => '每日任務總覽圖'],
  // 以下句型比照「遊戲內顯示的官方繁中任務名」寫，不要自己另創講法：
  // 玩家在遊戲裡看到什麼，網頁上就顯示什麼；而且攻略影片也是拿官方任務名當標題，
  // 這樣同一個字串既是畫面標題、也是命中率最高的搜尋關鍵字。
  //   在俯瞰冰封湖的位置冥想 ／ 沿著霞谷下層賽道捕捉四散的光 ／ 重溫鞠躬季軍在霞谷的記憶
  [/^Meditate overlooking (?:the )?(.+)$/i, m => '在俯瞰' + qLoc(m[1]) + '的位置冥想'],
  // 「海底」那條要排在一般的 wandering lights 之前，否則會被後者先吃掉而漏掉「海底」
  [/^Catch (?:the )?wandering lights? under the sea(?:\s+in\s+(?:the )?(.+))?$/i, m => (m[1] ? '在' + qLoc(m[1]) : '') + '海底捕捉四散的光'],
  [/^Admire (?:the )?Rainbow(?:\s+(?:in|at|near|from)\s+(?:the )?(.+))?$/i, m => (m[1] ? '在' + qLoc(m[1]) : '') + '欣賞彩虹'],
  [/^Pick up (?:a |an |the )?(.+)$/i, m => '抱起一隻' + qLoc(m[1])],
  [/^Relive Spirit Quest\s+(.+?)\s*[-–]\s*(.+)$/i, m => '重溫' + qLoc(m[2]) + '在' + qLoc(m[1]) + '的記憶'],
  [/^Reli(?:ev|v)e (.+?)['’]?s memory from (.+)$/i, m => '重溫' + qLoc(m[1]) + '在' + qLoc(m[2]) + '的記憶'],
  [/^Relive Spirit Quest\b.*?[-–]\s*(.+)$/i, m => '重溫' + qLoc(m[1]) + '的記憶'],
  [/^Visiting (?:the )?Social Light Area(?:\s*[-–]\s*(.+))?$/i, m => '造訪社交光區' + (m[1] ? '（' + qLoc(m[1]) + '）' : '')],
  [/^Catch (?:the )?wandering lights?\s+along\s+(?:the )?(.+)$/i, m => '沿著' + qLoc(m[1]) + '捕捉四散的光'],
  [/^Catch (?:the )?wandering lights?(?:\s+(?:around|at|in|near|on)\s+(?:the )?(.+))?$/i, m => (m[1] ? '在' + qLoc(m[1]) : '') + '捕捉四散的光'],
  [/^Fly with (?:many )?butterfl(?:y|ies)(?:\s+(?:in|at|near|through)\s+(?:the )?(.+))?$/i, m => (m[1] ? '在' + qLoc(m[1]) : '') + '與蝴蝶齊飛'],
  [/^Ride (?:a |an |the )?Manta(?: Quest)?(?:\s+(?:in|at|near)\s+(?:the )?(.+))?$/i, m => (m[1] ? '在' + qLoc(m[1]) : '') + '騎蝠鱝'],
  [/^Catch (?:the )?(\d+) lights?(?: in (.+))?$/i, m => (m[2] ? '在' + qLoc(m[2]) : '') + '接 ' + m[1] + ' 個光'],
  [/^Catch the lights?(?: in (.+))?$/i, m => (m[1] ? '在' + qLoc(m[1]) : '') + '接光'],
  [/^Collect (\d+) (\w+) lights?(?: in (.+))?$/i, m => (m[3] ? '在' + qLoc(m[3]) : '') + '收集 ' + m[1] + ' 個' + qLoc(m[2] + ' Light')],
  [/^Melt (\d+) darkness/i, m => '融化 ' + m[1] + ' 處黑暗'],
  [/^Light (\d+) candles?/i, m => '點亮 ' + m[1] + ' 根蠟燭'],
  [/^Forge (\d+) candles?/i, m => '鍛造 ' + m[1] + ' 根蠟燭'],
  [/^Reli(?:ev|v)e (?:a )?spirit['’]?s memory(?: in (.+))?$/i, m => (m[1] ? '在' + qLoc(m[1]) : '') + '喚回一位先祖的記憶'],
  [/^Tidy up (.+?)(?: in (.+))?$/i, m => '整理' + qLoc(m[1]) + (m[2] ? '（' + qLoc(m[2]) + '）' : '')],
  [/^Propose a kite design(?: in (.+))?$/i, m => (m[1] ? '在' + qLoc(m[1]) : '') + '設計風箏'],
  [/^Meditat(?:e|ion)\b.*?(?:overlooking|atop|at|in|by|near|on) (?:the )?(.+)$/i, m => '在' + qLoc(m[1]) + '冥想'],
  [/^Meet up with (.+?)(?: in (.+))?$/i, m => (m[2] ? '在' + qLoc(m[2]) : '') + '與' + qLoc(m[1]) + '會合'],
  [/^Read a book together with (.+)$/i, m => '與' + qLoc(m[1]) + '一起讀書'],
  [/^Make (\d+) (?:new )?friends?/i, m => '結交 ' + m[1] + ' 位新朋友'],
  [/^Bow to (.+)$/i, m => '向' + qLoc(m[1]) + '鞠躬'],
  [/^Wave (?:to|at) (.+)$/i, m => '向' + qLoc(m[1]) + '揮手'],
  [/^Pay (?:your )?respects?(?: at| to)? (.+)$/i, m => '在' + qLoc(m[1]) + '致敬'],
  [/^Practice with (.+)$/i, m => '與' + qLoc(m[1]) + '練習'],
];
function qZh(s) {
  // 先查官方繁中任務名（quests-zh.js 提供 window.questOfficialZh；沒載入或查不到就走下面的樣板翻譯）。
  // 先用原字串、再用剝掉影片後綴的字串各試一次，不依賴對方的正規化方式。
  const off = t => { try { return (typeof window !== 'undefined' && typeof window.questOfficialZh === 'function' && window.questOfficialZh(t)) || ''; } catch (e) { return ''; } };
  const raw = String(s || '').trim();
  const official = off(raw);
  if (official) return official;
  s = (s || '').replace(/\s*[-–]\s*video guide\s*$/i, '').replace(/\s*[-–]\s*$/i, '').trim();
  // SkyHelper 常包一層「<類型> Quest Guide <國度> - <區域>（真正的任務句）」。真正的任務在
  // 括號裡，不先剝掉的話模板會比對到外層，翻出「Meditation Quest 嚮導 霞谷 · Ice Rink」這種
  // 半英半中的結果。只在括號內容看起來是任務句（含任務動詞）時才取，避免誤吃 (IAP) 這類註記。
  // 再剝兩種前綴，否則後面的句型對不上：
  //   「Daily Quest Guide - Wave to a Friend」→「Wave to a Friend」
  //   「Days of Rainbow 2022 - Admire the Rainbow in...」→「Admire the Rainbow in...」
  s = s.replace(/^daily quest guide\s*[-–]\s*/i, '')
    .replace(/^days of [a-z' ]+?(?:\s+\d{4})?\s*[-–]\s*/i, '').trim();
  const par = s.match(/\(([^()]{6,})\)\s*$/);
  if (par && /\b(?:meditate|catch|collect|melt|light|forge|reliv|relieve|fly|ride|visit|meet|bow|wave|make|read|tidy|propose|practice|pay|sit|hug)\w*\b/i.test(par[1])) s = par[1].trim();
  const official2 = off(s);
  if (official2) return official2;
  // 樣板命中也要走最後的清理（單一出口）：樣板只翻得了句型，夾在裡面的專有名詞常翻不到，
  // 曾顯示「在Boneyard - Seek out Apologetic Lumberjack與躲貓貓拓荒者會合」。
  let out = null;
  for (const [re, fn] of QUEST_TEMPLATES) { const m = s.match(re); if (m) { out = fn(m); break; } }
  if (out === null) {
    out = s;
    for (const [re, zh] of QUEST_VOCAB) out = out.replace(re, zh);
    out = out.replace(/\bin\b/gi, '於').replace(/\bat\b/gi, '於');
    out = out.replace(/\s*[-–]\s*/g, ' · ').replace(/\s{2,}/g, ' ').trim();
  }
  return qTidy(out, raw);
}
// qZh 的最後一道清理：
//   ① 句中的先祖／國度／區域英文名換成中文。清單只取 SKYDATA 的先祖、國度、區域名再查 SKYZH，
//      不掃整份 SKYZH —— 裡面有 Come、Butterfly 這類表情名，會把一般英文字誤換。長的先比。
//   ② 常見填充詞換成中文或拿掉。
//   ③ 還剩連續 3 個以上英文字母，就改顯示不含英文的通用說法「任務種類（地點）」；種類也偵測不到就
//      「今日任務（名稱待對照）」。英文原標題照舊放在畫面的 title 屬性。
//   換進來的中文值可能本身帶英文（AURORA季），所以先用佔位符遮住，判斷完殘留才放回去。
const QUEST_FILLER = [
  [/\bdays of [a-z']+(?:\s+\d{4})?/gi, ''], [/\bdaily quests?\b/gi, ''], [/\bquests?\b/gi, ''], [/\bguides?\b/gi, ''],
  [/\blocations?\b/gi, ''], [/\bvideo\b/gi, ''], [/\bseek out\b/gi, '尋找'], [/\bmeet up with\b/gi, '會合'],
];
let _QNAME_LIST = null;
function questNameList() {
  if (_QNAME_LIST) return _QNAME_LIST;
  const S = (typeof window !== 'undefined' && window.SKYDATA) || null;
  const Z = (typeof window !== 'undefined' && window.SKYZH) || null;
  if (!S || !Z) return []; // 資料還沒載入：這次不換，也不快取
  const set = new Set();
  (S.spirits || []).forEach(sp => sp && set.add(sp.name));
  (S.realms || []).forEach(r => {
    set.add(r.name);
    (r.areas || []).forEach(a => set.add(a));
    (r.areaLocs || []).forEach(a => a && set.add(a.name));
  });
  Object.keys(QUEST_REALM_SHORT).forEach(k => set.add(QUEST_REALM_SHORT[k]));
  _QNAME_LIST = [...set].filter(n => n && typeof n === 'string' && Z[n] && Z[n] !== n)
    .sort((a, b) => b.length - a.length)
    .map(n => [new RegExp('\\b(?:the\\s+)?' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi'), Z[n]]);
  return _QNAME_LIST;
}
// 偵測不到種類時回 ''（questKindZh 則退回「每日任務」）
function questKindOf(en) {
  for (const [re, zh] of QUEST_KIND_ZH) if (re.test(en || '')) return zh;
  return '';
}
function questGenericZh(en) {
  const kind = questKindOf(en);
  if (!kind) return '今日任務（名稱待對照）';
  const a = detectQuestArea(en || '');
  let place = a ? questAreaLabel(a) : '';
  if (!place) { const r = detectQuestRealm(en || ''); if (r) place = zhName(r.name); }
  return kind + (place ? '（' + place + '）' : '');
}
function qTidy(out, en) {
  let s = String(out || '');
  if (!/[A-Za-z]/.test(s)) return s;
  const hold = [];
  for (const [re, zh] of questNameList()) s = s.replace(re, () => '\u0001' + (hold.push(zh) - 1) + '\u0002');
  for (const [re, zh] of QUEST_FILLER) s = s.replace(re, zh);
  s = s.replace(/\s{2,}/g, ' ').replace(/^[\s·,，:：\-–]+|[\s·,，:：\-–]+$/g, '').trim();
  if (!s || /[A-Za-z]{3,}/.test(s)) return questGenericZh(en);
  s = s.replace(/\u0001(\d+)\u0002/g, (_, i) => hold[+i]);
  return s.replace(/([㐀-鿿）」])\s+(?=[㐀-鿿（「])/g, '$1');
}

// 由任務英文標題偵測其所在「區域」(含世界座標+實景照)，用於顯示位置圖
let _AREA_IDX = null;
function areaIndex() {
  if (_AREA_IDX) return _AREA_IDX;
  _AREA_IDX = [];
  const S = (typeof window !== 'undefined' && window.SKYDATA) || {};
  (S.realms || []).forEach(r => (r.areaLocs || []).forEach(a => { if (a.pos) _AREA_IDX.push({ name: a.name, pos: a.pos, img: a.img, realm: r.name }); }));
  return _AREA_IDX;
}
const QUEST_AREA_ALIAS = [
  [/tree ?house/i, 'The Treehouse'], [/elevated clearing/i, 'Elevated Clearing'],
  [/prairie heights/i, 'Prairie Heights'], [/butterfly fields?/i, 'Butterfly Fields'],
  [/sanctuary islands?/i, 'Sanctuary Islands'], [/koi pond/i, 'Koi Pond'],
  [/table of belonging|ancestor.{0,3}s? table|belonging/i, 'Forest Clearing'],
  [/vault entrance/i, 'Vault Social Space'], [/wind paths?/i, 'The Wind Paths'],
  [/coliseum/i, 'The Coliseum'], [/citadel/i, 'The Citadel'], [/graveyard/i, 'The Graveyard'],
];
function detectQuestArea(en) {
  const idx = areaIndex();
  for (const [re, nm] of QUEST_AREA_ALIAS) { if (re.test(en)) { const a = idx.find(x => x.name === nm); if (a) return a; } }
  let best = null;
  idx.forEach(a => { const r = new RegExp('\\b' + a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i'); if (r.test(en) && (!best || a.name.length > best.name.length)) best = a; });
  return best;
}
function questAreaLabel(a) {
  return [zhName(a.realm), zhName(a.name)].filter(Boolean).join(' · ');
}
// 國度索引（座標取自 realmShapes，實景照取自 realms）
let _REALM_IDX = null;
function realmIndex() {
  if (_REALM_IDX) return _REALM_IDX;
  _REALM_IDX = {};
  const S = (typeof window !== 'undefined' && window.SKYDATA) || {};
  const sp = {}; (S.realmShapes || []).forEach(s => { if (s.pos) sp[s.name] = s.pos; });
  (S.realms || []).forEach(r => { _REALM_IDX[r.name] = { name: r.name, pos: sp[r.name] || null, img: r.img || '' }; });
  return _REALM_IDX;
}
const QUEST_REALM_SHORT = { Prairie: 'Daylight Prairie', Forest: 'Hidden Forest', Valley: 'Valley of Triumph', Wasteland: 'Golden Wasteland', Vault: 'Vault of Knowledge', Isle: 'Isle of Dawn', Eden: 'Eye of Eden', Aviary: 'Aviary Village' };
// 偵測任務所屬國度（明確國度名 → 簡稱 → 隱含地點），回 {name,pos,img} 或 null
function detectQuestRealm(en) {
  const ri = realmIndex();
  for (const k in ri) { if (new RegExp('\\b' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(en)) return ri[k]; }
  for (const w in QUEST_REALM_SHORT) { if (new RegExp('\\b' + w + '\\b', 'i').test(en)) return ri[QUEST_REALM_SHORT[w]]; }
  return null;
}
// 不限地點（社交/通用動作，所有區域皆可）的任務
const QUEST_ANYWHERE = /melt \d* ?darkness|light \d+ candles?|forge \d+ candles?|make \d+ (?:new )?friends?|bow (?:to|at)|wave (?:to|at)|give a hug|hug a|high[- ]?five|send (?:a )?gift|hold hands?/i;

// 任務類型 → 中文關鍵字（給 YouTube 搜尋用）。標題機翻後語序常亂，改用「偵測到的區域 ＋
// 這張表的類型詞」組查詢字串，結果穩定得多（例：光遇 霞谷 冰凍湖 冥想）。由上往下 first-match。
const QUEST_KIND_ZH = [
  [/meditat/i, '冥想'], [/relive|memory|memories/i, '重溫先祖回憶'],
  // 短標籤（給 QUEST_VIDEO 查表與影片標題用）。搜尋查詢另見 QUEST_QUERY_ZH —— 那裡要用
  // 含國度的官方任務全名，兩者用途不同不要混用。
  [/catch .*lights?|wandering lights?/i, '抓光'], [/collect \d+ \w+ lights?/i, '收集光芒'],
  [/melt .*darkness/i, '融化黑暗'], [/light \d+ candles?/i, '點蠟燭'], [/forge/i, '鍛造蠟燭'],
  [/social light|social space|social area/i, '社交光區'], [/butterfl/i, '蝴蝶'], [/\bmantas?\b/i, '蝠鱝'],
  [/kite/i, '風箏'], [/tidy up/i, '整理'], [/read a book/i, '讀書'], [/pay .*respects?/i, '致敬'],
  [/practice with/i, '練習'], [/meet up with/i, '會合'], [/make \d+ .*friends?/i, '交朋友'],
  [/bow (?:to|at)/i, '鞠躬'], [/wave (?:to|at)/i, '揮手'], [/high[- ]?five/i, '擊掌'],
  [/give a hug|hug a/i, '擁抱'], [/send (?:a )?gift/i, '送禮'], [/hold hands?/i, '牽手']
];
function questKindZh(en) {
  return questKindOf(en) || '每日任務';
}
// SkyHelper 沒附影片時的退路：組 YouTube 搜尋連結，保證每個任務都點得到教學。
// 中文優先（使用者偏好），另附英文查詢——英文頻道對冷門地點的覆蓋通常較完整。
// 搜尋查詢用「遊戲內的官方中文任務名」，而且要含國度的完整句。
// 每日任務攻略頻道是直接拿任務原名當影片標題（例：「Sky光遇-霞谷每日任務位置：抓住霞谷之光」），
// 所以查詢愈接近官方任務名命中率愈高。注意攻略『網站』與 YouTube 用詞不同 ——
// 百度經驗/9game 那類寫「追逐散落的星光」，YouTube 創作者寫「抓住霞谷之光」，
// 這裡的連結是打到 YouTube 搜尋，故一律以 YouTube 上的實際標題用詞為準。
// 值為 realmZh => 查詢片語；查不到對應就退回 questKindZh() 的短標籤。
function questQueryZh(en, realmZh) {
  // 用「翻譯後的任務名」當關鍵字，因為它帶著具體地點／對象（冰凍湖、霞谷下層賽道、
  // 鞠躬的獎牌得主）—— 這才和英文查詢直接帶完整標題對等。先前只用「國度＋動作」組通用句，
  // 會搜到同國度的『別的』任務：今天是 Lower Valley Track 的抓光，卻搜到另一個
  // 「抓住霞谷之光」。實測帶地點後第一筆就是該任務本身。
  const q0 = qZh(en) || '';
  const t = q0.replace(/^在/, '').replace(/[：:·・，,、（）()]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  // 通用說法（「今日任務（名稱待對照）」「抓光（雨林）」）不是任務名，拿去搜尋只會搜到別的任務
  const hasZh = /[㐀-鿿]/.test(t) && q0 !== questGenericZh(en);
  if (hasZh) return '光遇 ' + t;
  // 翻譯失敗（整串還是英文）才退回國度＋類型，至少不會拿英文去餵中文搜尋
  return ['光遇 每日任務', realmZh, questKindZh(en)].filter(Boolean).join(' ');
}
function questVideoSearch(en, realmZh) {
  const yt = q => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q);
  // 不要再無條件加「每日任務」：實測它會把通用的每日任務合輯拉到前面，反而擠掉
  // 針對這個任務的影片。地點夠具體時不需要這個限定詞。
  const zhQ = questQueryZh(en, realmZh);
  const enQ = 'Sky Children of the Light daily quest ' + (en || '').replace(/\s*[-–]\s*video guide\s*$/i, '').trim();
  return { zh: yt(zhQ), en: yt(enQ), zhQ: zhQ, enQ: enQ };
}
// 精選教學影片：任務類型 → 國度 → { id, segs }。
// segs 是「這支影片實際講到的點位」[英文關鍵字, 起始秒數]，由上往下 first-match。
//
// 重要：一支影片並不涵蓋該國度的所有點位 —— YÜI夢心 這系列每支只講 2 個冥想點，
// 而霞谷光是遊戲裡就有 5 個以上。所以比對必須落到「點位」這一層：對得上才嵌入並直接
// 跳到那一段，對不上就回傳 null 走搜尋退路。若只按國度比對，會把「在滑冰場冥想」
// 配到一支根本沒講滑冰場的影片，看起來有影片其實沒用。
//
// segs 的關鍵字取自各影片描述裡的英文章節名，那正好就是遊戲的官方英文任務名，
// 與 SkyHelper 傳來的標題同一套寫法，所以直接拿 en 比對即可。
// 影片 id 經 oEmbed 驗證可嵌入，並納入 check-health.cjs 每週複驗。
const QUEST_VIDEO = {
  '冥想': {
    '雲野': { id: '66zDeCbcHfY', segs: [[/bird\s?nest/i, 7], [/cave/i, 79]] },
    '雨林': { id: 'NrDRtc4rC8U', segs: [[/hollow tree/i, 44], [/clearing/i, 11]] },
    '霞谷': { id: 'Uny2nSeKaz4', segs: [[/citadel arch|arch/i, 9], [/citadel/i, 78]] },
    '暮土': { id: 'TBvSZsvGo14', segs: [[/broken temple/i, 8], [/graveyard/i, 49]] },
    '禁閣': { id: '6UQLlXCpEvQ', segs: [[/manta/i, 6], [/summit/i, 22]] }
  }
};
// 回 { id, start } 或 null（沒收錄這個點位 → 交給搜尋退路）
function questVideoOf(en, realmZh) {
  const byKind = QUEST_VIDEO[questKindZh(en)];
  if (!byKind) return null;
  const pick = v => {
    for (const [re, s] of v.segs) if (re.test(en || '')) return { id: v.id, start: s };
    return null;
  };
  // 有偵測到國度就只查那一支 —— 別的國度的影片再怎麼像也是錯的。
  if (realmZh && byKind[realmZh]) return pick(byKind[realmZh]);
  // 偵測不到國度時（有些任務標題不含國度，例如 Meditate in the broken temple）
  // 才全表掃描。段落關鍵字夠獨特，誤配風險低。
  if (!realmZh) { for (const k in byKind) { const r = pick(byKind[k]); if (r) return r; } }
  return null;
}

// SkyHelper 是把 Discord 頻道的每一則訊息當一筆任務回傳：同一個任務常出現兩次
// （先發純文字清單，之後再補帶圖／影片那則），標題差在 the／a／Quest／後綴說明，
// 直接列會變成 7 筆而不是每日應有的 4 個。正規化標題後合併。
function questKey(t) {
  return (t || '')
    .replace(/\s*[-–]\s*video guide\s*$/i, '') // 影片版的尾巴
    .split(/\s+[-–]\s+/)[0]                    // 砍掉「 - 補充說明／地點」
    .toLowerCase()
    .replace(/\b(?:a|an|the|quest)\b/g, ' ')   // 冠詞與 Quest 兩版不一致
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
// 「Daily Quest Guide」後面沒接東西，才是 SkyHelper 附的玩法圖解；接了內容
// （例：Daily Quest Guide - Wave to a Friend）其實是當天的真任務，前綴由 qZh 剝掉。
// 原本用 /daily quest guide/ 一律當圖解濾掉，會讓那一列真任務整個消失 —— 2026-10-23 就發生了。
function isGuideRow(q) { return /^daily quest guide\s*[-–]?\s*$/i.test(((q && q.title) || '').trim()); }
// 來源偶爾回傳錯誤佔位字串，不濾掉會把「[Quest Title Error]: Unknown」原樣顯示給使用者
function isBrokenRow(q) {
  const t = ((q && q.title) || '').trim();
  return /quest title error/i.test(t) || /^unknown$/i.test(t) || !t;
}
// 合併重複任務：標題取較短的（純文字版是任務原名，帶圖那則常黏著補充說明），
// 附件取聯集。回傳全新物件，不動到 questState.data，重繪多次結果一致。
function dedupeQuests(list) {
  const byKey = new Map(), order = [];
  for (const q of list) {
    const k = questKey(q.title);
    const m = byKey.get(k);
    if (!m) { byKey.set(k, { title: q.title, images: (q.images || []).slice() }); order.push(k); continue; }
    if ((q.title || '').length < (m.title || '').length) m.title = q.title;
    for (const im of (q.images || [])) {
      if (im && im.url && !m.images.some(x => x && x.url === im.url)) m.images.push(im);
    }
  }
  return order.map(k => byKey.get(k));
}

// 今日任務即時資料（來源：SkyHelper API，CORS 開放、每日重置後更新）
let questState = { day: null, loaded: false, loading: false, error: false, data: null };
let questsRetry = null; // 來源尚未發布當日任務時，定時自動重抓直到拿到當日資料
// 判斷抓回的資料是否為「當日」（last_updated 的太平洋日期 >= 今天）
function questsFresh(data, dk) {
  if (!data || !data.last_updated) return true; // 無時間戳就不重試，避免空轉
  try { const p = skyParts(new Date(data.last_updated)); return `${p.year}-${pad(p.month)}-${pad(p.day)}` >= dk; }
  catch (e) { return true; }
}
function scheduleQuestsRetry() {
  if (questsRetry) return;
  questsRetry = setTimeout(() => { questsRetry = null; questState.loaded = false; questState.data = null; renderQuests(new Date()); }, 5 * 60 * 1000);
}
function clearQuestsRetry() { if (questsRetry) { clearTimeout(questsRetry); questsRetry = null; } }
function fetchQuests(dk) {
  if (questState.loading) return;
  questState.loading = true; questState.error = false;
  // 加時間戳 + no-store，避免瀏覽器回傳快取舊資料（否則來源更新了也抓不到，看似「沒自動更新」）
  // signal：10 秒沒回應就中止，走 error + 5 分鐘重試流程，避免「載入中…」卡死
  fetch('https://api.skyhelper.xyz/update/quests?_=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined })
    .then(r => r.ok ? r.json() : Promise.reject(r.status))
    .then(d => { questState = { day: dk, loaded: true, loading: false, error: false, data: d }; renderQuests(new Date()); })
    .catch(() => { questState.loading = false; questState.error = true; renderQuests(new Date()); });
}
// 今日蠟燭位置（寶藏蠟燭/大蠟 + 季節蠟燭），資料同來自 SkyHelper（每日輪換）。一進該國度入口即可見。
// [標題裡出現的字, 完整英文國度名]；中文名一律由 SKYZH 查，不在這裡寫死
const REALM_MATCH = [
  ['Golden Wasteland', 'Golden Wasteland'], ['Valley of Triumph', 'Valley of Triumph'], ['Daylight Prairie', 'Daylight Prairie'],
  ['Hidden Forest', 'Hidden Forest'], ['Vault of Knowledge', 'Vault of Knowledge'], ['Isle of Dawn', 'Isle of Dawn'],
  ['Aviary Village', 'Aviary Village'], ['Eye of Eden', 'Eye of Eden'],
  ['Aviary', 'Aviary Village'], ['Prairie', 'Daylight Prairie'], ['Forest', 'Hidden Forest'], ['Valley', 'Valley of Triumph'],
  ['Wasteland', 'Golden Wasteland'], ['Vault', 'Vault of Knowledge'], ['Isle', 'Isle of Dawn']
];
function realmEnIn(str) { if (!str) return ''; for (const [k, en] of REALM_MATCH) { if (str.indexOf(k) >= 0) return en; } return ''; }
function realmZhIn(str) { const en = realmEnIn(str); return en ? zhName(en) : ''; }
function candleCard(label, emoji, obj) {
  if (!obj || !obj.title) return '';
  const realm = realmZhIn(obj.title);
  const en = realmEnIn(obj.title);
  const ri = en ? realmIndex()[en] : null;
  const rot = (obj.title.match(/Rotation\s*\d+/i) || [''])[0];
  const rotZh = rot ? '・第' + rot.replace(/Rotation\s*/i, '') + '輪' : '';
  const img = obj.images && obj.images[0] && obj.images[0].url;
  const pin = (ri && ri.pos) ? `<div class="shard-map-wrap"><p class="note" style="margin:0 0 4px">📍 在哪個國度：</p>${posMiniMap(ri.pos, realm, ri.img)}</div>` : '';
  const detail = img ? `<div class="shard-photo-wrap"><p class="note" style="margin:0 0 4px">🗺️ 國度內位置圖：</p>${imgThumb(img, label + ' ' + (realm || ''), 'shard-photo')}</div>` : '';
  const media = (pin || detail) ? `<div class="shard-media q-media" style="margin-top:6px">${pin}${detail}</div>` : '<p class="note">（來源暫無圖，請以遊戲內為準）</p>';
  return `<details class="q-loc"><summary>${emoji} ${escapeHtml(label)}：<b>${escapeHtml(realm || obj.title)}</b>${rotZh}　<span class="muted">· 看位置</span></summary>${media}</details>`;
}
function dailyCandlesHTML() {
  const d = questState.data; if (!d) return '';
  const t = candleCard('每日寶藏蠟燭（大蠟·輪換）', '🕯️', d.rotating_candles);
  const s = candleCard('季節蠟燭', '🌙', d.seasonal_candles);
  if (!t && !s) return '';
  // 雙倍活動期間根數會變（平常 4 → 8），寫死 4 會跟上方的雙倍橫幅互相矛盾
  const dbl = activeDoubleEvent(new Date());
  const cnt = (dbl && dbl.treasure)
    ? `平常共 4 根：該國度入口 1 根＋散落 3 根；<b>✨ 雙倍活動期間增為 ${dbl.treasure} 根</b>，至 ${dbl.end}（太平洋）`
    : '共 4 根：該國度入口 1 根＋散落 3 根';
  return `<div class="candle-today">${t}${s}<p class="note" style="margin:6px 0 0">這是<b>每日輪換</b>的寶藏蠟燭（${cnt}），每天換國度與位置。<br>另有 <b>35 根「永久」寶藏蠟燭</b>固定不變、每天都能撿，路線在「地圖」分頁的<b>永久寶藏蠟燭</b>。</p></div>`;
}
// 主畫面「今日蠟燭」卡內容（含載入/錯誤狀態）
function ovCandleHTML() {
  if (!questState.loaded || !questState.data) return questState.error ? '<p class="note">暫時無法取得（離線或來源失敗）</p>' : '<p class="muted">載入中…</p>';
  return dailyCandlesHTML() || '<p class="note">來源暫無今日蠟燭資料，請以遊戲內為準。</p>';
}
// 永久寶藏蠟燭（35 根固定路線，資料 window.PERM_CANDLES 來自 Wiki，靜態只渲染一次）
function renderPermCandles() {
  const box = $('#perm-candles-body'); if (!box || box.dataset.done) return;
  const data = (typeof window !== 'undefined' && window.PERM_CANDLES) || [];
  if (!data.length) { box.innerHTML = '<p class="note">永久蠟燭資料載入失敗，請重新整理。</p>'; return; }
  const ri = realmIndex();
  const got = (typeof collGot === 'function') ? collGot('perm_got') : {};
  let totG = 0, totN = 0;
  const realmsHtml = data.map(r => {
    const rl = ri[r.realm];
    const realmZhName = zhName(r.realm, r.realmZh);
    const pin = (rl && rl.pos) ? `<div class="shard-map-wrap"><p class="note" style="margin:0 0 4px">📍 ${escapeHtml(realmZhName)}在世界地圖：</p>${posMiniMap(rl.pos, realmZhName, rl.img)}</div>` : '';
    let rg = 0;
    const items = r.candles.map((c, i) => {
      const id = r.realm + '#' + i, on = !!got[id];
      if (on) { rg++; totG++; } totN++;
      return `<div class="perm-c coll-row${on ? ' got' : ''}">
        <div class="perm-c-h"><input type="checkbox" class="coll-check" data-coll="perm_got" data-id="${escapeHtml(id)}" ${on ? 'checked' : ''} aria-label="標記已撿" /> <span class="perm-c-n">${escapeHtml(c.n)}</span> <b title="${escapeHtml(c.area)}">${escapeHtml(zhName(c.area, c.areaZh))}</b></div>
        <p class="note" style="margin:2px 0 4px">${escapeHtml(c.descZh || c.desc)}</p>
        ${imgThumb(c.img, realmZhName + ' · ' + zhName(c.area, c.areaZh), 'shard-photo')}
      </div>`;
    }).join('');
    return `<details class="wiki-card" style="margin-bottom:8px"><summary><b title="${escapeHtml(r.realm)}">${escapeHtml(realmZhName)}</b> <span class="badge none coll-prog">${rg}/${r.candles.length}</span></summary>
      <div class="sp-body">${pin}<div class="perm-list">${items}</div></div></details>`;
  }).join('');
  box.innerHTML = `<p class="note">這 35 根<b>固定不變</b>、每天都能撿，是穩定刷燭光的路線（晨島最多 15 根；暮土沒有永久蠟燭）。打勾記錄已撿，已撿 <b data-colltotal="perm_got">${totG}/${totN}</b>。圖與位置取自 Sky Wiki。</p>${realmsHtml}`;
  box.dataset.done = '1';
  if (typeof bindCollChecks === 'function') bindCollChecks($('#perm-candles'));
}
// 雙倍燭光活動（不定期，官方公告制）。手動維護已知場次；日期為太平洋日，近年每場約兩週。
// 來源：官方月報 This Month in Sky ＋ Wiki「Double Currency Events」，兩邊對過才寫入。
// 注意 Wiki 常把結束日的星期寫錯（寫 Friday 實為 Thursday）、把 PDT 標成 UTC-8，以日期為準。
// 也別被沒寫年份的舊公告騙：官方 X 上「August 19 - September 1」那則是 2025 年發的。
// treasure：該場每日輪換寶藏蠟燭的根數（平常 4），給「今日蠟燭」卡顯示正確數量用。
const DOUBLE_EVENTS = [
  { start: '2025-12-31', end: '2026-01-15', treasure: 8, note: '雙倍寶藏燭光🕯️ ＋ 雙倍愛心❤️' },
  { start: '2026-02-27', end: '2026-03-12', treasure: 8, note: '雙倍季節蠟燭🌙 ＋ 雙倍寶藏蠟燭🕯️' },
  { start: '2026-06-19', end: '2026-07-02', treasure: 8, note: '雙倍季節蠟燭🌙（每日任務國度 8 束，平常 4）＋ 雙倍寶藏蠟燭🕯️（8 根，平常 4）' },
  { start: '2026-09-11', end: '2026-09-24', treasure: 8, note: '雙倍季節蠟燭🌙（每日任務國度 8 束，平常 4）＋ 雙倍寶藏蠟燭🕯️（8 根，平常 4）' }
];
/* 雙倍／染料加成活動的合併清單。
 * 主要來源是 SKYDATA.bonusEvents（排程每天讀 Wiki 的 dbl-events.json 自動產生）；
 * 上方手動清單 DOUBLE_EVENTS 當「覆寫／離線備援」：start 相同的場次以手動為準（整筆取代自動的，
 * 同一天有兩場自動資料時也會一起被取代），手動有而自動沒有的照樣保留。依 start 排序。
 */
function bonusNote(kinds, dyes) {
  const parts = [];
  if (kinds.indexOf('season') >= 0) parts.push('雙倍季節蠟燭🌙（每日任務國度 8 束，平常 4）');
  if (kinds.indexOf('treasure') >= 0) parts.push('雙倍寶藏蠟燭🕯️（8 根，平常 4）');
  if (kinds.indexOf('heart') >= 0) parts.push('雙倍愛心❤️（好友互送的愛心加倍；活動開始前送出的不算）');
  if (kinds.indexOf('dye') >= 0) {
    const zh = (dyes || []).map(d => DYE_ZH[String(d).toLowerCase()] || d);
    parts.push(zh.length ? `染料加成🎨（${zh.join('、')}色染料掉落增加）` : '染料加成🎨（染料掉落增加）');
  }
  return parts.join('＋');
}
function bonusEvents() {
  const S = (typeof window !== 'undefined' && window.SKYDATA) || {};
  const manual = DOUBLE_EVENTS.map(e => Object.assign({}, e));
  const manualStarts = new Set(manual.map(e => e.start));
  const auto = (S.bonusEvents || [])
    .filter(e => e && e.start && e.end && !manualStarts.has(e.start))
    .map(e => {
      const kinds = e.kinds || [], dyes = e.dyes || [];
      const o = { start: e.start, end: e.end, title: e.title || '', kinds, dyes, note: bonusNote(kinds, dyes) };
      if (kinds.indexOf('treasure') >= 0) o.treasure = 8;
      return o;
    });
  return auto.concat(manual).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}
// 今天（太平洋日期）落在 start～end 的全部加成場次（同一天可能不只一場）
function activeBonusEvents(now) {
  const p = skyParts(now), dk = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  return bonusEvents().filter(e => dk >= e.start && dk <= e.end);
}
// 進行中且有改變寶藏蠟燭數量（treasure）的那一場，給「今日蠟燭」卡用；沒有則 null
function activeDoubleEvent(now) {
  return activeBonusEvents(now).find(e => e.treasure) || null;
}
// 只有染料加成（沒有任何雙倍項目）的場次：手動清單沒有 kinds，一律視為雙倍活動
function isDyeOnly(e) {
  return !!(e.kinds && e.kinds.length && e.kinds.every(k => k === 'dye'));
}
/* ---------- 進行中／即將的活動 ----------
 * 資料來自 skydata 的 events（社群資料集，排程每天更新），所以官方公布新活動後會自動出現。
 * 只列「還沒結束」的場次：進行中標剩餘天數，未開始標倒數。
 * 季節不列在這裡——總覽已有專屬的「季節」卡，重複列只會洗版。
 */
function upcomingEvents(now) {
  const S = (typeof window !== 'undefined' && window.SKYDATA) || {};
  const p = skyParts(now);
  const today = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  const rows = [];
  (S.events || []).forEach(e => (e.instances || []).forEach(i => {
    if (i.date && i.end && i.end >= today) rows.push({ name: e.name, start: i.date, end: i.end, wiki: e.wiki });
  }));
  // 加成活動（雙倍／染料）：開始、結束日都相同且 title 與資料集活動同名（例如 Days of Giving）
  // 就把 note 附在那一列底下，不另起一列；否則自成一列
  bonusEvents().filter(b => b.end >= today).forEach(b => {
    const same = rows.find(r => !r.bonus && r.start === b.start && r.end === b.end && b.title && r.name === b.title);
    if (same) { same.note = same.note ? same.note + '；' + b.note : b.note; return; }
    rows.push({ name: isDyeOnly(b) ? '染料加成' : '雙倍活動', start: b.start, end: b.end, note: b.note, bonus: true });
  });
  return rows.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)).slice(0, 8);
}
// 兩個太平洋日期相差幾天
function daysBetween(a, b) {
  const n = s => { const x = s.split('-').map(Number); return Date.UTC(x[0], x[1] - 1, x[2]) / 86400000; };
  return n(b) - n(a);
}
function renderEvents(now) {
  const box = $('#ov-events .card-body');
  if (!box) return;
  const p = skyParts(now);
  const today = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  const rows = upcomingEvents(now);
  if (!rows.length) {
    box.innerHTML = '<p class="note">目前沒有進行中或已公布的活動。官方公布後會自動出現（資料每天更新）。</p>';
    return;
  }
  box.innerHTML = rows.map(r => {
    const live = r.start <= today;
    const badge = live ? '<span class="badge live">進行中</span>' : '<span class="badge black">即將</span>';
    const dLeft = daysBetween(today, r.end);
    const left = live ? (dLeft <= 0 ? '今天結束' : `還有 ${dLeft} 天`) : `${daysBetween(today, r.start)} 天後開始`;
    // 只出中文（查不到才出英文）；英文原名放 title，滑鼠停留可對照
    const link = r.wiki ? ` <a class="wiki-link" href="${escapeHtml(r.wiki)}" target="_blank" rel="noopener">↗</a>` : '';
    const title = `${nm(r.name)}${link}`;
    // 加成說明放在整列下方、佔滿寬度（塞在左欄會被右邊的日期擠成很窄的一條）
    const note = r.note ? `<div class="ev-note">${escapeHtml(r.note).split('＋').map(s => s.trim()).filter(Boolean).join('<br>')}</div>` : '';
    return `<div class="kv${r.note ? ' has-note' : ''}"><span class="k">${badge}<br>${title}</span>
      <span class="v ev-when">${r.start} ~ ${r.end}<br><span class="muted">${left}</span></span></div>${note}`;
  }).join('') + '<p class="note">日期為太平洋時間。資料來自社群資料集，官方公布新活動後會自動更新。</p>';
}

/* ---------- 彩染店（Dye Exchange Shop）每週輪換 ----------
 * 位於雲巢染色工坊樓上。3 輪循環，每週重置（週日 00:00 太平洋）換一輪。
 * 常見色＝紅/綠/藍，稀有色＝黃/青/紫，每週各取 2 種，組合固定如下。
 *
 * 錨點是實際觀測定出來的 —— Wiki 只寫了輪換規則，沒寫從哪一週起算：
 *   2026-10-18 那週：黃←4綠、紫←4紅、黑←3黃  → 符合第 2 輪
 *   2026-10-11 那週：紫←4紅、青←4藍、黑←3紫  → 符合第 1 輪
 * 兩次觀測相隔一週且各自吻合，故以 2026-10-11（週日）為第 1 輪起點。
 * 注意 10-11 那週正逢彩染活動（Radiance Event），店內商品加倍、混入其他顏色，
 * 但該輪應有的三項都在，不影響判讀。
 *
 * 規則來源：Sky Wiki「Aviary Village#Dye Exchange Shop」(CC BY-SA)
 */
const DYE_ANCHOR = '2026-10-11'; // 太平洋週日，第 1 輪起算
const DYE_ROTATION = [
  { common: ['red', 'blue'], rare: ['purple', 'cyan'] },
  { common: ['green', 'red'], rare: ['yellow', 'purple'] },
  { common: ['blue', 'green'], rare: ['cyan', 'yellow'] },
];
const DYE_ZH = { red: '紅', green: '綠', blue: '藍', yellow: '黃', cyan: '青', purple: '紫', black: '黑', white: '白' };
const DYE_HEX = { red: '#e0605e', green: '#6ec46e', blue: '#5a92e0', yellow: '#e6d257', cyan: '#57cfd0', purple: '#b56ee0', black: '#4a4a4a', white: '#f0f0f0' };
function dyeWeek(now) {
  const p = skyParts(now);
  const sun = addDays(p.year, p.month, p.day, -skyWeekday(p.year, p.month, p.day)); // 退到本週的週日
  const dnum = (y, mo, d) => Date.UTC(y, mo - 1, d) / 86400000;
  const a = DYE_ANCHOR.split('-').map(Number);
  const i = ((Math.floor((dnum(sun.y, sun.mo, sun.d) - dnum(a[0], a[1], a[2])) / 7) % 3) + 3) % 3;
  return { week: i + 1, total: DYE_ROTATION.length, common: DYE_ROTATION[i].common, rare: DYE_ROTATION[i].rare };
}
function dyeChip(c) {
  return `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;vertical-align:middle;`
    + `margin-right:3px;background:${DYE_HEX[c]};border:1px solid rgba(0,0,0,.25)"></span>${DYE_ZH[c]}`;
}
function renderDye(now) {
  const box = $('#ov-dye .card-body');
  if (!box) return;
  const w = dyeWeek(now);
  const deals = [
    ['3', dyeChip(w.rare[0]), '4 × ' + dyeChip(w.common[0])],
    ['3', dyeChip(w.rare[1]), '4 × ' + dyeChip(w.common[1])],
    ['1', dyeChip('black'), '3 × ' + dyeChip(w.rare[0])],
    ['1', dyeChip('white'), '3 × ' + dyeChip(w.rare[1])],
    ['—', dyeChip(w.common[0]), '1 🕯️'],
    ['—', dyeChip(w.common[1]), '1 🕯️'],
  ];
  // 常見／稀有的摘要不再放在「本週」那行：加起來太長會擠成一團，而且下方商品清單已經表達了
  box.innerHTML = `<div class="kv"><span class="k">本週</span><span class="v">第 ${w.week}／${w.total} 輪</span></div>
    <div class="kv"><span class="k">換下一輪</span><span class="v big">${cd(nextWeeklyReset(now).getTime())}</span></div>
    ${deals.map(d => `<div class="kv"><span class="k">${d[1]} ×1 <span class="muted fs-tag">週限 ${d[0]}</span></span><span class="v">${d[2]}</span></div>`).join('')}
    <p class="note">雲巢<b>染色工坊</b>樓上，每週日 00:00（太平洋）換一輪，3 輪循環。<b>彩染活動期間商品會加倍</b>並混入其他顏色，屆時以遊戲內為準。</p>`;
}

/* ---------- 築巢工坊家具輪換 ----------
 * 13 週固定循環、每週五 00:00 太平洋換一輪，所以跟碎石一樣可以直接算，不必每天抓資料。
 * 輪次公式與 Wiki 計算器一致。驗證：2026-10-23（週五）算出第 3 輪，與 Wiki 標的 (current) 相同；
 * 且 10-22(四)=第 2 輪、10-23(五)=第 3 輪，邊界落在週五，正確。
 */
function workshopWeek(now) {
  const rot = (typeof window !== 'undefined' && window.WORKSHOP_ROTATION) || [];
  if (!rot.length) return null;
  const p = skyParts(now);
  const today = Date.UTC(p.year, p.month - 1, p.day) / 86400000;
  const a = ((typeof window !== 'undefined' && window.WORKSHOP_ANCHOR) || '2024-04-12').split('-').map(Number);
  const anchor = Date.UTC(a[0], a[1] - 1, a[2]) / 86400000;
  const i = ((Math.floor((today - anchor) / 7) % rot.length) + rot.length) % rot.length;
  return { week: i + 1, total: rot.length, items: rot[i] };
}
// 下一次換輪：下一個太平洋週五 00:00（今天就是週五也算下週五，因為這輪已經開始了）
function nextWorkshopFlip(now) {
  const p = skyParts(now);
  const add = (5 - skyWeekday(p.year, p.month, p.day) + 7) % 7 || 7;
  const t = addDays(p.year, p.month, p.day, add);
  return skyWallToDate(t.y, t.mo, t.d, 0, 0, 0);
}
const WS_UNIT = { C: '🕯️', H: '❤️', AC: '🕊️' };
function renderWorkshop(now) {
  const box = $('#ov-workshop .card-body');
  if (!box) return;
  const w = workshopWeek(now);
  if (!w) { box.innerHTML = '<p class="note">家具輪換資料載入失敗，請重新整理。</p>'; return; }
  // 只出中文；英文原名放 title（滑鼠停留可對照）
  const rows = w.items.map(i =>
    `<div class="kv"><span class="k" title="${escapeHtml(i.n)}">${escapeHtml(i.zh)}</span>
      <span class="v">${i.c}${WS_UNIT[i.u] || i.u}${i.x > 1 ? ` <span class="muted">×${i.x}</span>` : ''}</span></div>`).join('');
  box.innerHTML = `<div class="kv"><span class="k">本週</span><span class="v">第 ${w.week}／${w.total} 輪　<span class="muted">${w.items.length} 件</span></span></div>
    <div class="kv"><span class="k">換下一輪</span><span class="v big">${cd(nextWorkshopFlip(now).getTime())}</span></div>
    ${rows}
    <p class="note">在雲巢的<b>築巢工坊</b>販售，每週五 00:00（太平洋）換一輪，13 輪循環。家具名稱為本站自譯。另有不輪換的常駐區。</p>`;
}

function doubleEventHTML(now) {
  const p = skyParts(now), dk = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  const all = bonusEvents();
  const active = all.filter(e => dk >= e.start && dk <= e.end);
  if (active.length) {
    const zhOf = t => (typeof window !== 'undefined' && window.SKYZH && window.SKYZH[t]) || '';
    return `<div class="dbl-banner on">` + active.map(e => {
      const zh = zhOf(e.title);
      const name = zh ? `（${escapeHtml(zh)}）` : '';
      // 一場一塊：標題＋截止日一行，加成項目一項一行（note 用「＋」串接，拆開才不會擠成一大段）
      const lines = escapeHtml(e.note || '').split('＋').map(s => s.trim()).filter(Boolean).join('<br>');
      return `<div class="dbl-row">✨ <b>${isDyeOnly(e) ? '染料加成活動進行中' : '雙倍活動進行中'}</b>${name} <span class="muted">· 至 ${escapeHtml(e.end)}（太平洋）</span><div class="dbl-note">${lines}</div></div>`;
    }).join('') + `</div>`;
  }
  const next = all.find(e => e.start > dk);
  const nextLine = next ? `下一場 <b>${next.start}</b>：${next.note}` : '目前查無已公告的下一場（不定期，無固定排程）。';
  return `<details class="dbl-banner"><summary>✨ 雙倍燭光活動：目前無進行中　<span class="muted">· 點看說明</span></summary>
    <div class="sp-body"><p class="note">「雙倍日」是官方<b>不定期公告</b>的活動（近年每場約兩週），會雙倍<b>季節蠟燭🌙／寶藏蠟燭🕯️／愛心❤️</b>其中幾項，常搭季節或特殊活動。${nextLine}<br>以官方公告為準：<a class="wiki-link" href="https://sky-children-of-the-light.fandom.com/wiki/Double_Currency_Events" target="_blank" rel="noopener">雙倍活動列表 ↗</a></p></div></details>`;
}
function renderQuests(now) {
  const box = $('#ov-quests .card-body');
  if (!box) return;
  const dq = (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.dailyQuests) || null;
  const p = skyParts(now);
  const dk = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  const daily = nextDailyReset(now);
  const localT = daily.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
  const resetLine = `<div class="kv"><span class="k">重置</span><span class="v">${cd(daily.getTime())} <span class="muted">· 太平洋 00:00（你的 ${localT}）</span></span></div>`;

  if (questState.loaded && questState.day !== dk) { questState.loaded = false; questState.data = null; } // 跨日重抓
  let questsHtml;
  if (questState.loaded && questState.data && Array.isArray(questState.data.quests)) {
    const qs = questState.data.quests.filter(q => q && ((q.images && q.images.length) || q.title));
    const upd = (questState.data.last_updated || '').slice(0, 10);
    const questRow = (q, i, withCheck, done) => {
      const en = (q.title || '').replace(/\s*[-–]\s*video guide\s*$/i, '').replace(/\s*[-–]\s*$/, '').trim();
      const zh = escapeHtml(qZh(en) || ('任務 ' + (i + 1)));
      // 任務附件可能同時有「圖片」與「影片」，分開取：圖當縮圖、影片內嵌播放器
      const urls = (q.images || []).map(im => im && im.url).filter(Boolean);
      const isVidUrl = u => /\.(mov|mp4|webm|m4v)(\?|$)/i.test(u);
      const vid = urls.find(isVidUrl);
      const pic = urls.find(u => !isVidUrl(u));
      // 由文字偵測地點 → 每項任務都標地點：明確區域 → 隱含國度 → 不限地點
      // 預設只顯示一行「📍 地點」，點開才看實景照＋地圖（避免卡片太長）
      const mediaBlock = (label, img, pos) => `<details class="q-loc"><summary>📍 ${escapeHtml(label)}　<span class="muted">· 看地點圖</span></summary>
          <div class="shard-media q-media">
            ${img ? `<div class="shard-photo-wrap">${imgThumb(img, label, 'shard-photo')}</div>` : ''}
            <div class="shard-map-wrap">${posMiniMap(pos, label, img)}</div>
          </div></details>`;
      const zhName = n => (typeof window !== 'undefined' && window.SKYZH && window.SKYZH[n]) || n;
      // realmZh 同時給精選影片查表與搜尋查詢用，兩者都只到「國度」這一層：
      // 精選影片本來就按國度收；搜尋則是因為區域名（冰凍湖、霞谷下層賽道）是本專案
      // 資料的用詞，社群影片標題不這樣寫，掛上去反而配不到。
      let locMedia = '', realmZh = '';
      const area = detectQuestArea(en);
      const realm = (area && area.pos) ? null : detectQuestRealm(en);
      if (area && area.pos) {
        locMedia = mediaBlock(questAreaLabel(area), area.img, area.pos);
        realmZh = zhName(area.realm);
      } else if (realm && realm.pos) {
        const rl = zhName(realm.name);
        locMedia = mediaBlock(rl, realm.img, realm.pos);
        realmZh = zhName(realm.name);
      } else if (QUEST_ANYWHERE.test(en)) {
        locMedia = `<p class="note" style="margin:2px 0 4px 28px">📍 不限地點（任何地方都可完成）</p>`;
      } else {
        locMedia = `<p class="note" style="margin:2px 0 4px 28px">📍 所有區域皆可（此任務不限定地點；如有攻略圖/影片可參考最省路線）</p>`;
      }
      // 影片攻略分三層，確保每個任務都有教學可看：
      // ① 來源有附影片 → 內嵌播放器（最貼題，就是今天這個任務的實拍）
      // ② 沒附但精選表有收該「國度×類型」→ 內嵌該支中文教學（涵蓋該國度所有點位）
      // ③ 都沒有 → YouTube 搜尋連結（中文＋英文）
      // 皆放收合內 + preload/lazy，未點開不耗流量。
      const sr = questVideoSearch(en, realmZh);
      const ytv = questVideoOf(en, realmZh);
      // 查詢字串放 title 屬性（滑過才看得到），不直接印在畫面上 —— 那是實作細節，
      // 印出來只會把這一列撐長變吵，對使用者沒幫助。
      const searchLine = `<a class="wiki-link" href="${escapeHtml(sr.zh)}" title="YouTube 搜尋：${escapeHtml(sr.zhQ)}" target="_blank" rel="noopener">中文搜尋↗</a>　<a class="wiki-link" href="${escapeHtml(sr.en)}" title="YouTube 英文搜尋：${escapeHtml(sr.enQ)}" target="_blank" rel="noopener">英文搜尋↗</a>`;
      let vidBlock;
      if (vid) {
        vidBlock = `<details class="q-loc q-vid"><summary>🎬 影片攻略　<span class="muted">· 點開直接看（免下載）</span></summary>
          <video class="q-video" controls preload="none" playsinline><source src="${escapeHtml(vid)}" /></video>
          <p class="note" style="margin:3px 0 0 0">無法播放（如 .mov 格式）？<a class="wiki-link" href="${escapeHtml(vid)}" target="_blank" rel="noopener">在新分頁開啟↗</a></p>
        </details>`;
      } else if (ytv) {
        // 已比對到這支影片裡確切講這個點位的段落，直接用 ?start= 跳過去
        const vt = escapeHtml(qZh(en) + ' · 教學');
        vidBlock = `<details class="q-loc q-vid"><summary>🎬 教學影片　<span class="muted">· 直接跳到這個點位（點開直接看）</span></summary>
          <div class="yt-wrap"><iframe src="https://www.youtube-nocookie.com/embed/${escapeHtml(ytv.id)}?start=${ytv.start}" title="${vt}" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
          <p class="note" style="margin:5px 0 0">已跳到影片中講這個點位的段落。<a class="wiki-link" href="https://www.youtube.com/watch?v=${escapeHtml(ytv.id)}&t=${ytv.start}s" target="_blank" rel="noopener">在 YouTube 開啟↗</a>　找更多：${searchLine}</p>
        </details>`;
      } else {
        vidBlock = `<p class="q-vid-line">🎬 <b>教學影片</b>：${searchLine}</p>`;
      }
      return `<div class="q-item">
        <div class="wl-row">
          ${withCheck ? `<input type="checkbox" class="q-check" data-q="${i}" ${done[i] ? 'checked' : ''} />` : ''}
          <span class="wl-info" title="${escapeHtml(en)}">${zh}${vid ? ` <span class="muted">🎬</span>` : ''}</span>
          ${pic ? `<img class="wl-thumb" src="${escapeHtml(pic)}" data-full="${escapeHtml(pic)}" data-cap="${zh}" loading="lazy" referrerpolicy="no-referrer" alt="任務攻略圖" onerror="this.style.display='none'" />` : ''}
        </div>
        ${locMedia}
        ${vidBlock}
      </div>`;
    };
    // 其他來源對照連結（SkyHelper 慢/不全時可一鍵去別家看）
    const altLinks = '<p class="note" style="margin-top:8px">其他來源對照：<a class="wiki-link" href="https://thatskyapplication.com/daily-guides" target="_blank" rel="noopener">That Sky App ↗</a>　<a class="wiki-link" href="https://sky.dominicwild.com/" target="_blank" rel="noopener">dominicwild ↗</a>　<a class="wiki-link" href="https://sky-children-of-the-light.fandom.com/wiki/Quests" target="_blank" rel="noopener">Wiki ↗</a></p>';
    if (questsFresh(questState.data, dk)) {
      // 「Daily Quest Guide」是 SkyHelper 附的「玩法圖解」(教某類任務怎麼做)，不一定是 4 任務總覽，
      // 也不保證完整 → 老實標成「任務圖解」，不宣稱完整。實際任務以文字列 + 遊戲內為準。
      const guideImg = (qs.find(q => isGuideRow(q) && q.images && q.images[0] && q.images[0].url) || {}).images;
      const tasks = dedupeQuests(qs.filter(q => !isGuideRow(q) && !isBrokenRow(q)));
      if (tasks.length >= 4) clearQuestsRetry(); else scheduleQuestsRetry(); // 不足 4 個＝來源還在補，續抓
      const done = Store.get('quests_' + dk, {});
      const cnt = tasks.filter((q, i) => done[i]).length;
      const rows = tasks.map((q, i) => questRow(q, i, true, done)).join('');
      const gUrl = guideImg && guideImg[0] && guideImg[0].url;
      const guideHtml = gUrl ? `<p class="note" style="margin:8px 0 4px">📋 任務玩法圖解（SkyHelper 提供，點看大圖）</p><img class="wl-thumb shard-photo" src="${escapeHtml(gUrl)}" data-full="${escapeHtml(gUrl)}" data-cap="任務玩法圖解" loading="lazy" referrerpolicy="no-referrer" alt="任務玩法圖解" onerror="this.style.display='none'" />` : '';
      const partial = tasks.length < 4 ? `<p class="note">ℹ️ SkyHelper 今日只收錄到 ${tasks.length} 個任務（完整有 4 個），第 ${tasks.length + 1}~4 個它還沒補。<b>完整當日任務請以遊戲內（遇境的返回神像／地圖神像黃色圖示）為準</b>，或點下方其他來源對照。頁面會自動補抓。</p>` : '';
      // 收錄不足 4 個的說明只在下方 partial 那條講一次就好，標題不再重複掛
      questsHtml = `<div class="q-prog">📝 今日任務 ${cnt}/${tasks.length}　<span class="muted">更新 ${escapeHtml(upd)}</span></div>${rows}${partial}${guideHtml}${altLinks}`;
    } else {
      scheduleQuestsRetry(); // 來源還沒發布今日任務，定時自動重抓，發布後自動換上
      const prev = qs.map((q, i) => questRow(q, i, false)).join('');
      questsHtml = `<p class="note">⏳ 今日（${dk}）任務尚未由來源（SkyHelper）發布（剛過重置）。每 5 分鐘自動重抓，發布後會自動顯示，<b>不用手動刷新</b>。可先到其他來源看：</p>${altLinks}
        <details><summary class="muted" style="cursor:pointer">上一日任務（更新 ${escapeHtml(upd)}，僅供參考）</summary><div style="margin-top:6px">${prev}</div></details>`;
    }
  } else if (questState.error) {
    questsHtml = `<p class="note">⚠️ 暫時無法取得今日任務（離線或來源連線失敗）。可改用 <a class="wiki-link" href="https://sky.dominicwild.com/" target="_blank" rel="noopener">社群追蹤器 ↗</a>。</p>`;
  } else {
    questsHtml = `<p class="muted">載入今日任務中…</p>`;
    fetchQuests(dk);
  }

  const claimHtml = dq ? dq.claim.map(c =>
    `<div class="q-claim"><img class="wl-thumb" src="${escapeHtml(c.img)}" data-full="${escapeHtml(c.img)}" data-cap="${escapeHtml(c.place + '：' + c.desc)}" loading="lazy" alt="${escapeHtml(c.place)}" onerror="this.style.display='none'" /><div><b>${escapeHtml(c.place)}</b><br><span class="muted">${escapeHtml(c.desc)}</span></div></div>`).join('') : '';

  box.innerHTML = resetLine + questsHtml +
    `<p class="note">領取地點（固定）：</p><div class="q-claims">${claimHtml}</div>` +
    `<p class="note">今日任務來源：SkyHelper（每日重置後更新）；點任務圖看大圖。</p>`;

  // 主畫面：雙倍活動橫幅 + 今日蠟燭卡（資料同一份 questState，故在此一併更新）
  const dbl = $('#ov-double'); if (dbl) dbl.innerHTML = doubleEventHTML(now);
  const cb = $('#ov-candle .card-body'); if (cb) cb.innerHTML = ovCandleHTML();

  $$('#ov-quests input[data-q]').forEach(inp => inp.addEventListener('change', () => {
    const d = Store.get('quests_' + dk, {}); d[inp.dataset.q] = inp.checked; Store.set('quests_' + dk, d);
    const prog = $('#ov-quests .q-prog'); const all = $$('#ov-quests input[data-q]');
    if (prog) prog.innerHTML = prog.innerHTML.replace(/\d+\/\d+/, all.filter(x => x.checked).length + '/' + all.length);
  }));
}

function shardSummaryHTML(s, now) {
  if (!s.hasShard) return `<span class="badge none">今日無碎石</span><p class="note">${s.time} 場次逢週${WD_ZH[s.weekday]}不掉落。</p>`;
  const typeBadge = s.type === 'red' ? `<span class="badge red">紅石</span>` : `<span class="badge black">黑石</span>`;
  const next = s.eruptions.find(e => now.getTime() < e.end.getTime());
  let cdHtml;
  if (!next) cdHtml = `<span class="muted">今日場次已全部結束</span>`;
  else if (now.getTime() < next.start.getTime()) cdHtml = `下次出現 ${cd(next.start.getTime())}`;
  else cdHtml = `進行中，結束於 ${cd(next.end.getTime())}`;
  const loc = s.location[0], cap = s.realmZh + ' · ' + s.location[1];
  const photo = (typeof shardImg === 'function') ? shardImg(loc) : '';
  const mini = (typeof shardMiniMap === 'function') ? shardMiniMap(loc, cap) : '';
  const media = (photo || mini) ? `<details class="q-loc"><summary>📍 <span title="${escapeHtml(loc)}">${escapeHtml(s.location[1])}</span> 在哪　<span class="muted">· 看位置圖／地圖</span></summary>
    <div class="shard-media q-media" style="margin-top:6px">
      ${photo ? `<div class="shard-photo-wrap">${imgThumb(photo, cap, 'shard-photo')}</div>` : ''}
      ${mini ? `<div class="shard-map-wrap">${mini}</div>` : ''}
    </div></details>` : '';
  return `${typeBadge} ${s.realmZh} · ${s.location[1]}
    <div class="kv"><span class="k">地圖</span><span class="v" title="${escapeHtml(s.location[0])}">${s.location[1]}</span></div>
    <div class="kv"><span class="k">狀態</span><span class="v">${cdHtml}</span></div>${media}`;
}

function tsSummaryHTML(now) {
  const cur = tsArrival(tsCurrentK(now));
  const logged = Store.get('ts_log', {})[dateKey(cur.cal)];
  if (now.getTime() < cur.departInst.getTime()) {
    return `<span class="badge live">先祖在場中</span> ${logged ? '· ' + escapeHtml(logged) : ''}
      <div class="kv"><span class="k">離開倒數</span><span class="v big">${cd(cur.departInst.getTime())}</span></div>`;
  }
  const next = tsArrival(cur.k + 1);
  return `<div class="kv"><span class="k">下次到達</span><span class="v">${dateKey(next.cal)}（週${WD_ZH[skyWeekday(next.cal.y, next.cal.mo, next.cal.d)]}）</span></div>
    <div class="kv"><span class="k">倒數</span><span class="v big">${cd(next.arrivalInst.getTime())}</span></div>`;
}

/* 由 skydata 自動偵測「今天正在進行」的季節（依日期）。使用者手動設定的優先。 */
function currentSeason(now) {
  const list = (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.seasons) || [];
  const p = skyParts(now);
  const today = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  return list.find(s => s.start && s.end && s.start <= today && today <= s.end) || null;
}
function seasonSummaryHTML(now) {
  const cur = currentSeason(now);
  const userEnd = Store.get('season_end', '');
  const name = Store.get('season_name', '') || (cur ? zhName(cur.short, zhName(cur.name, cur.short)) : '');
  const end = userEnd || (cur ? cur.end : '');
  const auto = !userEnd && cur;
  if (!end) return `<p class="muted">目前無進行中的季節。</p><p class="note">新季節開始後會自動顯示；也可到「蠟燭預算」分頁手動設定。</p>`;
  const [y, mo, d] = end.split('-').map(Number);
  const endInst = skyWallToDate(y, mo, d, 23, 59, 59);
  const p = skyParts(now);
  const diff = Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(p.year, p.month - 1, p.day)) / 86400000);
  const daysLeft = Math.max(0, diff + 1); // 結束日當天 23:59:59 前仍可賺，故含結束日
  return `<div class="kv"><span class="k">${name ? escapeHtml(name) : '本季'}${auto ? ' <span class="muted">(自動)</span>' : ''}</span><span class="v">${end} 結束</span></div>
    <div class="kv"><span class="k">剩餘天數</span><span class="v big">${daysLeft} 天</span></div>
    <p class="note">結束倒數：${cd(endInst.getTime(), { done: '已結束' })}</p>`;
}

/* ---------- 渲染：碎石 ---------- */
function renderShards(now) {
  const p = skyParts(now);
  const s = SHARD.forDate(p.year, p.month, p.day);
  $('#shard-today .card-body').innerHTML = shardDetailHTML(s, now);

  let rows = '';
  for (let i = 1; i <= 7; i++) {
    const c = addDays(p.year, p.month, p.day, i);
    const sd = SHARD.forDate(c.y, c.mo, c.d);
    const wd = WD_ZH[sd.weekday];
    if (!sd.hasShard) {
      rows += `<div class="shard-day"><span class="d-date">${pad(c.mo)}/${pad(c.d)} 週${wd}</span><span class="d-loc"><span class="badge none">無碎石</span></span></div>`;
    } else {
      const badge = sd.type === 'red' ? `<span class="badge red">紅</span>` : `<span class="badge black">黑</span>`;
      const lname = sd.realmZh + ' · ' + sd.location[1];
      rows += `<details class="shard-day-x"><summary class="shard-day">
        <span class="d-date">${pad(c.mo)}/${pad(c.d)} 週${wd}</span>
        <span class="d-loc">${badge} ${lname}</span>
        <span class="muted" title="遊戲時間 ${fmtSkyTime(sd.eruptions[0].start)}（太平洋）">${fmtLocalTime(sd.eruptions[0].start)}</span></summary>
        <div class="shard-media" style="padding:8px 4px 2px">
          <div class="shard-photo-wrap">${imgThumb(shardImg(sd.location[0]), lname, 'shard-photo')}</div>
          <div class="shard-map-wrap"><p class="note" style="margin:0 0 4px">📍 確切位置：</p>${shardMiniMap(sd.location[0], lname)}</div>
        </div></details>`;
    }
  }
  $('#shard-upcoming').innerHTML = rows;
}

function shardDetailHTML(s, now) {
  const wd = WD_ZH[s.weekday];
  if (!s.hasShard) {
    return `<span class="badge none">今日無碎石</span>
      <p class="note">${s.time} 場次每逢「${s.time === '1:50' ? '六、日' : s.time === '2:10' ? '日、一' : s.time === '7:40' ? '一、二' : s.time === '2:20' ? '二、三' : '三、四'}」不掉落，今天是週${wd}。</p>`;
  }
  const badge = s.type === 'red' ? `<span class="badge red">紅石</span>` : `<span class="badge black">黑石</span>`;
  let eruptHTML = '';
  s.eruptions.forEach((e, i) => {
    const isNext = now.getTime() < e.end.getTime() && (i === 0 || now.getTime() >= s.eruptions[i - 1].end.getTime());
    let status;
    if (now.getTime() < e.start.getTime()) status = `出現 ${cd(e.start.getTime())}`;
    else if (now.getTime() < e.end.getTime()) status = `進行中 · 結束 ${cd(e.end.getTime())}`;
    else status = `<span class="muted">已結束</span>`;
    eruptHTML += `<div class="eruption${isNext ? ' next' : ''}">
      <span class="when">第 ${i + 1} 場　<b>${fmtLocal(e.start)}</b>（台灣）　<span class="muted">· 遊戲時間 ${fmtSkyTime(e.start)}</span></span>
      <span>${status}</span></div>`;
  });
  return `${badge}
    <div class="shard-media">
      <div class="shard-photo-wrap">${imgThumb(shardImg(s.location[0]), s.realmZh + ' · ' + s.location[1], 'shard-photo')}</div>
      <div class="shard-map-wrap"><p class="note" style="margin:0 0 4px">📍 確切位置：</p>${shardMiniMap(s.location[0], s.realmZh + ' · ' + s.location[1])}</div>
    </div>
    <div class="kv"><span class="k">區域</span><span class="v">${s.realmZh}</span></div>
    <div class="kv"><span class="k">地圖</span><span class="v" title="${escapeHtml(s.location[0])}">${s.location[1]}</span></div>
    <div class="kv"><span class="k">首次出現</span><span class="v">${s.time}（每 ${s.type === 'red' ? 6 : 8} 小時，共 3 場）</span></div>
    <p class="note">「出現」是閘門出現時間，落地約在其後 8 分 40 秒，持續約 4 小時。</p>
    ${eruptHTML}`;
}

/* ---------- 渲染：復刻先祖 ---------- */
// 由 skydata 的真實復刻歷史，查某到達日實際來的先祖（未公布則回 null）
function tsSpiritOn(dateStr) {
  const list = (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.travelingSpirits) || [];
  for (const t of list) if (t.date === dateStr) return t.spirit;
  return null;
}
// 取某到達日的完整復刻場次（含該場專屬樹的實際復刻價 items/totals）
function tsVisitOn(dateStr) {
  const list = (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.travelingSpirits) || [];
  for (const t of list) if (t.date === dateStr) return t;
  return null;
}
function renderSpirits(now) {
  // 狀態
  const cur = tsArrival(tsCurrentK(now));
  let statusHTML;
  if (now.getTime() < cur.departInst.getTime()) {
    const who = tsSpiritOn(dateKey(cur.cal));
    const visit = tsVisitOn(dateKey(cur.cal));
    const loc = who ? spLoc(who) : null;
    statusHTML = `<span class="badge live">先祖在場中</span> ${who ? '· ' + nm(who) : ''}
      ${who ? `<div class="ts-portrait-wrap">${imgThumb(tsImgOn(dateKey(cur.cal)), zhName(who), 'shard-photo')}</div>` : ''}
      <div class="kv"><span class="k">本次到達</span><span class="v">${dateKey(cur.cal)}（週${WD_ZH[skyWeekday(cur.cal.y, cur.cal.mo, cur.cal.d)]}）</span></div>
      <div class="kv"><span class="k">離開倒數</span><span class="v big">${cd(cur.departInst.getTime())}</span></div>
      ${loc && loc.pos ? `<div class="kv"><span class="k">原所在</span><span class="v">${escapeHtml(locText(loc))}</span></div>
        <p class="note" style="margin:6px 0 4px">📍 此先祖原本所在地點（復刻先祖本身每場都在固定的「復刻先祖」傳送點現身；點照片看大圖、點地圖可放大）：</p>
        <div class="shard-media">
          ${loc.img ? `<div class="shard-photo-wrap">${imgThumb(loc.img, locText(loc), 'shard-photo')}</div>` : ''}
          <div class="shard-map-wrap">${posMiniMap(loc.pos, locText(loc), loc.img)}</div>
        </div>` : ''}
      ${tsTreeHTML(who, visit)}`;
  } else {
    const next = tsArrival(cur.k + 1);
    const who = tsSpiritOn(dateKey(next.cal));
    statusHTML = `<div class="kv"><span class="k">下次到達</span><span class="v">${dateKey(next.cal)}（週${WD_ZH[skyWeekday(next.cal.y, next.cal.mo, next.cal.d)]}）</span></div>
      ${who ? `<div class="kv"><span class="k">先祖</span><span class="v">${nm(who)}</span></div>` : ''}
      <div class="kv"><span class="k">到達倒數</span><span class="v big">${cd(next.arrivalInst.getTime())}</span></div>`;
  }
  $('#ts-status .card-body').innerHTML = statusHTML;

  renderTsCalendar(now, cur);
  renderSpecialVisits(now);
}

// 行事曆：直接走 skydata 的場次資料（新→舊），列出全部歷史。
//
// 為什麼不沿用 14 天循環往回推：早期場次並不都落在網格上 —— 174 筆裡有 3 筆週五、1 筆週二，
// 且有 8 筆偏離 14 天網格（最早一筆 2020-01-31 是週五）。用循環推算，那些場次會查不到先祖、
// 變成「待官方公布」。資料本身每筆都自帶 date，直接用它才正確。
//
// 未來只補「下一場」一列：官方都在到達前幾天才公布，再往後排都是空白列，沒有資訊量。
const TS_CAL_RECENT = 10; // 直接展開顯示的列數，其餘收進「更早的場次」
function renderTsCalendar(now, cur) {
  const el = $('#ts-list');
  if (!el) return;
  const all = (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.travelingSpirits) || [];
  const p = skyParts(now);
  const today = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  // 待公布的列要同時涵蓋「這一場」與「下一場」。只補下一場的話，當某場已經到達、官方卻還沒
  // 公布先祖時，畫面上會完全看不到正在場上的那一場。通常兩者只有下一場未公布，故多半仍是 1 列。
  const known = new Set(all.map(t => t.date));
  const pending = [dateKey(cur.cal), dateKey(tsArrival(cur.k + 1).cal)].filter(d => !known.has(d));

  // renderSpirits 由 tick() 每秒呼叫。沒有這道 guard，176 列會每秒重建一次，
  // 使用者展開的那列也會跟著被關掉。狀態（在場/已過）只在太平洋午夜變動，
  // 所以用「日期＋資料筆數＋待公布場次」當 key 就足以涵蓋所有會改變畫面的因素。
  const key = today + '|' + all.length + '|' + pending.join(',');
  if (el.dataset.calKey === key) return;
  el.dataset.calKey = key;

  const row = date => {
    const [y, mo, d] = date.split('-').map(Number);
    const dep = addDays(y, mo, d, 3); // 週日離開
    const depKey = `${dep.y}-${pad(dep.mo)}-${pad(dep.d)}`;
    const span = `${date} ~ ${pad(dep.mo)}/${pad(dep.d)}`;
    const badge = today >= depKey ? '<span class="badge none">已過</span>'
      : today >= date ? '<span class="badge live">在場</span>'
        : '<span class="badge black">即將</span>';
    const who = tsSpiritOn(date);
    if (!who) {
      return `<div class="shard-day">
        <span class="d-date">${span}</span>
        <span class="d-loc">${badge} <span class="muted">（待官方公布）</span></span></div>`;
    }
    // 兌換內容不在這裡產生：176 列 × 約 10 項會做出上千個節點。改成展開時才填（見下方 toggle）。
    return `<details class="shard-day-x ts-cal" data-date="${date}">
      <summary class="shard-day">
        <span class="d-date">${span}</span>
        <span class="d-loc">${badge} ${nm(who)}</span>
        ${imgThumb(tsImgOn(date), zhName(who), 'ts-portrait')}</summary>
      <div class="ts-cal-body" style="padding:6px 4px 2px"><p class="muted">載入中…</p></div>
    </details>`;
  };

  // 待公布列與資料併在一起後統一由新到舊排序（日期格式可直接字串排序），
  // 這樣即使資料已經含有比「下一場」更晚的場次，順序也不會亂掉。
  const rows = pending.concat(all.map(t => t.date)).sort().reverse();
  const head = rows.slice(0, TS_CAL_RECENT).map(row).join('');
  const rest = rows.slice(TS_CAL_RECENT);
  const more = rest.length
    ? `<details class="wiki-card" style="margin-top:8px"><summary><b>📜 更早的場次（${rest.length} 場）</b> <span class="muted">· 點開看完整歷史</span></summary>
       <div class="sp-body">${rest.map(row).join('')}</div></details>`
    : '';
  el.innerHTML = head + more;

  // 展開才填兌換內容。toggle 事件不會冒泡，所以用捕獲階段監聽；監聽器掛在容器本身，
  // innerHTML 重建不會把它清掉，故只需綁一次。
  if (!el.dataset.lazyBound) {
    el.dataset.lazyBound = '1';
    el.addEventListener('toggle', e => {
      const d = e.target;
      if (!d.open || !d.classList || !d.classList.contains('ts-cal') || d.dataset.filled) return;
      d.dataset.filled = '1';
      const body = d.querySelector('.ts-cal-body');
      const date = d.dataset.date;
      if (body && date) body.innerHTML = tsItemsInline(tsSpiritOn(date), tsVisitOn(date));
    }, true);
  }
}

// 集體復刻實際兌換價警語（由該次復刻專屬樹擷取，可信）
const SV_REAL_NOTE = '<p class="note" style="color:var(--green)">✅ 此次復刻的實際兌換價（普通蠟燭🕯️＋愛心❤️＋昇華燭🕊️），由遊戲內樹狀圖擷取。</p>';
// 單一集體復刻先祖：可展開看兌換內容。有專屬復刻樹 → 顯示實際復刻價；無（手動補的場次）→ 退回季節原價（tsItemsInline 自帶⚠️警語）。
function svSpiritHTML(s) {
  let body;
  if (s.items && s.items.length) {
    const ft = (typeof fmtTotals === 'function') ? fmtTotals : () => '';
    const legend = (typeof costLegendHTML === 'function') ? costLegendHTML() : '';
    body = `<div class="kv"><span class="k">兌換總花費</span><span class="v">${ft(s.totals || {})}</span></div>${SV_REAL_NOTE}${legend}<div class="dex-items">${s.items.map(itemRowHTML).join('')}</div>`;
  } else {
    body = tsItemsInline(s.name);
  }
  return `<details class="wiki-card" style="margin-top:6px"><summary>${imgThumb(s.img, zhName(s.name), 'ts-portrait')} ${nm(s.name)}</summary><div class="sp-body">${body}</div></details>`;
}
// 集體復刻（回歸先祖）：一次回來一組過往先祖、停留約兩週。列出全部場次（新→舊），標在場/即將/已過。
function renderSpecialVisits(now) {
  const el = $('#sv-list');
  if (!el) return;
  const list = (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.specialVisits) || [];
  if (!list.length) { el.innerHTML = '<p class="muted">尚無集體復刻資料。</p>'; return; }
  const p = skyParts(now);
  const today = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  let html = '';
  for (const sv of list.slice().reverse()) { // 新到舊
    const live = sv.start <= today && today <= sv.end;
    const upcoming = sv.start > today;
    const badge = live ? '<span class="badge live">在場</span>' : upcoming ? '<span class="badge black">即將</span>' : '<span class="badge none">已過</span>';
    const title = sv.n ? `集體復刻 #${sv.n}` : '集體復刻';
    const tag = sv.est ? ' <span class="muted">· 社群整理</span>' : '';
    const end = sv.end.length >= 10 ? sv.end.slice(5).replace('-', '/') : sv.end;
    html += `<details class="shard-day-x ts-cal"${live || upcoming ? ' open' : ''}>
      <summary class="shard-day">
        <span class="d-date">${sv.start} ~ ${end}</span>
        <span class="d-loc">${badge} ${title}${tag} <span class="muted">（${sv.spirits.length} 位）</span></span></summary>
      <div style="padding:6px 4px 2px">
        ${sv.spirits.map(svSpiritHTML).join('')}
        ${sv.wiki ? `<p class="note" style="margin-top:8px"><a href="${escapeHtml(sv.wiki)}" target="_blank" rel="noopener">Wiki 詳情 ↗</a></p>` : ''}
      </div>
    </details>`;
  }
  el.innerHTML = html;
}

/* ---------- 蠟燭預算：兌換樹純函式（不碰 DOM，test-logic.cjs 直接呼叫） ---------- */
// 季卡限定或終極禮物（要用季節愛心換）都需要季卡
function treeNeedsPass(it) { return !!(it && (it.sp || it.ult)); }
// 依季節的先祖順序，回傳「有版面資料」的先祖（items 非空且每筆有 id 與 p）
function seasonTreeSpirits(season) {
  if (!season || !season.spirits) return [];
  const all = (typeof window !== 'undefined' && window.SKYDATA && window.SKYDATA.spirits) || [];
  const byName = new Map(all.map(s => [s.name, s]));
  return season.spirits.map(n => byName.get(n))
    .filter(s => s && s.items && s.items.length && s.items.every(it => it.id && it.p));
}
// 點節點：回傳新的 Set。tier 格式單純切換；node 格式（有 par）解鎖連祖先、取消連子孫
function treeToggle(sp, id, doneSet) {
  const out = new Set(doneSet);
  const items = (sp && sp.items) || [];
  const idx = items.findIndex(it => it.id === id);
  if (idx < 0) return out;
  const nodeFmt = items.some(it => it.par != null);
  if (!nodeFmt) { if (out.has(id)) out.delete(id); else out.add(id); return out; }
  if (!out.has(id)) {
    let i = idx, n = 0;
    while (i != null && items[i] && n++ <= items.length) { out.add(items[i].id); i = items[i].par; }
  } else {
    const gone = new Set([idx]);
    let grew = true;
    while (grew) {
      grew = false;
      items.forEach((it, i) => { if (!gone.has(i) && it.par != null && gone.has(it.par)) { gone.add(i); grew = true; } });
    }
    gone.forEach(i => out.delete(items[i].id));
  }
  return out;
}
// 統計：沒季卡時，季卡節點完全不計
function treeStats(spirits, doneSet, hasPass) {
  const r = { total: 0, done: 0, spent: {}, remain: {} };
  const add = (t, cost) => Object.keys(cost || {}).forEach(k => { t[k] = (t[k] || 0) + cost[k]; });
  (spirits || []).forEach(sp => (sp.items || []).forEach(it => {
    if (!hasPass && treeNeedsPass(it)) return;
    r.total++;
    if (doneSet.has(it.id)) { r.done++; add(r.spent, it.cost); } else add(r.remain, it.cost);
  }));
  return r;
}
// 來不來得及：need=扣掉現有還差多少；obtainable=現有＋每日×剩餘天數
function candlePlan({ have, target, perDay, daysLeft }) {
  const need = Math.max(0, target - have);
  const obtainable = have + perDay * daysLeft;
  const ok = obtainable >= target;
  const perDayNeeded = need <= 0 ? 0 : (daysLeft > 0 ? need / daysLeft : Infinity);
  return { need, obtainable, ok, perDayNeeded };
}

/* ---------- 渲染：蠟燭預算 ---------- */
let candlesBound = false;
let treeBound = false;
let treeCtx = null; // { season, spirits }；null = 沒有樹資料
function treeDoneSet() { const a = Store.get('tree_done', []); return new Set(Array.isArray(a) ? a : []); }
function treeHasPass() { return !!Store.get('c_pass', false); }
const TREE_COST_ORDER = ['sc', 'sh', 'c', 'h', 'ac', 'ec']; // 顯示順序固定，免得「已花費」和「還需要」兩列幣別順序不同
function treeCostText(t) {
  const o = {};
  TREE_COST_ORDER.forEach(k => { if (t && t[k]) o[k] = t[k]; });
  Object.keys(t || {}).forEach(k => { if (!(k in o) && t[k]) o[k] = t[k]; });
  const s = (typeof fmtTotals === 'function') ? fmtTotals(o) : JSON.stringify(o);
  return s || '無';
}
function treeNodeHTML(it, items) {
  const fc = (typeof fmtCost === 'function') ? fmtCost : () => '';
  const free = !it.cost || !Object.keys(it.cost).length;
  const costHtml = free ? '免費' : fc(it.cost);
  const costPlain = free ? '免費' : costHtml.replace(/<[^>]*>/g, '');
  const label = `${itemZh(it.name)} · ${it.type || ''} · ${costPlain}`;
  const ic = iconUrl(it.icon);
  const pass = treeNeedsPass(it);
  const img = ic ? `<img class="tn-ic" src="${escapeHtml(ic)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none';this.parentNode.classList.add('noimg')" />` : '';
  // 連接線：父在下方 → 往下直線；父在同列 → 往父的方向橫線
  let lk = '';
  if (it.par != null && items[it.par]) {
    const pp = items[it.par].p;
    if (pp[0] < it.p[0]) lk = ' lk-d';
    else if (pp[0] === it.p[0]) lk = pp[1] > it.p[1] ? ' lk-r' : ' lk-l';
  }
  return `<div class="tcell${lk}"><button type="button" class="tnode${ic ? '' : ' noimg'}${pass ? ' needpass' : ''}" data-id="${escapeHtml(it.id)}"${pass ? ' data-pass="1"' : ''} title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}" aria-pressed="false">`
    + `${pass ? '<span class="pass-tag">季卡</span>' : ''}${img}<span class="tn-fb">${escapeHtml(it.type || '')}</span>`
    + `<span class="tn-cost">${costHtml}</span><span class="tn-type">${escapeHtml(it.type || '')}</span></button></div>`;
}
// 一棵樹的格子：row 0 在最下面；tier 格式每層一塊，由高層排到低層
function treeGridHTML(sp) {
  const items = sp.items;
  const rowsHTML = (list, cls) => {
    const maxR = Math.max.apply(null, list.map(it => it.p[0])), minR = Math.min.apply(null, list.map(it => it.p[0]));
    const cells = [];
    for (let r = maxR; r >= minR; r--) for (let c = 0; c < 3; c++) {
      const here = list.filter(it => it.p[0] === r && it.p[1] === c);
      cells.push(here.length ? here.map(it => treeNodeHTML(it, items)).join('') : '<div class="tcell empty"></div>');
    }
    return `<div class="tree-grid${cls || ''}">${cells.join('')}</div>`;
  };
  if (items.some(it => it.t != null)) {
    const tiers = [...new Set(items.map(it => it.t || 1))].sort((a, b) => b - a);
    return tiers.map(t => `<div class="tree-tier"><div class="tier-label">第 ${t} 層</div>${rowsHTML(items.filter(it => (it.t || 1) === t))}</div>`).join('');
  }
  return rowsHTML(items, ' node-fmt');
}
function renderSeasonTrees(seasonOverride) {
  const card = $('#tree-card');
  const list = $('#tree-list');
  // 有樹時，季節名稱／結束日／目標這三個手動欄位都由當季資料決定，隱藏起來
  const setManual = show => $$('#tab-candles .c-manual').forEach(el => { el.hidden = !show; });
  let season = null;
  if (seasonOverride) season = ((window.SKYDATA && window.SKYDATA.seasons) || []).find(s => s.short === seasonOverride) || null;
  else season = currentSeason(new Date());
  const spirits = seasonTreeSpirits(season);
  if (!spirits.length) {
    treeCtx = null;
    if (card) card.hidden = true;
    setManual(true);
    return;
  }
  treeCtx = { season, spirits };
  card.hidden = false;
  setManual(false);
  const zhOf = n => (window.SKYZH && window.SKYZH[n]) || n;
  list.innerHTML = spirits.map((sp, si) => {
    const ava = sp.img ? `<img class="tree-ava" src="${escapeHtml(iconUrl(sp.img))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none'" />` : '';
    return `<div class="tree-box" data-si="${si}"><div class="tree-head">${ava}<b>${escapeHtml(zhOf(sp.name))}</b></div>`
      + treeGridHTML(sp)
      + `<div class="tree-stat muted fs-sub" data-si="${si}"></div><div class="tree-last fs-sub" data-si="${si}" aria-live="polite"></div></div>`;
  }).join('');
  $('#tree-season').textContent = '· ' + zhOf(season.name) + (season.end ? `（至 ${season.end}）` : '');
  const pass = $('#c-pass');
  pass.checked = treeHasPass();
  if (!treeBound) {
    treeBound = true;
    list.addEventListener('click', onTreeClick);
    pass.addEventListener('change', () => { Store.set('c_pass', pass.checked); refreshTreeUI(); computeCandles(); });
    $('#tree-clear').addEventListener('click', () => {
      if (!treeCtx || !confirm('確定清除本季這幾位先祖的兌換樹解鎖紀錄？')) return;
      const done = treeDoneSet();
      treeCtx.spirits.forEach(sp => sp.items.forEach(it => done.delete(it.id)));
      Store.set('tree_done', [...done]);
      $$('.tree-last').forEach(e => { e.innerHTML = ''; });
      refreshTreeUI(); computeCandles();
    });
  }
  refreshTreeUI();
}
function onTreeClick(e) {
  const btn = e.target && e.target.closest && e.target.closest('.tnode');
  if (!btn || btn.disabled || !treeCtx) return;
  const box = btn.closest('.tree-box');
  const sp = treeCtx.spirits[+box.dataset.si];
  const id = btn.dataset.id;
  const before = treeDoneSet();
  const after = treeToggle(sp, id, before);
  Store.set('tree_done', [...after]);
  const it = sp.items.find(x => x.id === id);
  const on = after.has(id);
  const changed = sp.items.filter(x => before.has(x.id) !== after.has(x.id)).length;
  const fc = (typeof fmtCost === 'function') ? fmtCost : () => '';
  const free = !it.cost || !Object.keys(it.cost).length;
  box.querySelector('.tree-last').innerHTML = `${escapeHtml(itemZh(it.name))}（${escapeHtml(it.type || '')}）${free ? '免費' : fc(it.cost)} → <b>${on ? '已解鎖' : '未解鎖'}</b>${changed > 1 ? `（連帶 ${changed - 1} 項）` : ''}`;
  refreshTreeUI();
  computeCandles();
}
// 就地更新 class 與統計文字（不重畫 innerHTML，圖片才不會閃）
function refreshTreeUI() {
  if (!treeCtx) return;
  const done = treeDoneSet(), pass = treeHasPass();
  $$('#tree-list .tnode').forEach(b => {
    const on = done.has(b.dataset.id);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.disabled = !!b.dataset.pass && !pass;
  });
  treeCtx.spirits.forEach((sp, si) => {
    const s = treeStats([sp], done, pass);
    const el = $(`#tree-list .tree-stat[data-si="${si}"]`);
    if (el) el.innerHTML = `已解 ${s.done}/${s.total}　還需 ${treeCostText(s.remain)}`;
  });
  const all = treeStats(treeCtx.spirits, done, pass);
  $('#tree-sum').innerHTML = `<div class="kv"><span class="k">已解鎖</span><span class="v">${all.done} / ${all.total} 項</span></div>`
    + `<div class="kv"><span class="k">已花費</span><span class="v">${treeCostText(all.spent)}</span></div>`
    + `<div class="kv"><span class="k">還需要</span><span class="v">${treeCostText(all.remain)}</span></div>`
    + `<div class="progress" style="margin:6px 0 0"><i style="width:${all.total ? Math.round(all.done / all.total * 100) : 0}%"></i></div>`
    + (pass ? '' : '<p class="note">未勾選「我有季卡」：季卡限定與終極禮物不計入。</p>');
}
function bindCandles() {
  const ids = ['c-season-name', 'c-season-end', 'c-have', 'c-target', 'c-perday'];
  const keys = ['season_name', 'season_end', 'c_have', 'c_target', 'c_perday'];
  ids.forEach((id, i) => {
    const el = $('#' + id);
    const saved = Store.get(keys[i], null);
    if (saved != null) el.value = saved;
    if (!candlesBound) el.addEventListener('input', () => { Store.set(keys[i], el.value); computeCandles(); });
  });
  // 未手動設定時，自動帶入偵測到的當前季節（不寫入儲存，季節換了會自動更新）
  const cur = currentSeason(new Date());
  if (cur) {
    if (!$('#c-season-name').value) $('#c-season-name').value = zhName(cur.short, zhName(cur.name, cur.short));
    if (!$('#c-season-end').value) $('#c-season-end').value = cur.end;
  }
  candlesBound = true;
  renderSeasonTrees();
  computeCandles();
}
function computeCandles() {
  const have = +$('#c-have').value || 0;
  const perDay = +$('#c-perday').value || 0;
  const box = $('#candle-result');
  const tree = treeCtx ? treeStats(treeCtx.spirits, treeDoneSet(), treeHasPass()) : null;
  // 有樹時結束日以當季資料為準（手動欄位已隱藏，裡面可能還留著上一季存的日期）
  const end = (tree && treeCtx.season.end) || $('#c-season-end').value;
  const target = tree ? (tree.remain.sc || 0) : (+$('#c-target').value || 0);
  if (tree && target <= 0) { box.innerHTML = `<p class="result ok">🎉 兌換樹需要的季節蠟燭都解完了，不用再存了！</p>`; return; }
  if (!end || target <= 0) { box.innerHTML = `<p class="muted">填入「季節結束日」與「目標所需」後即可試算。</p>`; return; }
  const [y, mo, d] = end.split('-').map(Number);
  const p = skyParts(new Date());
  const diff = Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(p.year, p.month - 1, p.day)) / 86400000);
  const daysLeft = Math.max(0, diff + 1); // 結束日當天仍可賺，故含結束日
  const { need, obtainable, ok, perDayNeeded } = candlePlan({ have, target, perDay, daysLeft });
  const perdayText = need <= 0 ? '已達成 ✓'
    : (daysLeft > 0 ? `${perDayNeeded.toFixed(1)} 根` : '季節已結束，無法達成');
  box.innerHTML = `
    <div class="kv"><span class="k">距離結束（含當天）</span><span class="v">${daysLeft} 天</span></div>
    ${tree ? `<div class="kv"><span class="k">兌換樹還需要</span><span class="v">${target} 根</span></div>
    <div class="kv"><span class="k">扣掉現有還差</span><span class="v">${need} 根</span></div>`
      : `<div class="kv"><span class="k">還需要</span><span class="v">${need} 根</span></div>`}
    <div class="kv"><span class="k">預計可獲得（含現有）</span><span class="v">${obtainable} 根</span></div>
    <div class="kv"><span class="k">每天至少需</span><span class="v">${perdayText}</span></div>
    <p class="result ${ok ? 'ok' : 'bad'}" style="margin-top:10px">
      ${ok ? `✓ 來得及！預計多出 ${obtainable - target} 根。` : `✗ 進度不足，照目前每日 ${perDay} 根會差 ${target - obtainable} 根。`}
    </p>`;
}

/* 先祖圖鑑（先祖/物品/花費）已改為資料驅動，見 skyenc.js 的 renderDex()。 */
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m])); }

/* ---------- 帳號（本機多檔案）---------- */
function renderProfiles() {
  const box = $('#profile-box');
  if (!box || typeof Profiles === 'undefined') return;
  const list = Profiles.list();
  const curId = Profiles.currentId();
  const opts = list.map(p => `<option value="${escapeHtml(p.id)}"${p.id === curId ? ' selected' : ''}>${escapeHtml(p.name)}</option>`).join('');
  const ro = Profiles.isRO(curId);
  const uid = (Profiles.UID && Profiles.UID()) || '';
  const scopeNote = uid
    ? '<p class="note" style="color:var(--green)">☁️ 顯示的是「你登入的 Google 帳號」底下的帳號；換個 Google 帳號會是另一組（互不混到）。</p>'
    : '<p class="note">👤 目前未登入，顯示的是「本機暫存」帳號。登入 Google（上方）後會看到你雲端的帳號；本機暫存與雲端各自獨立。</p>';
  box.innerHTML = `<div class="kv"><span class="k">目前帳號</span><span class="v"><select id="prof-sel" class="prof-sel">${opts}</select></span></div>
    ${scopeNote}
    ${ro ? '<p class="note" style="color:var(--ink-pink)">🔒 這是別人分享給你的帳號（唯讀）。你的改動不會回存到對方；切回自己的帳號可正常記錄。</p>' : ''}
    <div class="row" style="margin-top:8px">
      <button class="btn" id="prof-add">➕ 新增</button>
      <button class="btn" id="prof-rename">✏️ 改名</button>
      ${ro ? '' : '<button class="btn" id="prof-share">🔗 分享</button>'}
      <button class="btn danger" id="prof-del">🗑 ${ro ? '移除' : '刪除'}</button>
    </div>
    <p class="note">每個帳號各自獨立記錄翼之光、圖鑑、任務勾選、蠟燭預算、設定等（主帳／小帳分開存）。切換會重新載入頁面。登入 Google（上方）後每個帳號各自雲端同步、可跨裝置；「🔗 分享」會產生唯讀連結給朋友看你的進度。</p>`;
  $('#prof-sel').onchange = e => { Profiles.switch(e.target.value); location.reload(); };
  $('#prof-add').onclick = () => {
    const n = prompt('新帳號名稱？', '帳號 ' + (list.length + 1));
    if (n === null) return;
    const id = Profiles.add(n);
    Profiles.switch(id);
    location.reload();
  };
  $('#prof-rename').onclick = () => {
    const p = Profiles.current();
    const n = prompt('帳號改名為？', p ? p.name : '');
    if (n === null || !n.trim()) return;
    Profiles.rename(Profiles.currentId(), n);
    renderProfiles();
  };
  const shareBtn = $('#prof-share');
  if (shareBtn) shareBtn.onclick = () => {
    if (!(window.SkySync && window.SkySync.ready)) { alert('雲端同步未啟用，無法分享。'); return; }
    if (!window.SkySync.user || !window.SkySync.user()) { alert('請先在上方「帳號同步」以 Google 登入，才能分享此帳號。'); return; }
    shareBtn.disabled = true; shareBtn.textContent = '上傳中…';
    window.SkySync.shareCurrentProfile().then(link => {
      shareBtn.disabled = false; shareBtn.textContent = '🔗 分享';
      if (navigator.clipboard) { try { navigator.clipboard.writeText(link); } catch (e) {} }
      prompt('分享連結（已複製）。貼給朋友，對方開啟即可「唯讀」檢視此帳號的進度（隨你更新）：', link);
    }).catch(e => { shareBtn.disabled = false; shareBtn.textContent = '🔗 分享'; alert('分享失敗：' + e.message); });
  };
  $('#prof-del').onclick = () => {
    if (Profiles.list().length <= 1) { alert('至少要保留一個帳號。'); return; }
    const p = Profiles.current();
    const word = (p && p.ro) ? '移除這個別人分享的帳號' : `刪除帳號「${p ? p.name : ''}」及其所有資料`;
    if (!confirm(`確定${word}？此動作無法復原${(p && p.ro) ? '（只移除你本機的副本，不影響對方）' : ''}。`)) return;
    Profiles.remove(Profiles.currentId());
    location.reload();
  };
}

/* ---------- 設定 ---------- */
function bindSettings() {
  renderProfiles();
  const anchor = $('#ts-anchor');
  anchor.value = Store.get('ts_anchor', TS_ANCHOR_DEFAULT);
  anchor.addEventListener('change', () => {
    if (anchor.value) { Store.set('ts_anchor', anchor.value); reRenderDay(new Date()); }
  });
  $('#export-data').addEventListener('click', exportData);
  $('#import-data').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', importData);
  $('#reset-data').addEventListener('click', () => {
    const p = (typeof Profiles !== 'undefined') && Profiles.current();
    if (!confirm(`確定清除目前帳號「${p ? p.name : ''}」的全部紀錄？此動作無法復原（其他帳號不受影響）。`)) return;
    Profiles.clearCurrent();
    location.reload();
  });
}
function exportData() {
  const data = {};
  Store.allKeys().forEach(k => data[k] = localStorage.getItem(k));
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'sky-companion-backup.json';
  a.click();
  URL.revokeObjectURL(a.href);
}
function importData(e) {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result); // 先驗證/解析成功再清除，避免解析失敗就清空
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('備份格式不符');
      Store.allKeys().forEach(k => localStorage.removeItem(k)); // 清掉現有 sky_ 鍵，成為真正「還原」
      Object.keys(data).forEach(k => {
        if (k.startsWith('sky_') && typeof data[k] === 'string') localStorage.setItem(k, data[k]);
      });
      alert('匯入完成！'); location.reload();
    } catch (err) { alert('檔案格式錯誤：' + err.message); }
  };
  reader.readAsText(file);
}

/* ---------- 分頁切換 ---------- */
function showTab(name) {
  Store.set('last_tab', name); // 記住上次分頁
  $$('.tab').forEach(t => {
    const on = t.dataset.tab === name;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1; // roving tabindex
  });
  $$('.tab-panel').forEach(s => s.classList.toggle('active', s.id === 'tab-' + name));
  const now = new Date();
  if (name === 'overview') renderOverview(now);
  if (name === 'shards') renderShards(now);
  if (name === 'spirits') renderSpirits(now);
  if (name === 'candles') bindCandles();
  if (name === 'dex') renderDex();
  if (name === 'map') { renderMap(); renderPermCandles(); }
  if (name === 'wiki') renderWiki();
  updateCountdowns(now);
}

/* ---------- 跨日 / 場次翻頁時重算 ---------- */
let lastDayKey = '';
let nextFlip = 0;
function computeNextFlip(now) {
  const p = skyParts(now);
  const s = SHARD.forDate(p.year, p.month, p.day);
  let next = nextDailyReset(now).getTime(); // 至少在跨日時翻
  if (s.hasShard) {
    for (const e of s.eruptions) {
      if (e.start.getTime() > now.getTime()) { next = Math.min(next, e.start.getTime()); break; }
      if (e.end.getTime() > now.getTime()) { next = Math.min(next, e.end.getTime()); break; }
    }
  }
  // 饅頭/海膽 出現或結束時也翻頁刷新總覽卡
  if (typeof waxEventsInfo === 'function') {
    waxEventsInfo(now).forEach(w => {
      if (w.next && w.next.getTime() > now.getTime()) next = Math.min(next, w.next.getTime());
      if (w.activeUntil && w.activeUntil > now.getTime()) next = Math.min(next, w.activeUntil);
    });
  }
  nextFlip = next;
}
function reRenderDay(now) {
  renderOverview(now);
  renderShards(now);
  renderSpirits(now);
  renderWorkshop(now);
  renderDye(now);
  renderEvents(now);
  lastDayKey = dateKey(skyParts(now));
  computeNextFlip(now);
  updateCountdowns(now);
}

/* ---------- 主迴圈 ---------- */
function tick() {
  const now = new Date();
  updateClocks(now);
  const dk = dateKey(skyParts(now));
  if (dk !== lastDayKey || now.getTime() >= nextFlip) {
    reRenderDay(now);
  } else {
    updateCountdowns(now);
  }
}

/* 操作回饋 toast：顯示訊息 + 「復原」鈕（防誤觸勾選），4 秒自動消失 */
let toastTimer = null, toastUndoFn = null;
function showToast(msg, undoFn) {
  const t = $('#toast'), m = $('#toast-msg'), u = $('#toast-undo');
  if (!t || !m) return;
  m.textContent = msg;
  toastUndoFn = undoFn || null;
  if (u) u.hidden = !undoFn;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; toastUndoFn = null; }, 4000);
}
/* 分頁列溢出提示：兩側可捲時顯示漸層 + 右緣箭頭（手機上「設定」常在畫面外） */
function bindTabsFade() {
  const t = $('#tabs'); const shell = t && t.closest('.tabs-shell');
  if (!t || !shell) return;
  const upd = () => {
    shell.classList.toggle('can-l', t.scrollLeft > 4);
    shell.classList.toggle('can-r', t.scrollLeft + t.clientWidth < t.scrollWidth - 4);
  };
  t.addEventListener('scroll', upd, { passive: true });
  window.addEventListener('resize', upd);
  upd();
}

function init() {
  $('#tabs').addEventListener('click', e => {
    const btn = e.target.closest('.tab'); if (btn) showTab(btn.dataset.tab);
  });
  bindTabsFade();
  const tu = $('#toast-undo');
  if (tu) tu.addEventListener('click', () => {
    const t = $('#toast'); if (t) t.hidden = true;
    clearTimeout(toastTimer);
    if (toastUndoFn) { const f = toastUndoFn; toastUndoFn = null; f(); }
  });
  // 鍵盤左右／Home／End 在分頁列移動（ARIA tablist 標準）
  $('#tabs').addEventListener('keydown', e => {
    if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].indexOf(e.key) < 0) return;
    const tabs = $$('.tab'); const cur = tabs.findIndex(t => t.classList.contains('active')); if (cur < 0) return;
    let i = cur;
    if (e.key === 'ArrowRight') i = (cur + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') i = (cur - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') i = 0;
    else i = tabs.length - 1;
    e.preventDefault(); showTab(tabs[i].dataset.tab); tabs[i].focus();
  });
  // 翼之光地圖點 / 縮圖 → 點擊跳出燈箱大圖 + 說明（點任意處或 Esc 關閉）
  const lb = $('#lightbox'), lbImg = $('#lightbox-img'), lbCap = $('#lightbox-cap');
  const mlb = $('#map-lightbox');
  const closeMapLb = () => { if (mlb) mlb.classList.remove('open'); };
  document.addEventListener('click', e => {
    // 內部分頁連結（如「看大蠟地圖」）
    const tl = e.target.closest && e.target.closest('[data-tab-link]');
    if (tl && tl.dataset.tabLink) { e.preventDefault(); showTab(tl.dataset.tabLink); window.scrollTo(0, 0); return; }
    // 小地圖紅點 → 開全螢幕可縮放地圖
    const mapEl = e.target.closest && e.target.closest('[data-mappos]');
    if (mapEl && mapEl.dataset.mappos) {
      const pos = mapEl.dataset.mappos.split(',').map(Number);
      openMapZoom(pos, mapEl.dataset.mapcap || '', mapEl.dataset.mapimg || '');
      return;
    }
    // 放大地圖開啟時：點地圖與縮放鈕（皆在 .wl-map-wrap 內）不關，點外圍背景或 ✕ 才關
    if (mlb && mlb.classList.contains('open')) {
      if (!(e.target.closest && e.target.closest('.wl-map-wrap')) || (e.target.closest && e.target.closest('.ml-close'))) {
        closeMapLb(); return;
      }
    }
    // 大蠟路線圖等大圖 → 開可縮放檢視
    const iz = e.target.closest && e.target.closest('[data-imgzoom]');
    if (iz && iz.dataset.imgzoom) { openImageZoom(iz.dataset.imgzoom, iz.dataset.cap || ''); return; }
    const el = e.target.closest && e.target.closest('[data-full]');
    if (el && el.dataset.full) {
      lbImg.src = el.dataset.full;
      if (lbCap) lbCap.textContent = el.dataset.cap || '';
      lb.classList.add('open');
    } else if (lb.classList.contains('open')) {
      lb.classList.remove('open'); lbImg.removeAttribute('src');
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (mlb && mlb.classList.contains('open')) { closeMapLb(); return; }
    if (lb.classList.contains('open')) { lb.classList.remove('open'); lbImg.removeAttribute('src'); }
  });
  bindSettings();
  // 回到頂部：捲動超過一螢幕才顯示
  const toTop = $('#to-top');
  if (toTop) {
    const sb = () => (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth';
    toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: sb() }));
    const onScroll = () => toTop.classList.toggle('show', window.scrollY > 600);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }
  // 離線提示：離線時顯示一條「顯示快取資料」的小提示，連線後自動隱藏
  const offBar = $('#offline-bar');
  if (offBar) {
    const updOff = () => { offBar.hidden = navigator.onLine; };
    window.addEventListener('online', updOff); window.addEventListener('offline', updOff); updOff();
  }
  reRenderDay(new Date());
  // 還原上次分頁
  const VALID_TABS = ['overview', 'shards', 'spirits', 'candles', 'dex', 'map', 'wiki', 'settings'];
  // PWA 捷徑：?tab=xxx 直接開該分頁；否則還原上次分頁
  const urlTab = new URLSearchParams(location.search).get('tab');
  if (urlTab && VALID_TABS.indexOf(urlTab) >= 0) {
    showTab(urlTab);
  } else {
    const lastTab = Store.get('last_tab', 'overview');
    if (lastTab && lastTab !== 'overview' && VALID_TABS.indexOf(lastTab) >= 0) showTab(lastTab);
  }
  setInterval(tick, 1000);
}

document.addEventListener('DOMContentLoaded', init);
