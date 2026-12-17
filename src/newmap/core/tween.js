/**
 * newmap/core/tween.js —— 补间 / 弹簧 / 阻尼（纯函数，不依赖 three）
 *
 * 交互手感全部建立在这三个原语上：
 *   damp()   —— 指数阻尼跟随（相机、指针光斑）
 *   spring() —— 二阶弹簧（悬停 / 选中 / 压暗，带一点过冲，比线性插值「有肉感」）
 *   ease*()  —— 飞行 / 入场退场的缓动曲线
 */

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const saturate = (v) => clamp(v, 0, 1);

export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInCubic = (t) => t * t * t;
export const easeOutQuint = (t) => 1 - Math.pow(1 - t, 5);
export const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

/** 帧率无关的指数阻尼：lambda 越大跟得越紧 */
export function damp(cur, target, lambda, dt) {
  return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
}

/** 把角度差规整到 (-π, π]，用于「走最短弧」的方位角插值 */
export function shortestAngle(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * 二阶弹簧（半隐式欧拉 + 固定子步，低帧率下也不会发散）。
 * @param {number} x 初始值
 * @param {{stiffness?:number, damping?:number}} [opt]
 */
export function createSpring(x = 0, opt = {}) {
  const stiffness = opt.stiffness ?? 150;
  const damping = opt.damping ?? 21;
  const s = {
    x,
    v: 0,
    target: x,
    /** 推进一帧，返回当前值 */
    step(dt) {
      const steps = Math.max(1, Math.min(8, Math.ceil(dt / 0.006)));
      const h = dt / steps;
      for (let i = 0; i < steps; i += 1) {
        const a = (s.target - s.x) * stiffness - s.v * damping;
        s.v += a * h;
        s.x += s.v * h;
      }
      if (Math.abs(s.target - s.x) < 1e-4 && Math.abs(s.v) < 1e-3) {
        s.x = s.target;
        s.v = 0;
      }
      return s.x;
    },
    /** 直接落位（切图 / 重置时用，避免从旧值弹过来） */
    snap(v) {
      s.x = v;
      s.target = v;
      s.v = 0;
    },
    get settled() {
      return s.x === s.target && s.v === 0;
    },
  };
  return s;
}
