/**
 * newmap/world/buildings.js —— 建筑图层
 *
 * 建筑本体复用 @/engine/building 的配方体系（hub / station / control / solar /
 * storage / windmill / gateway / nationalStation / solarCluster / windCluster …），
 * 这一层只负责「把它们放到地图上，并让它们跟着地图一起动」：
 *
 *   - 落位：数据里的 x / y 是 SVG 用户单位，用 terrain.frame 换算（与板块同一套换算）；
 *     meta.districtId 指向它所在的区块 —— 建筑直接挂到那个区块的 group 下，
 *     所以板块悬停抬升 / 选中抬升 / 压暗下沉 / 退场下沉，建筑都跟着走。
 *   - 入场：等板块长出来之后再「长」出来（缩放弹簧），按离地图中心的距离错峰。
 *   - 悬停 / 选中：整体放大 + 配方自带的强调件提亮（handle.setSelected）。
 *   - 压暗：所在区块被压暗时，建筑整体降到 dimFade 倍不透明度（连光柱一起退到背景）。
 *   - 图层关闭：缩回 0（不是硬切）。
 *   - 地图外：数据里 meta.offMap = true 的建筑不归属任何区块，被推到地图包围盒之外、
 *     落到地面上，与地图保持明显间隔（CFG.building.offMap）。
 *
 * 没有建筑数据的图（12 张里 10 张）按区块自动布点：同一区块 id 永远得到同一批建筑，
 * 刷新不会抖。CFG.building.autoFill = false 可关掉，只显示真实数据。
 */

import * as THREE from "three";

import { createBuilding } from "@/engine/building/index.js";
import { mulberry32, polygonsInteriorPoint } from "@/engine/geo.js";
import { normalizeStatus } from "@/engine/util.js";

import { CFG } from "../config.js";
import { createSpring } from "../core/tween.js";

const K = CFG.building;

/** 地面（暗海底面）的世界高度：与 world/env.js 的 ABYSS_Y 同一套公式 */
const GROUND_Y = -(CFG.plate.thickness + CFG.plate.abyssDrop);
/** 地面网格比底面略高一点（见 env.js 的 grid.position.y） */
const GRID_LIFT = 0.02;

/** 自动布点用的类型池（都是配方里存在的 key）与中文名 */
const TYPE_LABEL = {
  hub: "联合站",
  station: "站",
  secondary: "二次变",
  control: "中控",
  solar: "光伏",
  storage: "储能",
  windmill: "风机",
  gateway: "枢纽变",
  primarySubstation: "一次变",
  boxSubstation: "箱变",
  national: "国网变",
  nationalGrid: "国网",
  nationalStation: "国网变",
  solarCluster: "光伏簇",
  windCluster: "风电簇",
};

/** 字符串 → 稳定的 32 位种子（FNV-1a），保证同 id 同布局 */
function hashOf(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * 没有建筑数据的图：按区块自动布点。
 * 返回的条目用世界坐标（wx / wz），其余字段与真实数据同构。
 */
function autoLayout(terrain) {
  const out = [];
  const types = K.autoTypes;
  terrain.districts.forEach((d, di) => {
    const rnd = mulberry32(hashOf(d.id) + 17);
    const bb = d.bounds;
    const want = Math.max(
      K.autoMin,
      Math.min(K.autoMax, Math.round(K.autoPerDistrict * (0.6 + rnd() * 0.9))),
    );
    const placed = [];
    for (let tries = 0; tries < 60 && placed.length < want; tries += 1) {
      const x = bb.minX + rnd() * bb.w;
      const z = bb.minZ + rnd() * bb.d;
      // 必须在「这块板」上（不能落到缝里、孔洞里或别的板上）
      if (terrain.locate(x, z) !== d.item) continue;
      // 彼此留出间距，避免两栋叠在一起
      if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < K.autoSpacing)) continue;
      placed.push([x, z]);
      const type = types[Math.floor(rnd() * types.length) % types.length];
      out.push({
        id: `auto-${d.id}-${placed.length}`,
        name: `${d.name}·${TYPE_LABEL[type] || type}`,
        type,
        wx: x,
        wz: z,
        scale: K.autoScale[0] + rnd() * (K.autoScale[1] - K.autoScale[0]),
        rot: Math.floor(rnd() * 8) * 45,
        status: rnd() < K.autoWarnRate ? "warn" : "normal",
        meta: { districtId: d.id, auto: true, seed: di },
      });
    }
  });
  return out;
}

/**
 * @param {object} terrain world/terrain.js 的返回值
 * @param {{buildings?: Array}} [data] @/api/buildings.js 的返回值
 */
export function createBuildings(terrain, data) {
  const group = new THREE.Group();
  group.name = "newmap-buildings";

  const src = (data && Array.isArray(data.buildings) ? data.buildings : []).filter(Boolean);
  const auto = !src.length && K.autoFill;
  const specs = auto ? autoLayout(terrain) : src;

  const list = [];
  const hitProxies = [];
  const byId = new Map();
  const frame = terrain.frame;

  // 「板内落点」缓存：吸附时每个区块只算一次
  const anchorCache = new Map();
  function anchorOf(item) {
    if (anchorCache.has(item.id)) return anchorCache.get(item.id);
    let p = item.center;
    // 数据给的 center 未必在多边形里，兜底用「最开阔的内部点」
    if (terrain.locate(p[0], p[1]) !== item) p = polygonsInteriorPoint(item.polys).point;
    anchorCache.set(item.id, p);
    return p;
  }

  function nearestDistrict(x, z) {
    let best = null;
    let bestD = Infinity;
    for (const d of terrain.districts) {
      const dist = Math.hypot(d.center[0] - x, d.center[1] - z);
      if (dist < bestD) {
        bestD = dist;
        best = d.item;
      }
    }
    return best;
  }

  /**
   * 地图外的建筑（meta.offMap）：沿「地图中心 → 它自己」的方向推到包围盒之外，
   * 保证它与地图之间至少隔 gap（世界单位，按包围盒边缘量到建筑中心）。
   * 已经够远（某一轴已出界）就原样保留，不再多推。
   */
  function pushOffMap(wx, wz, gap) {
    const hw = terrain.bounds.w / 2 + gap;
    const hd = terrain.bounds.d / 2 + gap;
    if (Math.abs(wx) >= hw || Math.abs(wz) >= hd) return [wx, wz];
    let dx = wx;
    let dz = wz;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) {
      dx = 1;
      dz = 0;
    } else {
      dx /= len;
      dz /= len;
    }
    // 沿这个方向走到「刚好出界」：先碰到哪条边就在哪条边上停
    const t = Math.min(hw / Math.max(1e-6, Math.abs(dx)), hd / Math.max(1e-6, Math.abs(dz)));
    return [dx * t, dz * t];
  }

  /**
   * 落点不在任何板上时（数据与当前地图版本不一致），吸附到它声明的区块
   * （没有声明就找最近的区块）的板内 —— 否则建筑会悬在板块外的网格上。
   * 数据里标了 meta.offMap 的建筑例外：它本来就该在地图外，见 pushOffMap。
   */
  function resolvePlace(b, wx, wz, r) {
    if (b.meta && b.meta.offMap) {
      const gap = Math.max(K.offMap.gap, r * K.offMap.radiusK);
      const [px, pz] = pushOffMap(wx, wz, gap);
      return { host: null, wx: px, wz: pz, snapped: false, offMap: true };
    }
    const here = terrain.locate(wx, wz);
    if (here || !K.snapToPlate) return { host: here, wx, wz, snapped: false };
    const declared = b.meta && b.meta.districtId ? terrain.byId.get(b.meta.districtId) : null;
    const target = declared || nearestDistrict(wx, wz);
    if (!target) return { host: null, wx, wz, snapped: false };
    const p = anchorOf(target);
    return { host: target, wx: p[0], wz: p[1], snapped: true };
  }

  // 入场错峰：离地图中心越远越晚（与板块同一套节奏，只是整体再晚一点）
  let maxDist = 1e-6;
  for (const d of terrain.districts) maxDist = Math.max(maxDist, Math.hypot(d.center[0], d.center[1]));

  // ── 顶部高度测量（悬停提示的锚点用）──────────────────────
  // 只量「本体」：拾取代理（比本体大一圈）、贴地软阴影、光柱都不算，
  // 否则提示会被顶到半空中、或者跟着呼吸的光柱上下跳。
  const _box = new THREE.Box3();
  const _sub = new THREE.Box3();
  const _anchor = new THREE.Vector3();
  const _scale = new THREE.Vector3();
  function measureTop(g, hit) {
    g.updateMatrixWorld(true);
    _box.makeEmpty();
    g.traverse((o) => {
      if (!o.isMesh || o === hit) return;
      const geo = o.geometry;
      if (!geo || geo.type === "PlaneGeometry") return;
      const m = o.material;
      const isBeam = m && m.isShaderMaterial && m.uniforms && m.uniforms.uScan;
      if (isBeam) return;
      if (!geo.boundingBox) geo.computeBoundingBox();
      _sub.copy(geo.boundingBox).applyMatrix4(o.matrixWorld);
      _box.union(_sub);
    });
    return Number.isFinite(_box.max.y) ? _box.max.y : null;
  }

  specs.forEach((b, i) => {
    let wx = Number.isFinite(b.wx) ? b.wx : (Number(b.x) - frame.cx) * frame.s;
    let wz = Number.isFinite(b.wz) ? b.wz : (Number(b.y) - frame.cy) * frame.s;
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return;

    // 归属区块：优先用数据给的 districtId，其次按坐标判断，都不行就挂在地图根下
    const r = (Number(b.scale) || 1) * (Number(b.r) || K.radiusK * CFG.mapSize);
    const place = resolvePlace(b, wx, wz, r);
    wx = place.wx;
    wz = place.wz;
    const host = place.host;
    if (place.snapped) {
      console.warn(
        `[newmap] 建筑「${b.name || b.id}」的坐标 (${b.x}, ${b.y}) 不在任何板块上，已吸附到区块 ${host.name} 板内`,
      );
    }

    const handle = createBuilding(b.type, {
      r,
      status: b.status,
      color: b.color,
      selectColor: b.selectColor,
      seed: (b.id ? b.id.length * 17 : 0) + i + 1,
      meta: { ...(b.meta || {}), id: b.id, name: b.name },
      pickable: b.pickable !== false,
    });
    if (!handle) return;

    const g = handle.group;
    // 地图外的建筑落到地面上（板顶在 0，地面在 GROUND_Y）；板内建筑按 sink 坐进板里
    const baseY = place.offMap && K.offMap.ground ? GROUND_Y + GRID_LIFT : -K.sink;
    g.position.set(wx, baseY, wz);
    if (b.rot) g.rotation.y = (Number(b.rot) * Math.PI) / 180;
    // 量高度要在缩放成 0.001 之前（此刻还是 1:1），量的是 group 局部空间的顶
    const measured = measureTop(g, handle.hit);
    const top = Math.min(Math.max(measured ?? r * 1.6, r * 0.5), r * K.tip.maxTopK);
    g.scale.setScalar(0.001);
    (host ? host.group : group).add(g);

    if (handle.hit) {
      handle.hit.userData.pickId = b.id;
      handle.hit.userData.pickKind = "building";
      hitProxies.push(handle.hit);
    }

    // 材质快照：压暗时按「基准不透明度 × 系数」改写；
    // 建筑自带的动画（光柱呼吸 / 闪烁灯 / 脉冲环）每帧会改 opacity，
    // 所以这里记住「上一帧写进去的值」，一旦发现被动画改写就把当前值当成新基准。
    const mats = [];
    g.traverse((o) => {
      const m = o.material;
      if (!m) return;
      for (const mm of Array.isArray(m) ? m : [m]) {
        if (mats.some((e) => e.mat === mm)) continue;
        mats.push({
          mat: mm,
          base: typeof mm.opacity === "number" ? mm.opacity : 1,
          baseTransparent: !!mm.transparent,
          written: null,
        });
      }
    });

    const entry = {
      id: b.id || `building-${i}`,
      name: b.name || TYPE_LABEL[b.type] || b.type,
      type: b.type,
      status: normalizeStatus(b.status),
      auto: !!(b.meta && b.meta.auto),
      hostId: host ? host.id : null,
      hostName: host ? host.name : null,
      snapped: place.snapped,
      offMap: !!place.offMap,
      wx,
      wz,
      item: host,
      handle,
      group: g,
      mats,
      r,
      top,
      phase: (i * 0.37) % 1,
      appearAt: K.enterDelay + (host ? host.delay : 0) * 0.8 + (i % 6) * 0.045,
      sVis: createSpring(0, { stiffness: 120, damping: 17 }),
      sHover: createSpring(0, CFG.motion.spring),
      sSel: createSpring(0, CFG.motion.spring),
      sDim: createSpring(0, CFG.motion.spring),
      vis: 0,
      hot: false,
    };
    list.push(entry);
    byId.set(entry.id, entry);
  });

  let visible = true;
  let timer = 0;
  let entering = true;

  /** 地图外建筑占位的世界包围盒（整图取景要把它们一起框进来）；没有则为 null */
  let extent = null;
  for (const b of list) {
    if (!b.offMap) continue;
    if (!extent) extent = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    const pad = b.r * K.offMap.fitPad;
    extent.minX = Math.min(extent.minX, b.wx - pad);
    extent.maxX = Math.max(extent.maxX, b.wx + pad);
    extent.minZ = Math.min(extent.minZ, b.wz - pad);
    extent.maxZ = Math.max(extent.maxZ, b.wz + pad);
  }

  function applyDim(entry, dim) {
    const k = 1 - K.dimFade * dim;
    for (const e of entry.mats) {
      const m = e.mat;
      const cur = typeof m.opacity === "number" ? m.opacity : 1;
      if (e.written !== null && Math.abs(cur - e.written) > 1e-4) e.base = cur;
      const target = e.base * k;
      if (Math.abs(cur - target) > 1e-4) m.opacity = target;
      e.written = target;
      // 不透明材质只有打开 transparent 才会真的半透明
      const needT = e.baseTransparent || dim > 0.01;
      if (m.transparent !== needT) m.transparent = needT;
    }
  }

  return {
    group,
    list,
    byId,
    hitProxies,
    /** 地图外建筑占位的世界包围盒（null = 这张图没有地图外建筑） */
    extent,
    /** 本批建筑是自动布点的还是真实数据 */
    auto,

    /** 重新开始入场（换图后调用）：建筑等板块先长出来再出现 */
    enter() {
      timer = 0;
      entering = true;
      for (const b of list) {
        b.sVis.snap(0);
        b.sHover.snap(0);
        b.sSel.snap(0);
        b.sDim.snap(0);
      }
    },

    setVisible(on) {
      visible = !!on;
    },

    setHover(id) {
      for (const b of list) b.sHover.target = b.id === id ? 1 : 0;
    },

    /** 悬停提示要显示的内容；id 不存在时返回 null */
    tipOf(id) {
      const b = byId.get(id);
      if (!b) return null;
      return {
        id: b.id,
        name: b.name,
        typeLabel: TYPE_LABEL[b.type] || b.type,
        status: b.status,
        hostName: b.hostName,
        offMap: b.offMap,
        auto: b.auto,
      };
    },

    /**
     * 建筑顶部锚点（世界坐标）。每帧调用：板块抬升 / 压暗下沉 / 下钻缩放都会改变它。
     * 建筑还没长出来（vis 太小）或图层关闭时返回 null，调用方据此隐藏提示。
     */
    topAnchor(id) {
      const b = byId.get(id);
      if (!b || !visible || b.vis < 0.05) return null;
      b.group.getWorldPosition(_anchor);
      // 顶高按世界缩放换算（板块 group 与地图根在过渡期间会整体缩放）
      _anchor.y += b.top * b.group.getWorldScale(_scale).y;
      return _anchor;
    },

    setSelected(id) {
      for (const b of list) b.sSel.target = b.id === id ? 1 : 0;
    },

    /** 传 null = 全部恢复；传 Set = 集合之内的区块上的建筑一起压暗 */
    setDimmed(idsOrNull) {
      const set = idsOrNull && typeof idsOrNull.has === "function" ? idsOrNull : null;
      for (const b of list) b.sDim.target = set && b.hostId && set.has(b.hostId) ? 1 : 0;
    },

    /** 建筑是否已经「长起来」（决定拾取代理要不要参与射线） */
    isPickable() {
      return visible && list.some((b) => b.vis > 0.5);
    },

    update(dt, elapsed) {
      timer += dt;
      for (const b of list) {
        b.sVis.target = visible && (!entering || timer > b.appearAt) ? 1 : 0;
        const v = b.sVis.step(dt);
        const h = b.sHover.step(dt);
        const s = b.sSel.step(dt);
        const dim = b.item ? Math.max(b.sDim.step(dt), b.item.sDim.x) : b.sDim.step(dt);
        b.vis = v;

        const scale = Math.max(0.001, v * (1 + K.hoverScale * h + K.selectScale * s));
        b.group.scale.setScalar(scale);
        b.group.visible = v > 0.01;

        // 配方自带的强调件提亮（选中色 / 状态环 / 光柱）
        const hot = h > 0.5 || s > 0.5;
        if (hot !== b.hot) {
          b.hot = hot;
          b.handle.setSelected(hot);
        }

        b.handle.update(elapsed + b.phase * 3);
        applyDim(b, dim);
      }
      if (entering && timer > K.enterDelay + 1.4) entering = false;
    },

    dispose() {
      for (const b of list) b.handle.dispose();
      if (group.parent) group.parent.remove(group);
      group.clear();
      list.length = 0;
      hitProxies.length = 0;
      byId.clear();
    },

    getState() {
      const types = {};
      for (const b of list) types[b.type] = (types[b.type] || 0) + 1;
      return {
        count: list.length,
        auto,
        visible,
        types,
        snapped: list.filter((b) => b.snapped).map((b) => b.id),
        offMap: list.filter((b) => b.offMap).map((b) => b.id),
        placed: list.filter((b) => b.vis > 0.5).length,
      };
    },
  };
}
