/**
 * newmap/world/env.js —— 环境层：天空渐变 / 闪烁星点 / 地面网格 / 板底辉光 / 暗海底面
 *
 * 与旧引擎 env.js 的取舍差异：
 *   - 网格改成一张「着色器平面」：线宽按 fwidth 抗锯齿、径向淡出、带向外扩散的脉冲环，
 *     比 LineSegments 细线更稳（远看不闪）也更有层次；
 *   - 星点带相位闪烁（旧实现是静态点）；
 *   - 多一层「暗海底面」：板块入场/退场时沉到它下面就看不见了，
 *     这样换图过渡不需要给板块开透明（避免半透明排序问题）。
 */

import * as THREE from "three";

import { CFG } from "../config.js";
import { GRID_FRAG, GRID_VERT, STAR_FRAG, STAR_VERT } from "./shaders.js";

const ABYSS_Y = -(CFG.plate.thickness + CFG.plate.abyssDrop);

function radialTexture(stops, size = 256) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  for (const [pos, color] of stops) grd.addColorStop(pos, color);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createEnv(scene) {
  const group = new THREE.Group();
  group.name = "newmap-env";
  const disposables = [];

  // ── 天空渐变球 ───────────────────────────────────────
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(540, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vP;
        void main() {
          vP = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vP;
        void main() {
          vec3 n = normalize(vP);
          float h = n.y;
          vec3 bot = vec3(0.004, 0.014, 0.032);
          vec3 mid = vec3(0.016, 0.066, 0.130);
          vec3 top = vec3(0.003, 0.010, 0.028);
          vec3 c = mix(bot, mid, smoothstep(-0.4, 0.02, h));
          c = mix(c, top, smoothstep(0.08, 0.72, h));
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  sky.renderOrder = -20;
  group.add(sky);
  disposables.push(sky.geometry, sky.material);

  // ── 星点（带相位闪烁）────────────────────────────────
  const STAR_COUNT = 900;
  const pos = new Float32Array(STAR_COUNT * 3);
  const phase = new Float32Array(STAR_COUNT);
  const size = new Float32Array(STAR_COUNT);
  for (let i = 0; i < STAR_COUNT; i += 1) {
    const r = 200 + Math.random() * 330;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(THREE.MathUtils.randFloat(0.06, 0.92));
    pos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
    pos[i * 3 + 1] = Math.cos(ph) * r * 0.55 + 12;
    pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
    phase[i] = Math.random();
    size[i] = 0.8 + Math.random() * 1.9;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
  starGeo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  const starMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uScale: { value: 1.6 },
      uOpacity: { value: 0.62 },
      uColor: { value: new THREE.Color("#9fd0ff") },
    },
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.renderOrder = -18;
  group.add(stars);
  disposables.push(starGeo, starMat);

  // ── 暗海底面：中心不透明、边缘融进天空 ────────────────
  const abyssTex = radialTexture([
    [0, "rgba(2,9,19,1)"],
    [0.55, "rgba(2,9,19,0.96)"],
    [1, "rgba(2,9,19,0)"],
  ]);
  const abyss = new THREE.Mesh(
    new THREE.CircleGeometry(260, 72),
    new THREE.MeshBasicMaterial({
      map: abyssTex,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  abyss.rotation.x = -Math.PI / 2;
  abyss.position.y = ABYSS_Y;
  abyss.renderOrder = -10;
  group.add(abyss);
  disposables.push(abyss.geometry, abyss.material, abyssTex);

  // ── 地面网格（着色器平面）─────────────────────────────
  const gridMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uRadius: { value: 62 },
      uOpacity: { value: 1 },
      uColor: { value: new THREE.Color(CFG.palette.grid) },
    },
    vertexShader: GRID_VERT,
    fragmentShader: GRID_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), gridMat);
  grid.rotation.x = -Math.PI / 2;
  grid.position.y = ABYSS_Y + 0.02;
  grid.renderOrder = -8;
  group.add(grid);
  disposables.push(grid.geometry, gridMat);

  // ── 板底辉光 ─────────────────────────────────────────
  const glowTex = radialTexture([
    [0, "rgba(120,190,255,0.55)"],
    [0.45, "rgba(40,120,190,0.16)"],
    [1, "rgba(0,0,0,0)"],
  ]);
  const glowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0x2f7bff,
    transparent: true,
    opacity: 0.3,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(64, 64), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = ABYSS_Y + 0.05;
  glow.renderOrder = -6;
  group.add(glow);
  disposables.push(glow.geometry, glowMat, glowTex);

  scene.add(group);

  let gridTarget = 1;

  return {
    group,
    /** 网格图层开关：透明度做平滑过渡 */
    setGridVisible(on) {
      gridTarget = on ? 1 : 0;
      grid.visible = true;
    },
    setPixelRatio(pr) {
      starMat.uniforms.uScale.value = 1.6 * pr;
    },
    update(dt, elapsed) {
      starMat.uniforms.uTime.value = elapsed;
      gridMat.uniforms.uTime.value = elapsed;
      const k = 1 - Math.exp(-7 * dt);
      gridMat.uniforms.uOpacity.value += (gridTarget - gridMat.uniforms.uOpacity.value) * k;
      // 板底辉光缓慢呼吸
      glowMat.opacity = 0.26 + 0.06 * Math.sin(elapsed * 0.9);
    },
    dispose() {
      scene.remove(group);
      for (const d of disposables) d.dispose?.();
    },
  };
}
