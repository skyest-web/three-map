/**
 * chart/core/theme.js —— 三个图表组件共用的默认配置
 *
 * 只放「与具体图表类型无关」的部分：色板、字号、3D 场景、提示框、动画节奏。
 * 各图表组件在此基础上补自己的 series / axis，再把用户传入的 option 深合并上去。
 *
 * 尺寸约定（与 src/components 一致）：
 *   全部写 1K 基准 px，随 body 的 zoom(--app-scale) 等比放大，组件内不写 vh / vw。
 *   字号层级：图表内文字 ≤ 10px < 单位 11px < 模块标题 13px < 地图标题 15px，
 *   图表文字任何情况下都不得超过模块标题。
 *
 * 配色说明：
 *   默认 5 色，色相互相拉开（青 / 橙 / 紫 / 玫 / 灰蓝），刻意不用红绿直接对比。
 *   **未做色盲仿真验证** —— 配色只是「看起来可区分」，不能当作已通过无障碍检查；
 *   正式使用前请配合图例文字与提示框一起核对，必要时传 color 覆盖。
 */

export const DEFAULT_COLORS = ["#58e8ff", "#f5a524", "#a78bfa", "#fb7185", "#8fa3b8"];

/** 舞台令牌兜底值（脱离 .nm-stage 单独使用时也不至于没颜色） */
export const TOKENS = {
  text: "#e9fbff",
  sub: "#7da6b5",
  line: "rgba(88, 232, 255, 0.16)",
  lineHi: "rgba(88, 232, 255, 0.42)",
  panel: "rgba(4, 19, 29, 0.62)",
  cyan: "#58e8ff",
};

/** 图表内字号（1K 基准 px） */
export const FONT = {
  family: '"Microsoft YaHei", "微软雅黑", "PingFang SC", sans-serif',
  axis: 10,
  label: 10,
  tooltip: 11,
  legend: 11,
  title: 12,
};

/** 动画节奏：入场慢一点更有层次，数据更新快一点不拖沓 */
export const MOTION = {
  duration: 900,
  durationUpdate: 500,
  easing: "cubicOut",
  easingUpdate: "cubicOut",
};

/** 把 color prop 归一成数组 */
export function toColorArray(color, fallback = DEFAULT_COLORS) {
  if (Array.isArray(color) && color.length) return color;
  if (typeof color === "string" && color) return [color];
  return fallback;
}

/** 系统是否开了「减少动态效果」；图表动画据此关闭 */
let reducedMotionQuery = null;
export function prefersReducedMotion() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  if (!reducedMotionQuery) reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  return reducedMotionQuery.matches;
}

/** 简易深合并：数组整体替换，对象逐键递归，其余直接覆盖 */
export function deepMerge(base, patch) {
  if (patch === undefined) return base;
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return patch;
  const out = base && typeof base === "object" && !Array.isArray(base) ? { ...base } : {};
  for (const key of Object.keys(patch)) {
    out[key] = deepMerge(out[key], patch[key]);
  }
  return out;
}

/**
 * 3D 坐标系 + 光照 + 视角的公共部分。
 *
 * 盒子尺寸用固定场景单位：grid3D 的相机按盒子自动取景，
 * 容器宽高变化由 ECharts 的 resize 负责，不需要我们按容器重算盒子。
 */
export function baseGrid3D() {
  return {
    boxWidth: 100,
    boxDepth: 64,
    boxHeight: 60,
    // 轴线 / 网格压暗：3D 场景里它们是「容器」，不该抢数据的注意力
    axisLine: { lineStyle: { color: TOKENS.lineHi, width: 1 } },
    axisTick: { show: false },
    axisLabel: {
      margin: 6,
      textStyle: { color: TOKENS.sub, fontSize: FONT.axis, fontFamily: FONT.family },
    },
    splitLine: { lineStyle: { color: TOKENS.line, width: 1 } },
    splitArea: { show: false },
    // 轴指示器：line3D / surface 悬停时会派发 grid3DShowAxisPointer。
    // 只留指示线，标签关掉 —— 标签会压在坐标轴刻度上，而数值已经由提示框给出。
    axisPointer: {
      show: true,
      lineStyle: { color: TOKENS.lineHi, width: 1 },
      label: { show: false },
    },
    light: {
      main: { alpha: 38, beta: -32, intensity: 1.05 },
      ambient: { intensity: 0.42 },
    },
    viewControl: {
      alpha: 22,
      beta: 38,
      distance: 190,
      minDistance: 70,
      maxDistance: 360,
      autoRotate: false,
      damping: 0.85,
    },
    // 后处理默认关闭：bloom 是全屏额外一遍渲染，4K 下代价明显，需要时由 glow prop 打开
    postEffect: { enable: false },
  };
}

/** 打开后处理发光（glow prop 为 true 时用） */
export function glowPostEffect() {
  return {
    enable: true,
    bloom: { enable: true, intensity: 0.35 },
    FXAA: { enable: true },
  };
}

/** 三个轴共用的外观 */
export function axis3D(type, extra = {}) {
  return {
    type,
    // echarts-gl 给每个轴默认加了 name: 'X' / 'Y' / 'Z'，这里关掉（单位由 tooltip 与面板标题给出）
    name: "",
    nameTextStyle: { color: TOKENS.sub, fontSize: FONT.axis, fontFamily: FONT.family },
    axisLine: { show: true, lineStyle: { color: TOKENS.lineHi, width: 1 } },
    axisTick: { show: false },
    axisLabel: {
      show: true,
      margin: 6,
      textStyle: { color: TOKENS.sub, fontSize: FONT.axis, fontFamily: FONT.family },
    },
    splitLine: { show: type === "value", lineStyle: { color: TOKENS.line, width: 1 } },
    splitArea: { show: false },
    ...extra,
  };
}

/** 完全隐藏一个轴（环形图这类不需要坐标轴的场景用） */
export function hiddenAxis3D(type, extra = {}) {
  return {
    type,
    show: false,
    name: "",
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { show: false },
    splitLine: { show: false },
    splitArea: { show: false },
    ...extra,
  };
}

/** 提示框公共样式；tooltip prop 传 false 时整个不显示 */
export function baseTooltip(enabled) {
  if (!enabled) return { show: false };
  return {
    show: true,
    trigger: "item",
    // 不 appendToBody：body 上有 zoom，弹到 body 会与容器坐标系错位
    appendToBody: false,
    confine: true,
    backgroundColor: "rgba(4, 19, 29, 0.92)",
    borderColor: TOKENS.lineHi,
    borderWidth: 1,
    padding: [6, 10],
    textStyle: { color: TOKENS.text, fontSize: FONT.tooltip, fontFamily: FONT.family },
    extraCssText: "border-radius: 4px; box-shadow: 0 6px 20px rgba(0,0,0,0.45); backdrop-filter: blur(6px);",
  };
}

/** 标题：默认不显示（ChartPanel 已经有标题栏），需要时传 title */
export function baseTitle(title) {
  if (!title) return { show: false };
  return {
    show: true,
    text: title,
    left: 8,
    top: 4,
    textStyle: { color: TOKENS.text, fontSize: FONT.title, fontWeight: 600, fontFamily: FONT.family },
  };
}

/** 图例：放在右上角，字号不超过模块标题 */
export function baseLegend(show, data) {
  if (!show) return { show: false };
  return {
    show: true,
    data,
    right: 8,
    top: 4,
    itemWidth: 10,
    itemHeight: 6,
    itemGap: 10,
    textStyle: { color: TOKENS.sub, fontSize: FONT.legend, fontFamily: FONT.family },
  };
}

/** 数值格式化：保留有效小数，不补单位（单位由调用方给，没给就不显示） */
export function formatValue(v, digits) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  if (typeof digits === "number") return v.toFixed(digits);
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

/** 提示框里的一行：名称 + 数值 + 单位（单位为空则省略） */
export function tooltipRow(name, value, unit, color) {
  const dot = color ? `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px;background:${color}"></span>` : "";
  const unitText = unit ? ` ${unit}` : "";
  return `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;line-height:1.7">
    <span>${dot}${name}</span><span style="font-weight:600">${value}${unitText}</span>
  </div>`;
}
