/**
 * chart/core/scale.js —— 读取全局缩放系数（--app-scale），换算画布像素比
 *
 * 为什么图表需要它：
 *   全站靠 body 的 zoom(--app-scale) 等比放大，DOM 文字与布局自动跟随；
 *   但 ECharts 的画布缓冲尺寸 = 逻辑尺寸 × devicePixelRatio，zoom 不参与其中。
 *   如果只按 window.devicePixelRatio 渲染，2K / 4K 下画布会被 CSS 拉伸 → 文字与细线发糊。
 *   所以像素比必须乘上同一个系数。
 *
 * 层级：core（不认识任何具体图表类型），只读 :root 上的 CSS 变量。
 *
 * 注意：与 src/newmap/core/viewScale.js 是同一套阈值的两份实现 ——
 *   chart 模块不依赖 newmap（依赖方向是 chart → components/layout），
 *   两边阈值都来自 src/styles/variables.less，改分档时两处要一起改。
 */

/** 与 src/styles/variables.less 里的分档阈值保持一致（相邻档位中点） */
const BREAKPOINTS = [1260, 1800];

/** 单个图表画布的像素预算上限：超过就按面积降像素比，避免 4K + DPR2 把显存打爆 */
const MAX_BUFFER_PIXELS = 6e6;

let current = 1;
let refs = 0;
let handler = null;
let mqs = [];
const subs = new Set();

function read() {
  if (typeof document === "undefined" || !document.documentElement) return 1;
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--app-scale");
  const v = parseFloat(raw);
  return Number.isFinite(v) && v > 0 ? v : 1;
}

function refresh() {
  const next = read();
  if (next === current) return current;
  current = next;
  for (const fn of [...subs]) {
    try {
      fn(current);
    } catch (err) {
      console.error("[chart] viewScale 回调出错", err);
    }
  }
  return current;
}

/** 当前缩放系数（1 / 1.25 / 2） */
export function getViewScale() {
  return current;
}

/**
 * 按逻辑尺寸算画布像素比：
 *   基准 = window.devicePixelRatio × --app-scale（zoom 放大后仍要 1:1 物理像素）
 *   再按面积封顶，容器特别大时宁可略糊也不掉帧。
 */
export function getPixelRatio(width, height) {
  const base = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
  const want = base * current;
  const area = Math.max(1, width * height);
  const cap = Math.sqrt(MAX_BUFFER_PIXELS / area);
  return Math.max(0.5, Math.min(want, cap));
}

/** 订阅缩放档位变化；返回取消函数 */
export function onViewScaleChange(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

/**
 * 安装监听（resize + 两条高度媒体查询）。
 * 引用计数：多个图表同时挂载时只有一份监听，最后一个卸载时才真正摘掉。
 */
export function watchViewScale() {
  if (typeof window === "undefined") return () => {};

  if (refs === 0) {
    refresh();
    handler = () => refresh();
    window.addEventListener("resize", handler);
    mqs = BREAKPOINTS.map((h) => window.matchMedia(`(min-height: ${h}px)`));
    for (const mq of mqs) mq.addEventListener?.("change", handler);
  }
  refs++;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    refs--;
    if (refs > 0) return;
    window.removeEventListener("resize", handler);
    for (const mq of mqs) mq.removeEventListener?.("change", handler);
    mqs = [];
    handler = null;
  };
}
