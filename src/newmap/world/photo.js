/**
 * newmap/world/photo.js —— 真实卫星底纹（大庆，src/assets/terrain-daqing.jpg）
 *
 * 为什么需要它：顶面原本是纯程序化的噪声等高线，视觉上是「抽象地形」，
 * 缺少真实地表的结构（农田条带、泡沼、路网、村镇肌理）。把真实影像当底纹叠进去，
 * 只借**肌理**（亮度起伏），不追求与 SVG 示意图几何对位 —— 示意图本身不是地理投影。
 *
 * 与旧引擎 texgen.js 的关系：处理思路一致（青绿 → 蓝灰、亮度调制、悬停混真实色），
 * 但旧引擎是「按区块烘一张 canvas 纹理」，这里是「一张共享纹理 + 着色器按坐标采样」：
 *   - 换图 / 下钻不需要重烘；
 *   - 所有板块共用同一份 uniform 对象，解码完成后改一次 .value 全场生效；
 *   - 着色器里按物体空间坐标取 uv，板块抬升、下钻缩放都不会让纹理错位。
 *
 * 层级：world 层，不认识相机 / vue / store。
 */

import * as THREE from "three";

import photoUrl from "@/assets/terrain-daqing.jpg";

import { CFG } from "../config.js";

const K = CFG.photo;

/** 1×1 占位纹理：解码完成前 sampler 也要有合法绑定 */
function placeholderTexture() {
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

/** 没有传 photo 时的兜底（纹理不参与，mix 恒为 0） */
export const NO_PHOTO = {
  uniforms: {
    uPhoto: { value: null },
    uPhotoMix: { value: 0 },
    uPhotoGain: { value: 0 },
    uPhotoBias: { value: 0 },
    uPhotoReveal: { value: 0 },
    uPhotoBoost: { value: 0 },
  },
  update() {},
  dispose() {},
};

/**
 * 创建并异步加载卫星底纹。
 * @returns {{
 *   uniforms: Record<string, {value:any}>,
 *   ready: boolean,
 *   failed: boolean,
 *   setAnisotropy: (n:number)=>void,
 *   update: (dt:number)=>void,
 *   getState: ()=>object,
 *   dispose: ()=>void
 * }}
 */
export function createPhoto() {
  const placeholder = placeholderTexture();
  // 这些 uniform 对象会被所有板块的顶面材质**共享引用**，
  // 所以这里改一次 .value，全场板块同帧生效（不需要遍历材质）。
  const uniforms = {
    uPhoto: { value: placeholder },
    /** 0 = 还没解码好（或解码失败），1 = 已叠上；由 update() 平滑淡入 */
    uPhotoMix: { value: 0 },
    uPhotoGain: { value: K.gain },
    uPhotoBias: { value: K.bias },
    uPhotoReveal: { value: K.reveal },
    uPhotoBoost: { value: K.boost },
  };

  let texture = null;
  let ready = false;
  let failed = false;
  let disposed = false;
  let meanLum = 0;

  const img = new Image();
  img.onload = () => {
    if (disposed) return;
    try {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) throw new Error("空影像");

      // 青绿 → 蓝灰：保留亮度结构（肌理），只换色相。
      // 不换的话悬停时混进来的照片色会把板块拉回绿色，与「蓝色指挥中心」的调子冲突。
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0, w, h);
      const data = g.getImageData(0, 0, w, h);
      const px = data.data;
      const [tr, tg, tb] = K.tint;
      // 顺手统计转换后的平均亮度：调制基准用它，整体亮度不会被带偏
      let sum = 0;
      for (let i = 0; i < px.length; i += 4) {
        const l = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
        px[i] = Math.min(255, l * tr);
        px[i + 1] = Math.min(255, l * tg);
        px[i + 2] = Math.min(255, l * tb);
        sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      }
      g.putImageData(data, 0, 0);
      const mean = sum / (px.length / 4) / 255;
      if (Number.isFinite(mean) && mean > 0) {
        uniforms.uPhotoBias.value = mean;
        meanLum = mean;
      }

      texture = new THREE.CanvasTexture(c);
      // 刻意用 NoColorSpace：着色器里按「显示空间」取亮度，
      // 这样 gain / bias 才能沿用旧引擎 texgen 里标定好的那套数值。
      texture.colorSpace = THREE.NoColorSpace;
      texture.wrapS = THREE.ClampToEdgeWrapping;
      texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.anisotropy = K.anisotropy;
      texture.needsUpdate = true;

      uniforms.uPhoto.value = texture;
      ready = true;
    } catch (err) {
      failed = true;
      console.warn("[newmap] 卫星底纹解码失败，退回纯程序化顶面", err);
    }
  };
  img.onerror = () => {
    failed = true;
    console.warn("[newmap] 卫星底纹加载失败，退回纯程序化顶面");
  };
  img.src = photoUrl;

  return {
    uniforms,
    get ready() {
      return ready;
    },
    get failed() {
      return failed;
    },
    /** 斜视时靠各向异性过滤保住清晰度；由上层按 renderer 能力设置上限 */
    setAnisotropy(n) {
      if (!texture || !Number.isFinite(n)) return;
      texture.anisotropy = Math.max(1, Math.min(K.anisotropy, n));
      texture.needsUpdate = true;
    },
    /** 解码完成后平滑淡入，而不是「啪」地换一张脸 */
    update(dt) {
      const target = ready ? 1 : 0;
      if (uniforms.uPhotoMix.value === target) return;
      const k = 1 - Math.exp(-K.fadeRate * dt);
      uniforms.uPhotoMix.value += (target - uniforms.uPhotoMix.value) * k;
      if (Math.abs(target - uniforms.uPhotoMix.value) < 0.002) uniforms.uPhotoMix.value = target;
    },
    getState() {
      return {
        ready,
        failed,
        mix: +uniforms.uPhotoMix.value.toFixed(3),
        bias: +uniforms.uPhotoBias.value.toFixed(4),
        meanLum: +meanLum.toFixed(4),
        size: texture ? [texture.image.width, texture.image.height] : null,
      };
    },
    dispose() {
      disposed = true;
      img.onload = null;
      img.onerror = null;
      texture?.dispose();
      placeholder.dispose();
      uniforms.uPhoto.value = null;
    },
  };
}
