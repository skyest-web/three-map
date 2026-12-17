/**
 * windCluster.js —— HTML 模式风电簇：3 台风机一组。
 *
 * 复用 windmill.js 的 buildTurbine，只是换布局并统一转发动画。
 * 仍然只动 building 目录，不依赖外部引擎。
 */
import { buildTurbine } from "./windmill.js";

/** 三机一簇，位置/缩放/朝向都用相对 r 的倍数 */
const LAYOUT = [
  { x: -0.42, y: 0.1, z: 0.18, scale: 0.62, rot: 0.25, spin: 0.9 },
  { x: 0.08, y: 0.1, z: -0.34, scale: 0.74, rot: -0.35, spin: 1.0 },
  { x: 0.5, y: 0.1, z: 0.28, scale: 0.58, rot: 0.5, spin: 1.1 },
];

export function buildWindCluster(kit, recipe) {
  const turbines = LAYOUT.map((p) => buildTurbine(kit, p));
  return {
    update(time) {
      for (const t of turbines) t.update(time);
    },
  };
}
