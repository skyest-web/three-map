/**
 * newmap/core/viewScale.js —— 读取全局缩放系数（--app-scale）并广播变化
 *
 * 为什么需要它：
 *   - DOM 文字靠 body 的 zoom 等比放大，但 WebGL 画布里的文字（canvas 纹理）与渲染缓冲
 *     不受 CSS zoom 影响，必须自己拿到同一个系数，才能在 2K / 4K 下保持同样的字号比例与清晰度；
 *   - 缩放档位只在视口高度跨过 1260 / 1800 时变化，所以监听 resize + 媒体查询即可，
 *     不需要每帧读一次计算样式。
 *
 * 层级：core（不认识板块 / 业务），只读 :root 上的 CSS 变量。
 */

/** 与 src/styles/variables.less 里的分档阈值保持一致（相邻档位中点） */
const BREAKPOINTS = [1260, 1800];

let current = 1;
let installed = false;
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
      console.error("[newmap] viewScale 回调出错", err);
    }
  }
  return current;
}

/** 当前缩放系数（1 / 1.25 / 2） */
export function getViewScale() {
  return current;
}

/** 立刻重读一次 :root 上的 --app-scale（窗口尺寸刚变、但事件还没到时用） */
export function refreshViewScale() {
  return refresh();
}

/** 订阅缩放档位变化；返回取消函数 */
export function onViewScaleChange(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

/**
 * 安装监听（resize + 两条高度媒体查询）。返回卸载函数。
 * 重复调用只会安装一次，第二次返回空卸载函数。
 */
export function watchViewScale() {
  if (installed || typeof window === "undefined") return () => {};
  installed = true;
  refresh();
  const handler = () => refresh();
  window.addEventListener("resize", handler);
  mqs = BREAKPOINTS.map((h) => window.matchMedia(`(min-height: ${h}px)`));
  for (const mq of mqs) mq.addEventListener?.("change", handler);
  return () => {
    installed = false;
    window.removeEventListener("resize", handler);
    for (const mq of mqs) mq.removeEventListener?.("change", handler);
    mqs = [];
  };
}
