/**
 * shadowTexture.js —— 贴地软阴影贴图（radial gradient）
 *
 * 为什么单独一个文件：这张贴图是「所有建筑共用」的，必须缓存；
 * 放在 index.js 里会让每次 createBuilding 都重新画一次 canvas。
 */

import * as THREE from "three";

let TEX = null;

/** 128×128 径向渐变：中心 α0.9 → 0.42 处 0.4 → 边缘透明 */
export function getShadowTexture() {
  if (TEX) return TEX;
  const S = 128;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, "rgba(0,0,0,0.9)");
  g.addColorStop(0.42, "rgba(0,0,0,0.4)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  TEX = new THREE.CanvasTexture(canvas);
  TEX.colorSpace = THREE.SRGBColorSpace;
  return TEX;
}
