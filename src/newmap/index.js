/**
 * newmap/index.js —— 新地图模块的门面（Vue 侧唯一需要 import 的入口）
 *
 *   const map = createNewMap(hostEl);
 *   map.setMap("caiyouchangqu");           // 换图（带过渡）
 *   map.setView("top");                    // 视角预设
 *   map.setLayer("marker", false);         // 图层开关
 *   map.on("select", ({ id }) => ...);     // 事件
 *   map.dispose();
 *
 * 层级约定（与旧工程一致）：
 *   - 这里不 import vue / stores / components；
 *   - 地图几何通过 @/api/geometry.js 取（api 是唯一允许读 src/data 的层）；
 *   - 模块内部按 core（相机/输入/拾取/补间）+ world（板块/环境/标记/标签）分层，
 *     world 不认识相机，core 不认识板块。
 *
 * 交互状态机（只有三个 id，互相独立）：
 *   hoverId    鼠标下面是谁（悬停反馈）
 *   selectedId 点了谁（选中反馈 + 其余压暗）
 *   focusId    镜头推到谁（聚焦）
 */

import * as THREE from "three";

import { fetchBuildings } from "@/api/buildings.js";
import { fetchMapGeometry, mapIndex } from "@/api/geometry.js";
import { setPadTextScale } from "@/engine/building/kit.js";

import { CFG } from "./config.js";
import { createCameraRig } from "./core/cameraRig.js";
import { createControls } from "./core/controls.js";
import { createPicking } from "./core/picking.js";
import { createRenderer } from "./core/renderer.js";
import { easeInOutCubic } from "./core/tween.js";
import { getViewScale, onViewScaleChange, watchViewScale } from "./core/viewScale.js";
import { createBuildings } from "./world/buildings.js";
import { createBuildingTip } from "./world/buildingTip.js";
import { createEnv } from "./world/env.js";
import { createLabels } from "./world/labels.js";
import { createLinks } from "./world/links.js";
import { createMarkers } from "./world/markers.js";
import { createPhoto } from "./world/photo.js";
import { buildTerrain } from "./world/terrain.js";

const LAYERS = ["plate", "marker", "label", "grid", "glow", "building", "link"];

export function createNewMap(host, opt = {}) {
  if (!host) throw new Error("[newmap] createNewMap 需要一个 DOM 宿主元素");

  const { renderer, scene, camera, render, resize, setBloom, updateBloom, dispose: disposeRenderer } = createRenderer(host);
  const rig = createCameraRig(camera);
  const env = createEnv(scene);
  env.setPixelRatio(renderer.getPixelRatio());

  // ── 全局缩放系数（--app-scale）────────────────────────────
  // DOM 文字靠 body 的 zoom 放大；画布文字纹理与渲染缓冲不受 zoom 影响，
  // 必须自己跟随同一个系数，否则 2K / 4K 下字号比例与清晰度都会不对。
  const stopWatchScale = watchViewScale();
  setPadTextScale(getViewScale());

  // ── 卫星底纹（大庆）──────────────────────────────────────
  // 异步解码：首屏不等图，解码完成后由 update() 平滑淡入顶面
  const photo = createPhoto();
  photo.setAnisotropy(renderer.capabilities.getMaxAnisotropy?.() || 1);

  // ── 事件 ────────────────────────────────────────────────
  const listeners = new Map();
  function on(name, fn) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(fn);
    return () => off(name, fn);
  }
  function off(name, fn) {
    listeners.get(name)?.delete(fn);
  }
  function emit(name, payload) {
    const set = listeners.get(name);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[newmap] 事件回调出错：${name}`, err);
      }
    }
  }

  // ── 状态 ────────────────────────────────────────────────
  let terrain = null;
  let markers = null;
  let buildings = null;
  let links = null;
  let mapMeta = null; // { id, title, short }
  /** 正在退场的旧图 + 等待进入的新图 */
  let pending = null;
  /** 下钻过渡：新图从被点区块里「长出来」 */
  let drill = null;
  /** 地图层级栈（back() 用） */
  const history = [];
  let hoverId = null;
  /** 鼠标下面的建筑（与 hoverId 独立：建筑悬停会连带高亮它所在的区块） */
  let hoverBuildingId = null;
  let selectedId = null;
  /** 当前选中的建筑（点建筑时） */
  let selectedBuildingId = null;
  let focusId = null;
  /** 聚焦前的机位（退出聚焦时飞回去） */
  let returnPose = null;
  /** 当前被压暗的区块（选中/聚焦时 = 其余全部） */
  let dimSet = null;
  let viewName = opt.view && CFG.views[opt.view] ? opt.view : "tilt";
  let orbit = false;
  /**
   * 启动后自动环绕：只在首张图上排一次，等入场飞行结束再开始转。
   * 用户一旦自己动相机（onInteract / 切视角 / 手动开关环绕）就作废，不会再抢回来。
   */
  const autoOrbit = opt.autoOrbit ?? CFG.camera.autoOrbit.enabled;
  let autoOrbitPending = autoOrbit;
  let autoOrbitAt = 0;
  /** 还没挂过图（首张图入场时用来决定要不要排自动环绕） */
  let firstMount = true;
  const layers = { plate: true, marker: true, label: true, grid: true, glow: true, building: true, link: true };

  /** 指针位置（NDC）与「是否需要重新拾取」 */
  const pointer = { x: 0, y: 0, inside: false };
  /** 标签 hover 会覆盖指针拾取结果（标签在 canvas 之上） */
  let labelHover = null;

  const v3 = new THREE.Vector3();
  let elapsed = 0;
  let rafId = 0;
  let disposed = false;

  // ── 标签 ────────────────────────────────────────────────
  const labels = createLabels(host, {
    onPick: (id) => {
      select(id);
      focus(id);
    },
    onDouble: (id) => {
      // 双击标签 = 双击板块：有下级地图就下钻，没有就聚焦
      if (drillInto(id)) return;
      focus(id);
    },
    onHover: (id) => {
      labelHover = id;
    },
  });

  // ── 建筑悬停提示（单个 DOM 元素，跟着鼠标下的建筑走）──────
  const buildingTip = createBuildingTip(host);

  // 缩放档位切换：画布文字纹理重绘、渲染缓冲与星点像素比同步
  const offViewScale = onViewScaleChange((scale) => {
    setPadTextScale(scale);
    resize();
    env.setPixelRatio(renderer.getPixelRatio());
  });

  // ── 拾取 ────────────────────────────────────────────────
  const picking = createPicking({
    camera,
    getTargets: () => {
      if (!terrain) return [];
      const targets = terrain.pickTargets.slice();
      if (markers && markers.isPickable()) targets.push(...markers.hitProxies);
      // 建筑的拾取代理放在最后：射线按距离取最近命中，谁近谁赢，
      // 顺序只影响「同一距离」的平局（建筑与板块顶面共面时优先建筑）
      if (buildings && buildings.isPickable()) targets.push(...buildings.hitProxies);
      return targets;
    },
  });

  function ndcOf(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    return [
      ((clientX - r.left) / Math.max(1, r.width)) * 2 - 1,
      -(((clientY - r.top) / Math.max(1, r.height)) * 2 - 1),
    ];
  }

  function pickAt(clientX, clientY) {
    const [nx, ny] = ndcOf(clientX, clientY);
    return picking.pickNdc(nx, ny);
  }

  // ── 相机取景 ────────────────────────────────────────────
  /**
   * 整图取景要框住的内容：地图包围盒 + 地图外建筑（CFG.building.offMap.fitView）。
   * 地图外建筑离地图有一段距离，不一起框进来换个视角 / 窗口比例就看不到了。
   */
  function viewBox() {
    const b = terrain ? terrain.bounds : { w: CFG.mapSize, d: CFG.mapSize };
    const box = { minX: -b.w / 2, maxX: b.w / 2, minZ: -b.d / 2, maxZ: b.d / 2 };
    const ext = CFG.building.offMap.fitView && buildings ? buildings.extent : null;
    if (ext) {
      box.minX = Math.min(box.minX, ext.minX);
      box.maxX = Math.max(box.maxX, ext.maxX);
      box.minZ = Math.min(box.minZ, ext.minZ);
      box.maxZ = Math.max(box.maxZ, ext.maxZ);
    }
    return box;
  }

  /** 整张图的取景（按当前视角预设） */
  function mapPose(name = viewName) {
    const v = CFG.views[name] || CFG.views.tilt;
    const box = viewBox();
    return {
      target: new THREE.Vector3((box.minX + box.maxX) / 2, 0, (box.minZ + box.maxZ) / 2),
      radius: rig.fitDistance(box.maxX - box.minX, box.maxZ - box.minZ, v.polar, v.zoom),
      polar: v.polar,
      theta: v.azimuth,
    };
  }

  /**
   * 环绕取景：按包围盒的「外接圆」算距离（半对角线 = 转到任何方位角时内容离中心最远的距离），
   * 这样转一圈都不会把地图（或地图外的建筑）转出画面。
   * 只在「没有聚焦某个区块」时用（聚焦时环绕的是那个区块，不该跳回整图）。
   */
  function orbitPose() {
    const v = CFG.views[viewName] || CFG.views.tilt;
    const box = viewBox();
    const side = Math.hypot(box.maxX - box.minX, box.maxZ - box.minZ);
    return {
      target: new THREE.Vector3((box.minX + box.maxX) / 2, 0, (box.minZ + box.maxZ) / 2),
      radius: rig.fitDistance(side, side, v.polar, v.zoom),
      polar: v.polar,
      // 方位角保持当前，只改距离 / 俯仰
      theta: rig.goal.theta,
    };
  }

  /** 某个区块的取景（聚焦用） */
  function districtPose(id) {
    const d = terrain && terrain.byId.get(id);
    if (!d) return null;
    const v = CFG.views[viewName] || CFG.views.tilt;
    const polar = Math.min(v.polar, 62 * (Math.PI / 180));
    const b = d.bounds;
    return {
      target: new THREE.Vector3(d.center[0], 0, d.center[1]),
      // 聚焦要比「刚好装下」再松一点：四周留一圈邻块当参照，否则看不出在哪儿
      radius: Math.max(CFG.camera.minDistance * 1.4, rig.fitDistance(b.w * 1.55, b.d * 1.55, polar, 1)),
      polar,
      theta: v.azimuth,
    };
  }

  // ── 选中 / 聚焦 ─────────────────────────────────────────
  function applyDim() {
    const active = focusId || selectedId;
    if (!terrain || !active) {
      dimSet = null;
      terrain?.setDimmed(null);
      buildings?.setDimmed(null);
      return null;
    }
    const set = new Set();
    for (const d of terrain.districts) if (d.id !== active) set.add(d.id);
    dimSet = set;
    terrain.setDimmed(set);
    buildings?.setDimmed(set);
    return set;
  }

  /** 连线提亮：跟着「悬停 / 选中的建筑与区块」走（两端任一命中即提亮并加速） */
  function syncLinks() {
    links?.setHighlight(hoverBuildingId || selectedBuildingId, hoverId || selectedId);
  }

  /** 选中的建筑（点建筑时）；传 null 取消 */
  function selectBuilding(id) {
    if (!buildings || !buildings.byId.has(id)) return false;
    selectedBuildingId = id;
    buildings.setSelected(id);
    syncLinks();
    return true;
  }

  function clearBuildingSelection() {
    if (!selectedBuildingId) return;
    selectedBuildingId = null;
    buildings?.setSelected(null);
    syncLinks();
  }

  function select(id) {
    if (!terrain || !terrain.byId.has(id)) return false;
    selectedId = id;
    // 选了区块就等于放弃「单独选中的那栋建筑」
    clearBuildingSelection();
    terrain.setSelected(id);
    markers?.setSelected(id);
    applyDim();
    syncLinks();
    emit("select", { id, name: terrain.byId.get(id).name });
    return true;
  }

  function focus(id) {
    const pose = districtPose(id);
    if (!pose) return false;
    if (!focusId) {
      returnPose = {
        target: rig.goal.target.clone(),
        radius: rig.goal.radius,
        polar: rig.goal.polar,
        theta: rig.goal.theta,
      };
    }
    focusId = id;
    if (selectedId !== id) select(id);
    applyDim();
    rig.flyTo(pose, { duration: CFG.motion.flyDur });
    emit("focus", { id, name: terrain.byId.get(id).name });
    return true;
  }

  function clear() {
    const hadFocus = !!focusId;
    const had = !!selectedId || hadFocus || !!selectedBuildingId;
    selectedId = null;
    focusId = null;
    clearBuildingSelection();
    terrain?.setSelected(null);
    markers?.setSelected(null);
    applyDim();
    syncLinks();
    if (hadFocus && returnPose) {
      rig.flyTo(returnPose, { duration: CFG.motion.viewDur });
      returnPose = null;
    } else if (!had) {
      return false;
    }
    emit("select", { id: null, name: null });
    emit("focus", { id: null, name: null });
    return true;
  }

  // ── 悬停 ────────────────────────────────────────────────
  function applyHover(id, point) {
    if (id !== hoverId) {
      hoverId = id;
      terrain?.setHover(id);
      markers?.setHover(id);
      controls.setPointerCursor(!!id || !!hoverBuildingId);
      const name = id && terrain ? terrain.byId.get(id)?.name || null : null;
      emit("hover", { id, name });
      syncLinks();
    }
    if (id && point && terrain) {
      // 命中点换算到地图根节点的局部坐标（板块着色器用的是物体空间）
      const local = terrain.root.worldToLocal(v3.copy(point));
      terrain.setPointer(id, local.x, local.z);
    }
  }

  /** 建筑悬停：单独发事件，同时连带高亮它所在的区块 */
  function applyBuildingHover(id) {
    if (id === hoverBuildingId) return;
    hoverBuildingId = id;
    buildings?.setHover(id);
    controls.setPointerCursor(!!id || !!hoverId);
    const b = id && buildings ? buildings.byId.get(id) : null;
    // 提示内容与建筑一一对应：id 变化才换内容，鼠标在同一栋上移动不会重排 DOM
    buildingTip.show(id && buildings ? buildings.tipOf(id) : null);
    emit("hoverBuilding", { id, name: b ? b.name : null, type: b ? b.type : null });
    syncLinks();
  }

  function updateHover() {
    if (!terrain) return;
    if (labelHover !== null) {
      applyBuildingHover(null);
      applyHover(labelHover, null);
      return;
    }
    // 鼠标离开画布（移到 HUD 上）或正在拖拽：悬停与提示都要收掉
    if (!pointer.inside || controls.isDragging()) {
      applyBuildingHover(null);
      applyHover(null, null);
      return;
    }
    const hit = picking.pickNdc(pointer.x, pointer.y);
    if (hit && hit.kind === "building" && buildings) {
      const b = buildings.byId.get(hit.id);
      applyBuildingHover(hit.id);
      // 建筑悬停 → 它脚下的板块一起亮（没有归属区块的建筑只亮自己）
      applyHover(b && b.hostId ? b.hostId : null, hit.point);
      return;
    }
    applyBuildingHover(null);
    applyHover(hit ? hit.id : null, hit ? hit.point : null);
  }

  // ── 换图 ────────────────────────────────────────────────
  function mountMap(map, transition, from, buildingData) {
    if (terrain) {
      links?.dispose();
      buildings?.dispose();
      markers?.dispose();
      labels.clear();
      scene.remove(terrain.root);
      terrain.dispose();
      terrain = null;
      markers = null;
      buildings = null;
      links = null;
    }
    terrain = buildTerrain(map, { photo });
    markers = createMarkers(terrain);
    terrain.root.add(markers.group);
    buildings = createBuildings(terrain, buildingData);
    terrain.root.add(buildings.group);
    // 连线要在建筑之后建：端点靠 buildings.byId 按 id 找建筑
    links = createLinks(terrain, buildings, buildingData);
    terrain.root.add(links.group);
    scene.add(terrain.root);
    mapMeta = { id: map.id, title: map.title, short: map.short || map.title };

    hoverId = null;
    hoverBuildingId = null;
    selectedId = null;
    selectedBuildingId = null;
    focusId = null;
    returnPose = null;
    // 旧标签被 clear() 移除时收不到 pointerleave，不清掉的话悬停会永远卡在旧 id 上
    labelHover = null;
    buildingTip.hide();
    applyDim();
    syncLinks();

    terrain.enter();
    markers.enter();
    buildings.enter();
    links.enter();
    labels.setItems(terrain.districts);
    labels.root.style.display = layers.label ? "" : "none";
    markers.setVisible(layers.marker);
    buildings.setVisible(layers.building);
    links.setVisible(layers.link);
    for (const m of terrain.plateMeshes) m.visible = layers.plate;

    rig.setBounds(terrain.bounds);

    // 下钻：新图先缩进被点区块的轮廓里，再长到 1:1
    drill = null;
    if (transition === "drill" && from) {
      const k = Math.min(from.bounds.w / terrain.bounds.w, from.bounds.d / terrain.bounds.d) || 1;
      drill = { t: 0, dur: CFG.motion.mapDur, k, x: from.center[0], z: from.center[1] };
      terrain.root.scale.setScalar(k);
      terrain.root.position.set(drill.x, 0.02, drill.z);
    }

    const pose = mapPose();
    if (transition === "none") rig.snap();
    rig.flyTo(pose, { duration: CFG.motion.mapDur });

    // 启动后自动环绕：只在首张图上排一次（入场飞行结束 + autoOrbit.delay 之后开始）
    if (firstMount && autoOrbitPending) {
      autoOrbitAt = elapsed + CFG.motion.mapDur + CFG.camera.autoOrbit.delay;
    }
    firstMount = false;

    emit("map", {
      id: map.id,
      title: map.title,
      short: mapMeta.short,
      districts: terrain.districts.length,
      buildings: buildings.list.length,
      buildingsAuto: buildings.auto,
      links: links.list.length,
      depth: history.length,
      drill: transition === "drill",
    });
  }

  /**
   * 换图。
   * @param {string} id 地图 id（见 @/api/geometry.js 的 mapIndex）
   * @param {{transition?:'enter'|'drill'|'none', from?:{center:number[],bounds:object}}} [o]
   */
  async function setMap(id, o = {}) {
    const [map, buildingData] = await Promise.all([fetchMapGeometry(id), fetchBuildings(id)]);
    if (!map) {
      console.warn(`[newmap] 没有这张图：${id}`);
      return null;
    }
    if (disposed) return null;
    const transition = o.transition || (terrain ? "enter" : "none");
    if (!terrain || transition === "none") {
      pending = null;
      mountMap(map, terrain ? transition : "none", o.from, buildingData);
      return map.id;
    }
    // 旧图先退场，退完再换（避免两张图的板块同时在场上互相穿插）
    pending = { map, transition, from: o.from, buildingData };
    terrain.exit();
    markers?.setVisible(false);
    buildings?.setVisible(false);
    links?.setVisible(false);
    applyBuildingHover(null);
    applyHover(null, null);
    labelHover = null;
    selectedId = null;
    selectedBuildingId = null;
    focusId = null;
    terrain.setSelected(null);
    terrain.setDimmed(null);
    syncLinks();
    return map.id;
  }

  /** 下钻：按区块名找它的下级地图（没有下级图时返回 false） */
  function childMapIdOf(districtId) {
    const d = terrain && terrain.byId.get(districtId);
    if (!d) return null;
    const name = String(d.name || "").trim();
    if (!name) return null;
    const hit = mapIndex.find((m) => m.title === name)
      || mapIndex.find((m) => m.title.includes(name) || name.includes(m.title));
    return hit && hit.id !== (mapMeta && mapMeta.id) ? hit.id : null;
  }

  function drillInto(districtId) {
    const childId = childMapIdOf(districtId);
    if (!childId) return false;
    const d = terrain.byId.get(districtId);
    history.push(mapMeta.id);
    setMap(childId, {
      transition: "drill",
      from: { center: d.center, bounds: d.bounds },
    });
    return true;
  }

  /** 回到上一级地图（换图过渡进行中不重复触发） */
  function back() {
    if (pending || drill) return false;
    const prev = history.pop();
    if (!prev) return false;
    setMap(prev, { transition: "enter" });
    return true;
  }

  // ── 视角 / 图层 ─────────────────────────────────────────
  function setView(name) {
    autoOrbitPending = false;
    if (name === "orbit") {
      orbit = true;
      rig.setOrbit(true);
      viewName = "tilt";
    } else {
      if (!CFG.views[name]) return false;
      orbit = false;
      rig.setOrbit(false);
      viewName = name;
    }
    focusId = null;
    returnPose = null;
    applyDim();
    // 「环绕」预设同样用外接正方形取景，保证转一圈都不出画
    rig.flyTo(orbit && CFG.camera.autoOrbit.fit ? orbitPose() : mapPose(), { duration: CFG.motion.viewDur });
    emit("view", { name: orbit ? "orbit" : viewName });
    return true;
  }

  function setOrbit(on) {
    // 手动开关环绕 = 用户已经接管，自动环绕不再插一脚
    autoOrbitPending = false;
    orbit = !!on;
    rig.setOrbit(orbit);
    // 开环绕时把机位拉到「任何角度都不出画」的距离（正在聚焦某个区块时不打扰）
    if (orbit && CFG.camera.autoOrbit.fit && !focusId) {
      rig.flyTo(orbitPose(), { duration: CFG.motion.viewDur });
    }
    emit("view", { name: orbit ? "orbit" : viewName });
  }

  function setLayer(name, on) {
    if (!LAYERS.includes(name)) return false;
    layers[name] = !!on;
    if (name === "plate" && terrain) for (const m of terrain.plateMeshes) m.visible = layers.plate;
    if (name === "marker") markers?.setVisible(layers.marker);
    if (name === "label") {
      labels.root.style.display = layers.label ? "" : "none";
      // 标签层隐藏时收不到 pointerleave，悬停要手动收掉
      if (!layers.label) labelHover = null;
    }
    if (name === "grid") env.setGridVisible(layers.grid);
    if (name === "glow") setBloom(layers.glow);
    if (name === "building") {
      buildings?.setVisible(layers.building);
      // 建筑层关掉后拾取不到建筑，悬停与提示要手动收掉
      if (!layers.building) applyBuildingHover(null);
    }
    if (name === "link") links?.setVisible(layers.link);
    emit("layer", { name, on: layers[name] });
    return true;
  }

  /** 缩放（factor <1 推近）。HUD 的 +/- 按钮用 */
  function zoomBy(factor) {
    rig.zoomAt(factor, null);
    emit("zoom", { radius: rig.goal.radius });
  }

  /** 复位：回到当前视角预设的整图取景 */
  function refit() {
    focusId = null;
    returnPose = null;
    applyDim();
    rig.flyTo(mapPose(), { duration: CFG.motion.viewDur });
  }

  // ── 输入 ────────────────────────────────────────────────
  const controls = createControls({
    dom: renderer.domElement,
    rig,
    onInteract: () => {
      // 用户一动相机（按下 / 拖拽 / 滚轮 / 键盘 / 双击）就交还控制权
      autoOrbitPending = false;
    },
    onTap: (cx, cy) => {
      const hit = pickAt(cx, cy);
      if (!hit) {
        clear();
        return;
      }
      if (hit.kind === "marker") {
        select(hit.id);
        focus(hit.id);
        return;
      }
      if (hit.kind === "building" && buildings) {
        // 点建筑：选建筑 + 选它所在的区块（其余压暗），涟漪落在它脚下的板上
        const b = buildings.byId.get(hit.id);
        if (b && b.hostId) {
          const local = terrain.root.worldToLocal(v3.copy(hit.point));
          terrain.ripple(b.hostId, local.x, local.z, elapsed);
          select(b.hostId);
        }
        selectBuilding(hit.id);
        emit("pick", { id: hit.id, kind: "building", name: b ? b.name : null, districtId: b ? b.hostId : null });
        return;
      }
      // 板块点击：以命中点为圆心放一圈涟漪 + 选中（聚焦留给双击 / 标记 / 标签）
      const local = terrain.root.worldToLocal(v3.copy(hit.point));
      terrain.ripple(hit.id, local.x, local.z, elapsed);
      select(hit.id);
      emit("pick", { id: hit.id, kind: hit.kind });
    },
    onDoubleTap: (cx, cy) => {
      const hit = pickAt(cx, cy);
      if (!hit) {
        // 双击空白：回到上一级地图（没有上级时什么都不做）
        back();
        return;
      }
      // 双击建筑 = 双击它脚下的板块
      let districtId = hit.id;
      if (hit.kind === "building" && buildings) {
        const b = buildings.byId.get(hit.id);
        districtId = b && b.hostId ? b.hostId : null;
      }
      if (!districtId) return;
      // 双击（板块 / 标记 / 建筑）：有下级地图就下钻，没有就聚焦
      if (drillInto(districtId)) return;
      focus(districtId);
    },
    onKey: (k) => {
      if (k === "Escape") {
        if (!clear() && history.length) back();
        return true;
      }
      if (k === "1") return setView("tilt");
      if (k === "2") return setView("top");
      if (k === "3") return setView("low");
      if (k === "0") return refit();
      if (k === " ") {
        setOrbit(!orbit);
        return true;
      }
      return false;
    },
  });

  const onPointerMove = (ev) => {
    const [nx, ny] = ndcOf(ev.clientX, ev.clientY);
    pointer.x = nx;
    pointer.y = ny;
    pointer.inside = true;
  };
  const onPointerLeave = () => {
    pointer.inside = false;
  };
  renderer.domElement.addEventListener("pointermove", onPointerMove);
  renderer.domElement.addEventListener("pointerleave", onPointerLeave);

  // ── 投影（标签层用）────────────────────────────────────
  function project(x, y, z) {
    const el = renderer.domElement;
    v3.set(x, y, z);
    const dist = v3.distanceTo(camera.position);
    v3.project(camera);
    return {
      x: (v3.x * 0.5 + 0.5) * el.clientWidth,
      y: (-v3.y * 0.5 + 0.5) * el.clientHeight,
      visible: v3.z > -1 && v3.z < 1,
      dist,
    };
  }

  // ── 主循环 ──────────────────────────────────────────────
  let last = 0;
  let fpsAcc = 0;
  let fpsFrames = 0;

  function frame(now) {
    if (disposed) return;
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    elapsed += dt;

    controls.update(dt);
    // 拖拽期间不让环绕跟手势抢相机（松手后继续转）
    rig.setOrbitHold(controls.isDragging());
    // 启动后自动环绕：等首张图入场飞行结束、且没有换图 / 下钻过渡在跑
    if (autoOrbitPending && !pending && !drill && !rig.isFlying() && elapsed >= autoOrbitAt) {
      setOrbit(true);
    }
    rig.update(dt);
    camera.updateMatrixWorld();

    updateHover();

    // 下钻：新图从被点区块的位置/尺寸长到 1:1
    if (drill && terrain) {
      drill.t = Math.min(1, drill.t + dt / drill.dur);
      const p = easeInOutCubic(drill.t);
      terrain.root.scale.setScalar(drill.k + (1 - drill.k) * p);
      terrain.root.position.set(drill.x * (1 - p), 0.02 * (1 - p), drill.z * (1 - p));
      if (drill.t >= 1) {
        terrain.root.scale.setScalar(1);
        terrain.root.position.set(0, 0, 0);
        drill = null;
      }
    }

    // 旧图退场完成后换上等待中的新图
    if (pending && terrain && terrain.isExited()) {
      const next = pending;
      pending = null;
      mountMap(next.map, next.transition, next.from, next.buildingData);
    }

    terrain?.update(dt, elapsed);
    markers?.update(dt, elapsed);
    buildings?.update(dt, elapsed);
    links?.update(dt, elapsed);
    env.update(dt, elapsed);
    photo.update(dt);
    updateBloom(dt);

    const dimmed = dimSet;
    labels.update(project, { hoverId, selectedId, dimmed });
    // 提示每帧跟着建筑顶部走（板块抬升 / 镜头移动 / 下钻缩放都会改变锚点）
    buildingTip.update(project, hoverBuildingId && buildings ? buildings.topAnchor(hoverBuildingId) : null);

    render();

    fpsAcc += dt;
    fpsFrames += 1;
    if (fpsAcc >= 0.5) {
      emit("fps", { fps: Math.round(fpsFrames / fpsAcc) });
      fpsAcc = 0;
      fpsFrames = 0;
    }
  }
  rafId = requestAnimationFrame(frame);

  function getState() {
    return {
      map: mapMeta ? mapMeta.id : null,
      title: mapMeta ? mapMeta.title : null,
      view: orbit ? "orbit" : viewName,
      orbit,
      autoOrbitPending,
      hoverId,
      hoverBuildingId,
      selectedId,
      selectedBuildingId,
      focusId,
      layers: { ...layers },
      history: [...history],
      pending: pending ? pending.map.id : null,
      drilling: !!drill,
      camera: rig.getState(),
      terrain: terrain ? terrain.getState() : null,
      markers: markers ? markers.list.length : 0,
      buildings: buildings ? buildings.getState() : null,
      links: links ? links.getState() : null,
      buildingTip: buildingTip.isShown(),
      photo: photo.getState(),
    };
  }

  function dispose() {
    disposed = true;
    cancelAnimationFrame(rafId);
    offViewScale();
    stopWatchScale();
    renderer.domElement.removeEventListener("pointermove", onPointerMove);
    renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
    controls.dispose();
    labels.dispose();
    buildingTip.dispose();
    links?.dispose();
    buildings?.dispose();
    markers?.dispose();
    if (terrain) {
      scene.remove(terrain.root);
      terrain.dispose();
    }
    env.dispose();
    photo.dispose();
    disposeRenderer();
    listeners.clear();
  }

  return {
    // 地图
    setMap,
    back,
    drillInto,
    childMapIdOf,
    // 视角与相机
    setView,
    setOrbit,
    zoomBy,
    refit,
    resize,
    // 状态
    select,
    selectBuilding,
    focus,
    clear,
    setLayer,
    // 事件
    on,
    off,
    // 调试
    getState,
    dispose,
    /** 地图清单（给 HUD 的切换条用） */
    mapIndex,
    /** 相机状态机（只读：HUD 的指南针 / 缩放条直接读它的 cur，不走响应式） */
    rig,
  };
}
