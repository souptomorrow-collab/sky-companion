/* shards.js — 碎石預測
 * 演算法來源：PlutoyDev/sky-shards（社群推算，非官方保證）
 * 已用官方站交叉驗證：2026-05-31（週日）→ 紅石 · 草原 · Cave，與本邏輯一致。
 *
 * 規則摘要：
 *  - 12 天循環（每月 1 號起，索引 = (日-1)%12）決定當天「首次出現時間」：
 *      [7:40, 2:10, 2:20, 1:50, 3:30, 2:10, 7:40, 1:50, 2:20, 2:10, 3:30, 1:50]
 *  - 黑石 = 1:50 / 2:10（每 8 小時一次，一天 3 次）
 *  - 紅石 = 7:40 / 2:20 / 3:30（每 6 小時一次，一天 3 次）
 *  - 區域輪替索引 = (日-1)%5 → [雲野, 雨林, 霞谷, 暮土, 禁閣]
 *  - 地圖由 (區域, 首次時間) 查表決定
 *  - 各首次時間有「週幾不掉落」的無碎石日規則
 *  - 出現時間為「閘門出現時間」，落地時間為其後 8 分 40 秒，持續約 4 小時
 */

const SHARD = (function () {
  const realms = ['prairie', 'forest', 'valley', 'wasteland', 'vault'];
  // 國度英文名（資料 key）；畫面只顯示中文，由 zhOf() 在顯示時查 window.SKYZH（zh.js 之後才載入，
  // 所以不能在載入時就查）。查不到才退回英文原名。
  const realmEn = {
    prairie: 'Daylight Prairie',
    forest: 'Hidden Forest',
    valley: 'Valley of Triumph',
    wasteland: 'Golden Wasteland',
    vault: 'Vault of Knowledge',
  };
  const zhOf = en => (typeof window !== 'undefined' && window.SKYZH && window.SKYZH[en]) || en;

  // 12 天循環的首次出現時間
  const cycle = ['7:40', '2:10', '2:20', '1:50', '3:30', '2:10', '7:40', '1:50', '2:20', '2:10', '3:30', '1:50'];

  // 每個時間：類型與間隔（小時）
  const offsetInfo = {
    '1:50': { type: 'black', interval: 8 },
    '2:10': { type: 'black', interval: 8 },
    '7:40': { type: 'red', interval: 6 },
    '2:20': { type: 'red', interval: 6 },
    '3:30': { type: 'red', interval: 6 },
  };

  // 無碎石日（該星期不掉落）；0=日 … 6=六
  const noShardWeekdays = {
    '1:50': [6, 0], // 六、日
    '2:10': [0, 1], // 日、一
    '7:40': [1, 2], // 一、二
    '2:20': [2, 3], // 二、三
    '3:30': [3, 4], // 三、四
  };

  // 地圖：location[realm][time] = [英文, 中文]；中文欄在 forDate 時由 SKYZH 取代（查不到維持英文）
  const location = {
    prairie: {
      '1:50': ['Butterfly Field', ''], '2:10': ['Village Islands', ''],
      '7:40': ['Cave', ''], '2:20': ['Bird Nest', ''], '3:30': ['Sanctuary Island', ''],
    },
    forest: {
      '1:50': ['Forest Brook', ''], '2:10': ['Boneyard', ''],
      '7:40': ['Forest Garden', ''], '2:20': ['Treehouse', ''], '3:30': ['Elevated Clearing', ''],
    },
    valley: {
      '1:50': ['Ice Rink', ''], '2:10': ['Ice Rink', ''],
      '7:40': ['Village of Dreams', ''], '2:20': ['Village of Dreams', ''], '3:30': ['Hermit Valley', ''],
    },
    wasteland: {
      '1:50': ['Broken Temple', ''], '2:10': ['Battlefield', ''],
      '7:40': ['Graveyard', ''], '2:20': ['Crabfield', ''], '3:30': ['Forgotten Ark', ''],
    },
    vault: {
      '1:50': ['Starlight Desert', ''], '2:10': ['Starlight Desert', ''],
      '7:40': ['Jellyfish Cove', ''], '2:20': ['Jellyfish Cove', ''], '3:30': ['Jellyfish Cove', ''],
    },
  };

  /* 計算某個 Sky 日曆日期的碎石資訊 */
  function forDate(y, mo, d) {
    const time = cycle[(d - 1) % 12];
    const realm = realms[(d - 1) % 5];
    const info = offsetInfo[time];
    const weekday = skyWeekday(y, mo, d);
    const hasShard = !noShardWeekdays[time].includes(weekday);

    // 只把「每日重置 00:00」錨到太平洋牆鐘一次，之後全部以「真實毫秒」相加。
    // 遊戲計時器自 00:00 PT 重置後累加真實秒數，無法跳過/重複 DST 那一小時，
    // 故 DST 轉換日（一年 2 天）也與 sky-shards / 遊戲一致；非 DST 日結果不變。
    const [h, mi] = time.split(':').map(Number);
    const reset = skyWallToDate(y, mo, d, 0, 0, 0);
    const first = new Date(reset.getTime() + (h * 60 + mi) * 60000); // 第一場 = 重置 + offset
    const eruptions = [];
    for (let i = 0; i < 3; i++) {
      const start = new Date(first.getTime() + i * info.interval * 3600 * 1000); // 第 i 場 = 第一場 + i*間隔
      const land = new Date(start.getTime() + (8 * 60 + 40) * 1000);
      const end = new Date(land.getTime() + 4 * 3600 * 1000);
      eruptions.push({ start, land, end });
    }

    return {
      y, mo, d, weekday,
      time, type: info.type, hasShard,
      realm, realmZh: zhOf(realmEn[realm]),
      location: [location[realm][time][0], zhOf(location[realm][time][0])], // [en, zh]（zh 查不到則為英文）
      eruptions,
    };
  }

  return { forDate };
})();
