/**
 * newmap/world/terrain.js —— 板块层：把地图 JSON 变成一组会「响应」的棱柱
 *
 * 每块区块 = 一个 group（整体抬升/下沉） + 三种材质：
 *   topMat    顶面：等高线 + 指针聚光 + 扫光 + 涟漪
 *   sideMat   侧壁：岩层 + 矿脉流光 + 倒角高光
 *   ribbonMat 轮廓发光带：亮线 + 柔光 + 沿周长跑动的流光 + 「长出来」的生长动画
 *
 * 状态全部走弹簧（core/tween.js），这里只负责「把状态量写进 uniform」，
 * 不做时间判断 —— 悬停/选中/压暗的观感因此在任何帧率下都一致。
 */

import * as THREE from "three";

import { mulberry32, pointInPolygon, polygonsInteriorPoint } from "@/engine/geo.js";

import { CFG } from "../config.js";
import { clamp, createSpring, damp, easeInCubic, easeOutBack, easeOutCubic } from "../core/tween.js";
import {
  offsetRing,
  plateGeometry,
  polysBounds,
  ribbonGeometry,
  ringMiters,
  ringPerimeter,
  simplifyRing,
  toWorldRing,
} from "./geometry.js";
import { RIBBON_FRAG, RIBBON_VERT, SIDE_FRAG, SIDE_VERT, TOP_FRAG, TOP_VERT } from "./shaders.js";
import { NO_PHOTO } from "./photo.js";

const M = CFG.motion;
const P = CFG.plate;

/** 顶面基色：只借区块的色相，饱和/亮度统一，避免原始 SVG 的粉/黄/紫直接上屏 */
function plateColor(fillHex) {
  const base = new THREE.Color(CFG.palette.plate);
  const src = new THREE.Color(fillHex || "#7adcf1");
  const hsl = { h: 0, s: 0, l: 0 };
  src.getHSL(hsl, THREE.SRGBColorSpace);
  const tinted = new THREE.Color().setHSL(hsl.h, 0.38, 0.32, THREE.SRGBColorSpace);
  return base.lerp(tinted, CFG.palette.tintMix);
}

/**
 * @param {object} map 地图 JSON（{ id, title, short, districts:[{id,name,fill,center,polygons}] }）
 * @param {object} [opt]
 * @param {object} [opt.photo] world/photo.js 的返回值（共享 uniform，不传 = 纯程序化顶面）
 */
export function buildTerrain(map, opt = {}) {
  const root = new THREE.Group();
  root.name = `newmap-terrain:${(map && map.id) || "map"}`;

  const srcDistricts = (map && map.districts) || [];

  // ── 归一化：包围盒取所有外环（不是 viewBox，viewBox 带空白边）────
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const d of srcDistricts) {
    for (const p of (d && d.polygons) || []) {
      for (const pt of (p && p.outer) || []) {
        if (pt[0] < minX) minX = pt[0];
        if (pt[0] > maxX) maxX = pt[0];
        if (pt[1] < minY) minY = pt[1];
        if (pt[1] > maxY) maxY = pt[1];
      }
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 100;
    maxY = 100;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const s = CFG.mapSize / Math.max(maxX - minX, maxY - minY, 1e-3);
  const bounds = { w: (maxX - minX) * s, d: (maxY - minY) * s, cx: 0, cz: 0 };
  /** SVG 用户坐标 → 世界坐标的换算参数（建筑 / 标记等「同一张图上的其它东西」都要用同一套） */
  const frame = { cx, cy, s };

  const sharedTime = { value: 0 };
  // 卫星底纹：所有板块的顶面材质共享同一组 uniform 对象，
  // 解码完成后 photo 那边改一次 .value，全场板块同帧生效（不用遍历材质）
  const photoU = (opt.photo && opt.photo.uniforms) || NO_PHOTO.uniforms;
  // 物体空间 xz → 影像 uv：整张影像铺满当前图的包围盒（与旧引擎 texgen 同一套做法）
  const photoRect = new THREE.Vector4(
    -bounds.w / 2,
    -bounds.d / 2,
    1 / Math.max(1e-6, bounds.w),
    1 / Math.max(1e-6, bounds.d),
  );
  const items = [];
  const pickTargets = [];
  const plateMeshes = [];
  const byId = new Map();
  const geometries = [];
  const materials = [];

  srcDistricts.forEach((d, index) => {
    if (!d) return;
    const polys = [];
    for (const p of d.polygons || []) {
      if (!p || !p.outer || p.outer.length < 3) continue;
      const outer = simplifyRing(toWorldRing(p.outer, cx, cy, s), P.simplify * s);
      if (outer.length < 3) continue;
      const holes = [];
      for (const h of p.holes || []) {
        if (!h || h.length < 3) continue;
        const hr = simplifyRing(toWorldRing(h, cx, cy, s), P.simplify * s);
        if (hr.length >= 3) holes.push(hr);
      }
      polys.push({ outer, holes });
    }
    if (!polys.length) return;

    // ── 留缝：每块整体朝板内收 gap，相邻板块之间出现一条缝 ──
    const shapes = polys.map((poly) => {
      const om = ringMiters(poly.outer, true);
      const outer = offsetRing(poly.outer, P.gap, om);
      const holes = poly.holes.map((h) => offsetRing(h, P.gap, ringMiters(h, false)));
      return { outer, holes };
    });

    // ── 中心点：优先用数据给的 center，否则取多边形内部最开阔的点 ──
    let center;
    if (Array.isArray(d.center) && Number.isFinite(d.center[0]) && Number.isFinite(d.center[1])) {
      center = [(d.center[0] - cx) * s, (d.center[1] - cy) * s];
    } else {
      const ip = polygonsInteriorPoint(polys);
      center = ip.point;
    }

    // ── 材质 ─────────────────────────────────────────────
    const accent = new THREE.Color(CFG.palette.accent);
    const base = plateColor(d.fill);
    const topMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedTime,
        uSeed: { value: (index * 0.618) % 1 * 10 },
        uHover: { value: 0 },
        uSelect: { value: 0 },
        uDim: { value: 0 },
        uFade: { value: 1 },
        uBase: { value: base },
        uAccent: { value: accent },
        uBg: { value: new THREE.Color(CFG.palette.bg) },
        uPointer: { value: new THREE.Vector2(center[0], center[1]) },
        uRipple: { value: new THREE.Vector3(0, 0, -100) },
        uRippleAmp: { value: 0 },
        // 卫星底纹（共享引用，见上方 photoU）
        uPhoto: photoU.uPhoto,
        uPhotoMix: photoU.uPhotoMix,
        uPhotoGain: photoU.uPhotoGain,
        uPhotoBias: photoU.uPhotoBias,
        uPhotoReveal: photoU.uPhotoReveal,
        uPhotoBoost: photoU.uPhotoBoost,
        uPhotoClamp: { value: new THREE.Vector2(CFG.photo.gainMin, CFG.photo.gainMax) },
        uPhotoRect: { value: photoRect },
      },
      vertexShader: TOP_VERT,
      fragmentShader: TOP_FRAG,
    });
    const rnd = mulberry32((index + 1) * 7919);
    const depth = P.thickness * (0.95 + rnd() * 0.1);
    const sideMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedTime,
        uTop: { value: 0 },
        uBottom: { value: -(depth + P.bevel * 2) },
        uHover: { value: 0 },
        uSelect: { value: 0 },
        uDim: { value: 0 },
        uFade: { value: 1 },
        uDeep: { value: new THREE.Color(CFG.palette.sideDeep) },
        uMid: { value: new THREE.Color(CFG.palette.sideMid) },
        uTopC: { value: new THREE.Color(CFG.palette.sideTop) },
        uAccent: { value: accent },
        uBg: { value: new THREE.Color(CFG.palette.bg) },
      },
      vertexShader: SIDE_VERT,
      fragmentShader: SIDE_FRAG,
    });
    const perimeter = shapes.reduce((sum, sh) => sum + ringPerimeter(sh.outer), 0);
    const ribbonMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedTime,
        uHover: { value: 0 },
        uSelect: { value: 0 },
        uDim: { value: 0 },
        uFade: { value: 1 },
        uReveal: { value: 0 },
        uRepeat: { value: Math.max(2, Math.round(perimeter / 5.5)) },
        uCore: { value: P.ribbonCore },
        uPhase: { value: rnd() },
        uAccent: { value: accent },
      },
      vertexShader: RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      // 贴着顶面的一层薄带：靠 polygonOffset 压住 z-fighting
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    materials.push(topMat, sideMat, ribbonMat);

    // ── 网格 ─────────────────────────────────────────────
    const group = new THREE.Group();
    group.name = `district:${d.id}`;
    for (const sh of shapes) {
      const geo = plateGeometry(sh.outer, sh.holes, depth, P.bevel);
      geometries.push(geo);
      // ExtrudeGeometry 的 group 0 = 上下盖（顶面），group 1 = 侧壁 + 倒角
      const mesh = new THREE.Mesh(geo, [topMat, sideMat]);
      mesh.userData.pickId = d.id;
      mesh.userData.pickKind = "district";
      mesh.name = `plate:${d.id}`;
      group.add(mesh);
      pickTargets.push(mesh);
      plateMeshes.push(mesh);
    }

    // 发光带的基准环 = 顶面轮廓（板轮廓再朝板内收一个倒角）
    const rings = [];
    for (const sh of shapes) {
      const top = offsetRing(sh.outer, P.bevel, ringMiters(sh.outer, true));
      rings.push({ ring: top, miters: ringMiters(top, true) });
      for (const h of sh.holes) {
        const ht = offsetRing(h, P.bevel, ringMiters(h, false));
        rings.push({ ring: ht, miters: ringMiters(ht, false) });
      }
    }
    const ribbonGeo = ribbonGeometry(rings, {
      inner: P.ribbonInner,
      outer: P.ribbonOuter,
      y: 0.012,
    });
    geometries.push(ribbonGeo);
    const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbon.renderOrder = 4;
    ribbon.name = `ribbon:${d.id}`;
    ribbon.userData.noFit = true;
    group.add(ribbon);

    root.add(group);

    const bb = polysBounds(shapes);
    let radius = 0;
    for (const sh of shapes) {
      for (const p of sh.outer) radius = Math.max(radius, Math.hypot(p[0] - center[0], p[1] - center[1]));
    }

    const it = {
      id: d.id,
      name: d.name || String(d.id),
      index,
      center,
      radius,
      bounds: bb,
      /** 世界坐标下的原始多边形（未留缝），locate() 用它判断一个点落在哪块板上 */
      polys,
      color: base,
      group,
      topMat,
      sideMat,
      ribbonMat,
      sHover: createSpring(0, M.spring),
      sSelect: createSpring(0, M.spring),
      sDim: createSpring(0, M.spring),
      pointer: new THREE.Vector2(center[0], center[1]),
      pointerTarget: new THREE.Vector2(center[0], center[1]),
      delay: 0,
      lift: 0,
      fade: 0,
    };
    items.push(it);
    byId.set(it.id, it);
  });

  // 入场错峰：离地图中心越远越晚，像一圈涟漪从中心荡开
  let maxDist = 1e-6;
  for (const it of items) maxDist = Math.max(maxDist, Math.hypot(it.center[0], it.center[1]));
  for (const it of items) it.delay = P.stagger * (Math.hypot(it.center[0], it.center[1]) / maxDist);

  /** 'in' 入场中 / 'idle' 静止 / 'out' 退场中 */
  let phase = "idle";
  let phaseT = 0;

  function enter() {
    phase = "in";
    phaseT = 0;
    for (const it of items) {
      it.sHover.snap(0);
      it.sSelect.snap(0);
      it.sDim.snap(0);
      it.topMat.uniforms.uRipple.value.z = -100;
      it.topMat.uniforms.uRippleAmp.value = 0;
    }
  }

  function exit() {
    if (phase === "out") return;
    phase = "out";
    phaseT = 0;
  }

  const isSettled = () => phase === "idle";
  const isExited = () => phase === "out" && phaseT > P.exitDur + P.stagger * 0.4;

  function setHover(id) {
    for (const it of items) it.sHover.target = it.id === id ? 1 : 0;
  }

  function setSelected(id) {
    for (const it of items) it.sSelect.target = it.id === id ? 1 : 0;
  }

  /** 传 null = 全部恢复；传 Set = 集合之内的压暗（与 labels / buildings 同一套语义） */
  function setDimmed(idsOrNull) {
    const set = idsOrNull && typeof idsOrNull.has === "function" ? idsOrNull : null;
    for (const it of items) it.sDim.target = set && set.has(it.id) ? 1 : 0;
  }

  /** 指针在板块上的位置（地图根节点局部坐标），光斑会平滑跟过去 */
  function setPointer(id, x, z) {
    const it = byId.get(id);
    if (!it) return;
    it.pointerTarget.set(x, z);
  }

  /** 在某块板上以某点为圆心放一圈涟漪 */
  function ripple(id, x, z, time) {
    const it = byId.get(id);
    if (!it) return;
    it.topMat.uniforms.uRipple.value.set(x, z, time);
    it.topMat.uniforms.uRippleAmp.value = 1;
  }

  function update(dt, elapsed) {
    sharedTime.value = elapsed;
    if (phase !== "idle") phaseT += dt;

    for (const it of items) {
      // ── 入场 / 退场 ──
      let yOff = 0;
      let fade = 0;
      let reveal = 1.06;
      if (phase === "in") {
        const p = clamp((phaseT - it.delay) / P.enterDur, 0, 1);
        yOff = (1 - easeOutBack(p)) * P.riseFrom;
        fade = 1 - easeOutCubic(Math.min(1, p * 1.5));
        reveal = p * 1.08;
      } else if (phase === "out") {
        const p = clamp((phaseT - it.delay * 0.4) / P.exitDur, 0, 1);
        const e = easeInCubic(p);
        yOff = e * P.sinkTo;
        fade = e;
      }

      const h = it.sHover.step(dt);
      const sel = it.sSelect.step(dt);
      const dim = it.sDim.step(dt);

      it.lift = h * M.liftHover + sel * M.liftSelect - dim * M.sinkDim;
      it.fade = fade;
      it.group.position.y = it.lift + yOff;

      it.pointer.x = damp(it.pointer.x, it.pointerTarget.x, M.pointerFollow, dt);
      it.pointer.y = damp(it.pointer.y, it.pointerTarget.y, M.pointerFollow, dt);

      const tu = it.topMat.uniforms;
      tu.uHover.value = h;
      tu.uSelect.value = sel;
      tu.uDim.value = dim;
      tu.uFade.value = fade;
      tu.uPointer.value.copy(it.pointer);

      const su = it.sideMat.uniforms;
      su.uHover.value = h;
      su.uSelect.value = sel;
      su.uDim.value = dim;
      su.uFade.value = fade;

      const ru = it.ribbonMat.uniforms;
      ru.uHover.value = h;
      ru.uSelect.value = sel;
      ru.uDim.value = dim;
      ru.uFade.value = fade;
      ru.uReveal.value = reveal;
    }

    if (phase === "in" && phaseT > P.stagger + P.enterDur) phase = "idle";
  }

  function dispose() {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    root.clear();
    items.length = 0;
    pickTargets.length = 0;
    byId.clear();
  }

  /** 给上层（标签 / 标记 / 相机）用的纯数据视图 */
  const districts = items.map((it) => ({
    id: it.id,
    name: it.name,
    center: it.center,
    radius: it.radius,
    bounds: it.bounds,
    color: it.color,
    item: it,
  }));

  /**
   * 世界坐标（地图根节点局部 xz）落在哪块板上。
   * 落在缝里、地图外、孔洞里都返回 null。
   */
  function locate(x, z) {
    for (const it of items) {
      for (const poly of it.polys) {
        if (!pointInPolygon(x, z, poly.outer)) continue;
        let inHole = false;
        for (const h of poly.holes || []) {
          if (pointInPolygon(x, z, h)) {
            inHole = true;
            break;
          }
        }
        if (!inHole) return it;
      }
    }
    return null;
  }

  return {
    root,
    bounds,
    frame,
    items,
    districts,
    byId,
    locate,
    pickTargets,
    plateMeshes,
    enter,
    exit,
    isSettled,
    isExited,
    setHover,
    setSelected,
    setDimmed,
    setPointer,
    ripple,
    update,
    dispose,
    getState() {
      return {
        phase,
        districts: items.length,
        tris: geometries.reduce((n, g) => n + (g.index ? g.index.count / 3 : g.attributes.position.count / 3), 0),
      };
    },
  };
}
