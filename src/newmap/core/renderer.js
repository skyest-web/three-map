/**
 * newmap/core/renderer.js —— 渲染器 / 相机 / 后期（泛光）/ 尺寸自适应
 *
 * 与旧引擎 renderer.js 的差异（都是「观感」层面的取舍）：
 *   - 色调映射改成 NoToneMapping：合成链末尾仍走 OutputPass 做 sRGB 转换，
 *     但不再过 ACES —— 板块顶面的等高线、描边亮线都是「要按设计色出图」的元素，
 *     ACES 会把它们压灰、并且让暗部与背景的层次糊在一起。
 *   - 泛光强度更高、阈值更低：让「描边流光 / 光柱 / 涟漪」真正发光，而不是只有几条细线。
 *   - 像素预算按面积封顶（4K + DPR2 时自动降 DPR），避免大屏显存爆掉。
 */

import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

import { CFG } from "../config.js";
import { getViewScale, onViewScaleChange, refreshViewScale } from "./viewScale.js";

export function createRenderer(host) {
  const width = Math.max(1, host.clientWidth);
  const height = Math.max(1, host.clientHeight);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    stencil: false,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(CFG.palette.bg, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(CFG.palette.bg);

  const camera = new THREE.PerspectiveCamera(CFG.camera.fov, width / height, CFG.camera.near, CFG.camera.far);

  // ── 后期：MSAA 离屏目标 + 泛光 + 输出 ─────────────────────
  // 过 composer 之后 renderer 的 antialias 就失效了，描边是屏幕空间细线，
  // 不显式给 samples 就是一排锯齿。
  const msaa = Math.min(CFG.post.msaaSamples, renderer.capabilities.maxSamples || 0);
  const composerTarget = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    samples: msaa,
  });
  const composer = new EffectComposer(renderer, composerTarget);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    CFG.post.bloom.strength,
    CFG.post.bloom.radius,
    CFG.post.bloom.threshold,
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  /** 光效图层开关：泛光强度做平滑过渡（由调用方每帧推进） */
  let bloomTarget = CFG.post.bloom.strength;
  function setBloom(on) {
    bloomTarget = on ? CFG.post.bloom.strength : 0;
  }
  function updateBloom(dt) {
    const k = 1 - Math.exp(-6 * dt);
    bloomPass.strength += (bloomTarget - bloomPass.strength) * k;
  }

  function render() {
    composer.render();
  }

  // ── 尺寸自适应 ─────────────────────────────────────────
  const ro = new ResizeObserver(() => resize());
  ro.observe(host);
  const onWindowResize = () => resize();
  window.addEventListener("resize", onWindowResize);

  function resize() {
    refreshViewScale();
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    // 画布的 CSS 尺寸是「逻辑画布」（视口 / --app-scale），视觉尺寸还要再乘 --app-scale。
    // 像素比必须把这个系数算进去，否则 2K / 4K 下缓冲只有逻辑分辨率，
    // 画布文字与描边细线会被拉伸糊掉（这正是「文字分辨率没随高度变化」的根因）。
    const dpr = (window.devicePixelRatio || 1) * getViewScale();
    const prByArea = Math.sqrt(CFG.post.maxBufferPixels / (w * h));
    const pr = Math.min(dpr, CFG.post.maxPixelRatio, Math.max(0.5, prByArea));
    renderer.setPixelRatio(pr);
    // 第三个参数必须是 true：只改 canvas 缓冲尺寸不同步 CSS 尺寸的话，
    // 高分屏上画布会变成宿主的 2 倍大、画面直接溢出
    renderer.setSize(w, h, true);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    return { w, h, pr };
  }
  resize();

  // 缩放档位切换（视口高度跨过 1260 / 1800）时重算缓冲尺寸
  const offViewScale = onViewScaleChange(() => resize());

  function dispose() {
    offViewScale();
    ro.disconnect();
    window.removeEventListener("resize", onWindowResize);
    composer.dispose?.();
    renderer.dispose();
    if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
  }

  return { renderer, scene, camera, bloomPass, render, resize, setBloom, updateBloom, dispose };
}
