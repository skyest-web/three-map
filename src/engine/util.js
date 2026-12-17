// 通用工具：确定性伪随机、颜色、格式化
export function seedOf(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return function () {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

export function pick(rand, arr) {
  return arr[Math.floor(rand() * arr.length) % arr.length];
}

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function fmtNum(v, digits = 0) {
  if (!isFinite(v)) return "-";
  const s = digits > 0 ? v.toFixed(digits) : String(Math.round(v));
  const parts = s.split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return parts.join(".");
}

const HEX = (h) => {
  const s = h.replace("#", "");
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
};

// mint(#3cf0b6) -> amber(#ffb648) -> red(#ff5a6a)
const C_MINT = HEX("#3cf0b6");
const C_AMBER = HEX("#ffb648");
const C_RED = HEX("#ff5a6a");

export function heatColor(t) {
  const x = clamp(t, 0, 1);
  const a = x < 0.5 ? C_MINT : C_AMBER;
  const b = x < 0.5 ? C_AMBER : C_RED;
  const k = x < 0.5 ? x / 0.5 : (x - 0.5) / 0.5;
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${bl.toString(16).padStart(2, "0")}`;
}

export function mixHex(h1, h2, t) {
  const a = HEX(h1);
  const b = HEX(h2);
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * clamp(t, 0, 1)));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

// ---- 展示用配色：把 SVG 里偏白/淡黄/重复的颜色整成深色背景上好看的赛博色板 ----
export const DISPLAY_PALETTE = [
  "#7adcf1", "#57e6ff", "#3cf0b6", "#ffb648", "#38e5cf",
  "#a47af1", "#81dcf0", "#acf17a", "#ff9d76", "#7a90f1",
  "#5ee0a8", "#ffd166", "#8be9fd", "#f78fb3", "#6ee7b7",
  "#93c5fd", "#c4b5fd",
];

function hexToRgb(hex) {
  const s = String(hex || "").replace("#", "").trim();
  if (s.length !== 6) return null;
  const n = parseInt(s, 16);
  if (!isFinite(n)) return null;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  const d = max - min;
  if (d > 1e-6) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return { h, s, l };
}

function hslToHex(h, s, l) {
  const hh = ((h % 1) + 1) % 1;
  const f = (n) => {
    const k = (n + hh * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    const c = l - a * Math.max(-1, Math.min(Math.min(k - 3, 9 - k), 1));
    return Math.round(255 * c).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/**
 * 把原始 SVG fill 规整成深色场景可用的展示色。
 * - 过白/过淡/无色（如 #fbe3be、#ffffff、none）→ 按序号取赛博色板
 * - 有彩度但偏亮/偏暗 → 保留色相、统一饱和度与亮度
 * - 同一张图内颜色重复 → 自动旋转色相去重
 */
export function displayFill(fill, index, usedSet) {
  const rgb = hexToRgb(fill);
  let out;
  const pale = !rgb || (() => {
    const c = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    return c.l > 0.78 || c.s < 0.16;
  })();
  if (pale) {
    out = DISPLAY_PALETTE[index % DISPLAY_PALETTE.length];
  } else {
    const c = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    out = hslToHex(c.h, clamp(Math.max(c.s, 0.62), 0.55, 0.9), clamp(c.l, 0.6, 0.76));
  }
  if (usedSet && usedSet.has(out)) {
    const base = rgbToHsl(...(hexToRgb(out) || [122, 220, 241]));
    for (let k = 1; k <= 12; k++) {
      const cand = hslToHex(base.h + (k * 0.077), base.s, base.l);
      if (!usedSet.has(cand)) {
        out = cand;
        break;
      }
    }
  }
  if (usedSet) usedSet.add(out);
  return out;
}

// 区块/油田业务伪数据（确定性：同一区块每次一致）
export function makeDistrictStats(district, mapId) {
  const seed = seedOf(mapId + "/" + district.name + "/" + district.id);
  const r = rng(seed);
  const areaT = clamp((district.area || 1000) / 26000, 0.05, 1);
  const production = +(46 + r() * 640 * (0.55 + areaT * 0.75)).toFixed(1); // 万吨
  const wells = Math.round(96 + r() * 2400 * (0.5 + areaT));
  const recovery = +(16 + r() * 26).toFixed(1); // %
  const waterCut = +(58 + r() * 34).toFixed(1); // %
  const blocks = Math.max(2, Math.round(2 + r() * 18 * (0.6 + areaT)));
  const rr = r();
  const status = rr > 0.86 ? "limit" : rr > 0.58 ? "warn" : "normal";
  const heat = clamp(production / 620 * 0.72 + areaT * 0.28, 0.05, 1);
  // 「采油十厂」这种不用「第 N 采油厂」写法的厂也要算进采油厂（2026-11-22 改名后补）
  const kind = /采油厂|采油[一二三四五六七八九十]厂/.test(district.name)
    ? "采油厂"
    : /油田/.test(district.name)
      ? "油田"
      : /分公司/.test(district.name)
        ? "分公司"
        : /作业区/.test(district.name)
          ? "作业区"
          : "区块";
  const spark = Array.from({ length: 24 }, (_, i) => {
    const base = 0.35 + 0.5 * (production / 700);
    return clamp(base + Math.sin(i * 0.72 + seed % 7) * 0.16 + (r() - 0.5) * 0.12, 0.04, 1);
  });
  return { production, wells, recovery, waterCut, blocks, status, heat, kind, spark };
}

// ---- 地图配色（默认 = 蓝色指挥中心，参考 dqwj-command/STYLE-MAP.md）----
// 区块顶面 tint 用低饱和蓝灰（规范 §2：#3A5468 / #375064 / #3E5A70 一族），
// 不要高饱和蓝；语义状态色（绿/黄/红）不参与换色，仍走 CASE_ACCENT 一族。
//
// 为什么是 let 而不是 const：主题系统（src/themes.js）在启动时调 setMapPalette()
// 重新赋值这几个色板。ESM 的具名导出是 live binding，geometry.js 等调用方
// 在函数里读取时拿到的永远是当前主题的值，无需改调用方。
export let CASE_PLANT_TINTS = [
  "#3a5468", "#375064", "#3e5a70", "#35506a",
  "#3c566c", "#385266", "#405c72", "#365068",
];
export let CASE_ZONE_TINTS = ["#3e5a70", "#375064", "#42607a", "#3a5468"];
export const CASE_ACCENT = "#3cf0b6";
export let CASE_ACCENT_2 = "#57e6ff";
// 地图主青（规范 §1 主青 #4FD8FF）：区块选中/轮廓/小地图统一色，与状态绿分开
export let CASE_MAP_ACCENT = "#4fd8ff";
export const CASE_AMBER = "#ffb648";
export const CASE_RED = "#ff5a6a";
// 主题可选的地块填充色板：非空时 decorateMap 的 clean 模式也改用它上色
// （默认主题 = null，即保持 JSON 原始 fill，线上观感不变）
export let CASE_DISTRICT_FILLS = null;
// clean 模式全图统一的顶面 tint（对齐 dqwj-command 参考页 STATUS_TINT.normal：
// 蓝灰 #3a5468 / #375064 / #3e5a70 一族，顶面不按区块变色）
export let CASE_TERRAIN_TINT = "#3a5468";

/**
 * 应用主题的地图色板（只给 src/themes.js 调，其他模块不要直接调）。
 * 传部分字段即可：只覆盖给了的键，没给的保持当前值。
 */
export function setMapPalette(map = {}) {
  if (Array.isArray(map.plantTints) && map.plantTints.length) CASE_PLANT_TINTS = map.plantTints;
  if (Array.isArray(map.zoneTints) && map.zoneTints.length) CASE_ZONE_TINTS = map.zoneTints;
  if (map.mapAccent) CASE_MAP_ACCENT = map.mapAccent;
  if (map.accent2) CASE_ACCENT_2 = map.accent2;
  if (map.terrainTint) CASE_TERRAIN_TINT = map.terrainTint;
  // districtFills 显式支持 null：默认主题要能把非蓝主题的值清掉
  if ("districtFills" in map) CASE_DISTRICT_FILLS = map.districtFills || null;
}

export function caseTintFor(index) {
  return CASE_PLANT_TINTS[((index % CASE_PLANT_TINTS.length) + CASE_PLANT_TINTS.length) % CASE_PLANT_TINTS.length];
}

/** 主题地块色：CASE_DISTRICT_FILLS 非空时按序号取色，否则返回 null（保持原始 fill） */
export function districtThemeFill(index) {
  if (!CASE_DISTRICT_FILLS) return null;
  return CASE_DISTRICT_FILLS[((index % CASE_DISTRICT_FILLS.length) + CASE_DISTRICT_FILLS.length) % CASE_DISTRICT_FILLS.length];
}

/**
 * 状态三态颜色（STYLEGUIDE.md §1 / §7）
 * 只允许这三种状态色，禁止第四种（历史代码里出现过 #ff7a86 这类自造红）。
 */
export const STATUS_COLOR = {
  normal: CASE_ACCENT, // #3cf0b6
  warn: CASE_AMBER, // #ffb648
  limit: CASE_RED, // #ff5a6a
};
/** 取状态色，未知状态回落 normal */
export function statusColor(status) {
  return STATUS_COLOR[status] || STATUS_COLOR.normal;
}
/** 把任意（含自造）状态色归一到三态色板 */
export function normalizeStatus(status) {
  return STATUS_COLOR[status] ? status : "normal";
}

/**
 * 解析配置里的颜色，统一成 0xRRGGBB 数字（喂给 THREE.Color）。
 *
 * 为什么需要它：JSON 里写不了 `0x3cf0b6` 这种字面量，配置只能写成字符串；
 * 而 THREE.Color 只认 CSS 风格（"#3cf0b6" 或 "red"），不认不带 # 的 "3cf0b6"。
 *
 * 接受：
 *   "#3cf0b6" / "3cf0b6" / "3CF0B6"   → 十六进制（6 位）
 *   "#3cb" / "3cb"                     → 三位简写，按 CSS 规则展开成 #33ccbb
 *   0x3cf0b6 / 3993526（数字）         → 直接当 0xRRGGBB
 *   "3993526"（纯十进制字符串）        → 同上
 * 解析不了返回 null（调用方决定回退到 status 色并 warn，绝不静默变成黑色）。
 */
export function parseColor(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0 || value > 0xffffff) return null;
    return Math.round(value) & 0xffffff;
  }
  if (typeof value !== "string") return null;
  const s = value.trim().replace(/^#/, "").replace(/^0x/i, "");
  // 注意顺序：先判断 6 位十六进制，"123456" 这种纯数字串按十六进制理解（配置里就是这么写的）
  if (/^[0-9a-fA-F]{6}$/.test(s)) return parseInt(s, 16);
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    const [r, g, b] = s.split("");
    return parseInt(`${r}${r}${g}${g}${b}${b}`, 16);
  }
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return n <= 0xffffff ? n : null;
  }
  return null;
}
