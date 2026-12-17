/**
 * newmap/world/links.js —— 连线图层：建筑 ↔ 建筑、建筑 → 区块 的流动曲线
 *
 * 数据侧早就有 links（src/data/buildings/<id>.json），api/buildings.js 也透出了，
 * 这一层是它的消费方：
 *
 *   - 端点两种：to = 另一栋建筑的 id；toDistrict = 当前图某个区块的 id
 *     （总图上「国网高家变 → 六厂」就是后者：区块还没下钻成建筑，端点只能落在区块中心）。
 *   - 端点高度取建筑「实体件」的顶部中心（buildings.js 创建时量好的 top），
 *     光柱 / 拾取盒 / 状态环这些装饰件不参与 —— 否则线会悬在半空。
 *   - 端点会动：板块悬停抬升 / 选中抬升 / 压暗下沉 / 入场升起 / 退场下沉，
 *     建筑自己还会缩放（入场、悬停、选中）。这里不去每帧重建几何（19 条线 × 4 个几何体
 *     每帧重建太浪费），而是把两端的竖向偏移写进 uniform，**在顶点着色器里沿曲线参数
 *     线性过渡** —— 二次贝塞尔的控制点在正中，端点各偏 dy 时整条曲线正好是这条线性混合，
 *     所以这是精确解而不是近似。
 *   - 入场：从起点向终点「长」出来（uReveal），不是整条线一起淡入。
 *   - 压暗：两端所在区块都被压暗时才跟着退到背景（一端还亮着说明这条线连着当前焦点）。
 *   - 悬停 / 选中：命中任一端的连线提亮并加速。
 *   - 图层关闭：淡出（不是硬切）。
 *
 * 连线组挂在 terrain.root 下，下钻时跟着地图一起缩放平移。
 */

import * as THREE from "three";

import { parseColor } from "@/engine/util.js";

import { CFG } from "../config.js";
import { createSpring } from "../core/tween.js";

const K = CFG.link;

const LINK_VERT = /* glsl */ `
uniform float uDyA;
uniform float uDyB;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  // 两端跟着板块 / 建筑上下动：沿曲线参数线性过渡（见文件头说明，是精确解）
  p.y += mix(uDyA, uDyB, uv.x);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const LINK_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uHot;
uniform float uTime;
uniform float uSpeed;
uniform float uOffset;
uniform float uRepeat;
uniform float uOpacity;
uniform float uHotK;
uniform float uReveal;
varying vec2 vUv;
void main() {
  // x = 沿曲线的归一化长度；uRepeat 控制一圈有几条亮带，uSpeed 控制跑得多快
  float x = fract(vUv.x * uRepeat - uTime * uSpeed + uOffset);
  float band = smoothstep(0.0, 0.09, x) * (1.0 - smoothstep(0.09, 0.28, x));
  float core = smoothstep(0.0, 0.035, x) * (1.0 - smoothstep(0.035, 0.12, x));
  vec3 col = mix(uColor, uHot, clamp(band * 0.5 + uHotK * 0.4, 0.0, 1.0));
  float a = (0.10 + band * 0.55 + core * 0.35) * uOpacity * (1.0 + uHotK * 0.7);
  // 入场：从起点向终点长出来
  a *= 1.0 - smoothstep(uReveal, uReveal + 0.06, vUv.x);
  // 两端收口：管口直接切在屋顶上会像被锯断
  a *= smoothstep(0.0, 0.035, vUv.x) * (1.0 - smoothstep(0.965, 1.0, vUv.x));
  gl_FragColor = vec4(col, a);
}
`;

const colorOf = (v, fallback) => {
  const hex = v === undefined || v === null || v === "" ? null : parseColor(v);
  return new THREE.Color(hex === null || hex === undefined ? fallback : hex);
};

/**
 * @param {object} terrain world/terrain.js 的返回值
 * @param {object} buildings world/buildings.js 的返回值（端点靠它按 id 找建筑）
 * @param {{links?: Array}} [data] @/api/buildings.js 的返回值
 */
export function createLinks(terrain, buildings, data) {
  const group = new THREE.Group();
  group.name = "newmap-links";

  const src = (data && Array.isArray(data.links) ? data.links : []).filter(Boolean);
  const list = [];
  /** 没画出来的连线与原因（getState 里可查；数据与当前图对不上时不该抛错） */
  const skipped = [];
  const seen = new Set();

  // ── 端点 ────────────────────────────────────────────────
  // rest = 静止状态下（板块在 y=0、建筑 1:1）在地图根节点局部坐标里的位置；
  // dy() = 此刻相对静止状态偏了多少（板块抬升/下沉 + 建筑自身缩放带来的顶部变化）。
  function buildingNode(b) {
    return {
      kind: "building",
      id: b.id,
      /** 它所在的区块（地图外的建筑没有归属，传 null） */
      districtId: b.hostId,
      rest: new THREE.Vector3(b.wx, b.group.position.y + b.top, b.wz),
      dy: () => (b.item ? b.item.group.position.y : 0) + (b.group.scale.x - 1) * b.top,
      dim: () => (b.item ? b.item.sDim.x : 0),
      delay: b.item ? b.item.delay : 0,
    };
  }

  function districtNode(it) {
    return {
      kind: "district",
      id: `district:${it.id}`,
      districtId: it.id,
      rest: new THREE.Vector3(it.center[0], K.districtLift, it.center[1]),
      dy: () => it.group.position.y,
      dim: () => it.sDim.x,
      delay: it.delay,
    };
  }

  function resolve(l) {
    const from = buildings.byId.get(l.from);
    if (!from) return { reason: "from-missing" };
    let to;
    if (l.to) {
      const tb = buildings.byId.get(l.to);
      if (!tb) return { reason: "to-missing" };
      to = buildingNode(tb);
    } else if (l.toDistrict) {
      const it = terrain.byId.get(l.toDistrict);
      if (!it) return { reason: "district-missing" };
      to = districtNode(it);
    } else {
      return { reason: "invalid-item" };
    }
    const a = buildingNode(from);
    if (a.id === to.id) return { reason: "same-node" };
    // 无向去重：A→B 与 B→A 是同一条物理连接
    const key = [a.id, to.id].sort().join("|");
    if (seen.has(key)) return { reason: "duplicate" };
    seen.add(key);
    return { a, b: to };
  }

  src.forEach((l, index) => {
    const r = resolve(l);
    if (r.reason) {
      skipped.push({ from: l.from, to: l.to || null, toDistrict: l.toDistrict || null, reason: r.reason });
      return;
    }
    const { a, b } = r;
    const dist = a.rest.distanceTo(b.rest);
    if (!(dist > K.minLength)) {
      skipped.push({ from: l.from, to: l.to || null, toDistrict: l.toDistrict || null, reason: "too-short" });
      return;
    }

    const lift = Number.isFinite(l.lift) ? l.lift : Math.max(K.liftMin, dist * K.liftK);
    const radius = Number.isFinite(l.radius)
      ? l.radius
      : THREE.MathUtils.clamp(dist * K.radiusK, K.radiusMin, K.radiusMax);

    // 拱形：控制点在两端正中、抬高 lift（太矮会在中间穿模，太高会飞出画面）
    const curve = new THREE.QuadraticBezierCurve3(
      a.rest.clone(),
      new THREE.Vector3((a.rest.x + b.rest.x) / 2, Math.max(a.rest.y, b.rest.y) + lift, (a.rest.z + b.rest.z) / 2),
      b.rest.clone(),
    );
    const geo = new THREE.TubeGeometry(curve, K.segments, radius, K.radial, false);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: colorOf(l.color, K.color) },
        uHot: { value: new THREE.Color(K.hot) },
        uTime: { value: 0 },
        uSpeed: { value: Number.isFinite(l.speed) ? l.speed : K.speed },
        uOffset: { value: (index * 0.37) % 1 },
        uRepeat: { value: Number.isFinite(l.repeat) ? l.repeat : K.repeat },
        uOpacity: { value: 0 },
        uHotK: { value: 0 },
        uReveal: { value: 0 },
        uDyA: { value: 0 },
        uDyB: { value: 0 },
      },
      vertexShader: LINK_VERT,
      fragmentShader: LINK_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `link:${a.id}->${b.id}`;
    mesh.renderOrder = 5;
    mesh.visible = false;
    group.add(mesh);

    list.push({
      index,
      from: l.from,
      to: l.to || null,
      toDistrict: l.toDistrict || null,
      a,
      b,
      mesh,
      mat,
      curve,
      dist,
      speed: mat.uniforms.uSpeed.value,
      opacity: Number.isFinite(l.opacity) ? l.opacity : K.opacity,
      // 等两端的板块 / 建筑都长出来之后再长线
      appearAt: CFG.building.enterDelay + Math.max(a.delay, b.delay) * 0.8 + K.enterDelay + (index % 6) * 0.04,
      sVis: createSpring(0, { stiffness: 90, damping: 18 }),
      sHot: createSpring(0, CFG.motion.spring),
      vis: 0,
    });
  });

  let visible = true;
  let timer = 0;
  let entering = true;

  return {
    group,
    list,
    skipped,

    /** 重新开始入场（换图后调用） */
    enter() {
      timer = 0;
      entering = true;
      for (const l of list) {
        l.sVis.snap(0);
        l.sHot.snap(0);
      }
    },

    setVisible(on) {
      visible = !!on;
    },

    /**
     * 悬停 / 选中提亮：命中任一端就提亮这条连线。
     * @param {string|null} buildingId 建筑 id
     * @param {string|null} districtId 区块 id（建筑按它所在的区块算）
     */
    setHighlight(buildingId, districtId) {
      for (const l of list) {
        const hit =
          (!!buildingId && (l.a.id === buildingId || l.b.id === buildingId)) ||
          (!!districtId && (l.a.districtId === districtId || l.b.districtId === districtId));
        l.sHot.target = hit ? 1 : 0;
      }
    },

    update(dt, elapsed) {
      timer += dt;
      for (const l of list) {
        l.sVis.target = visible && (!entering || timer > l.appearAt) ? 1 : 0;
        const v = l.sVis.step(dt);
        const hot = l.sHot.step(dt);
        l.vis = v;
        // 两端都被压暗才退到背景：一端还亮着说明这条线连着当前焦点
        const dim = Math.min(l.a.dim(), l.b.dim());

        const u = l.mat.uniforms;
        u.uTime.value = elapsed;
        u.uSpeed.value = l.speed * (1 + K.hotSpeed * hot);
        u.uDyA.value = l.a.dy();
        u.uDyB.value = l.b.dy();
        u.uHotK.value = hot;
        u.uReveal.value = v * 1.08;
        u.uOpacity.value = l.opacity * (1 - K.dimFade * dim);
        l.mesh.visible = v > 0.01 && u.uOpacity.value > 0.005;
      }
      if (entering && timer > CFG.building.enterDelay + K.enterDelay + 1.6) entering = false;
    },

    dispose() {
      if (group.parent) group.parent.remove(group);
      for (const l of list) {
        l.mesh.geometry.dispose();
        l.mat.dispose();
      }
      group.clear();
      list.length = 0;
      skipped.length = 0;
      seen.clear();
    },

    getState() {
      return {
        count: list.length,
        declared: src.length,
        visible,
        drawn: list.filter((l) => l.vis > 0.5).length,
        skipped: skipped.map((s) => ({ ...s })),
        endpoints: list.map((l) => ({ from: l.a.id, to: l.b.id, length: +l.dist.toFixed(2) })),
      };
    },
  };
}
