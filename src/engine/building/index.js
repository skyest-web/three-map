/**
 * index.js —— 建筑库门面
 *
 * 层级：engine/building（纯 three，不 import vue / store / DOM）
 *
 * 对外只有两个函数：
 *   createBuilding(type, opts) → { group, type, update(t), setSelected(on), dispose(), getState() }
 *   disposeBuilding(handle)    → 等价于 handle.dispose()（语义更清楚的别名）
 *
 * 与原型 icons/index.js 的 createProp(kind, opts) 同签名（opts: { r, status, seed, pickable }），
 * 所以设施/拓扑那些调用点平移过来时不用改业务代码。
 *
 * ★加新建筑只需要动 recipes.js —— 这里不该出现任何几何。
 */

import * as THREE from "three";
import { makeKit } from "./kit.js";
import { RECIPES } from "./recipes.js";
import { compose } from "./compose.js";
import { buildWindmill } from "./windmill.js";
import { buildWindCluster } from "./windCluster.js";
import { buildNationalStation } from "./nationalStation.js";
import { statusColor, clamp, parseColor } from "../util.js";
import { getShadowTexture } from "./shadowTexture.js";

/** custom 构造器注册表：配方里 custom 写 key 即可 */
const CUSTOM_BUILDERS = {
  windmill: buildWindmill,
  windCluster: buildWindCluster,
  nationalStation: buildNationalStation,
};

/** 默认半径（按地图尺度给，和原型一致：厂级地图上 0.4 左右最舒服） */
const DEFAULT_R = 0.4;
/** 默认状态色 = 正常 mint */
const DEFAULT_COLOR = 0x3cf0b6;

/**
 * 造一栋建筑。
 * @param {string} type recipes.js 里的 key
 * @param {{
 *   r?: number,
 *   status?: string,
 *   color?: string|number,        // 强调色（状态环 + 光柱），优先于 status
 *   selectColor?: string|number,  // 选中时的强调色，缺省则沿用 color
 *   seed?: number,
 *   pickable?: boolean,
 *   meta?: object,
 *   recipePatch?: object,         // 调用方临时覆盖配方字段（不写回 RECIPES，见 mergeRecipePatch）
 * }} opts
 */
export function createBuilding(type, opts = {}) {
  // recipePatch：只在本次调用里覆盖配方（/assets 总览页的参数试调用），
  // RECIPES 本体保持纯对象不动，主场景/其它调用点零影响。
  const recipe = mergeRecipePatch(RECIPES[type], opts.recipePatch);
  if (!recipe) {
    console.warn(`[building] 没有这个配方：${type}`);
    return null;
  }

  const r = opts.r || recipe.r || DEFAULT_R;
  const stCol = statusColor(opts.status) || DEFAULT_COLOR;
  // statusColor() 返回的是 CSS 字符串（"#3cf0b6"），而配置里的 color 我们统一解析成 0xRRGGBB 数字。
  // 两种表示混着用会让 setHex("#3cf0b6") 变成 NaN（选中切回状态色时环就黑掉），所以这里先归一。
  const stColHex = parseColor(stCol) ?? DEFAULT_COLOR;

  // 颜色优先级：配置里的 color > status 推导出的状态色。
  // 注意 color 只作用于「强调件」（状态环 + 光柱），本体几何仍由配方决定 ——
  // 这样既能一眼分出某几栋的重点，又不会把白天/夜晚、三态语义整体搞乱。
  const cfgColor = parseColor(opts.color);
  if (opts.color !== undefined && opts.color !== null && opts.color !== "" && cfgColor === null) {
    console.warn(`[building] color 不合法：「${String(opts.color)}」（${type}），已回退到 status 状态色`);
  }
  const accentCol = cfgColor === null ? stColHex : cfgColor;
  // 选中色：解析不了就当没配（选中时只提亮，不换色）
  const cfgSelect = parseColor(opts.selectColor);
  if (opts.selectColor !== undefined && opts.selectColor !== null && opts.selectColor !== "" && cfgSelect === null) {
    console.warn(`[building] selectColor 不合法：「${String(opts.selectColor)}」（${type}），已忽略`);
  }
  const selectCol = cfgSelect === null ? null : cfgSelect;

  // 强调色注入配方：accent.ring.color / accent.beam.color 没写就用状态色
  const recipeWithStatus = {
    ...recipe,
    accent: {
      ...(recipe.accent || {}),
      ring:
        recipe.accent && recipe.accent.ring === false
          ? false
          : { ...(recipe.accent && recipe.accent.ring), color: accentCol },
      beam:
        recipe.accent && recipe.accent.beam === false
          ? false
          : { ...(recipe.accent && recipe.accent.beam), color: accentCol },
    },
  };

  // 光柱动画参数：pulse 呼吸幅度、selectedOpacity 选中时的亮度
  const beamCfg = (recipe.accent && recipe.accent.beam) || {};

  const kit = makeKit(r, stCol, mulberry32(opts.seed || 1));
  const spec = compose(kit, recipeWithStatus);
  // custom 出口：参数化零件表表达不了的（风机转子、风电簇）
  const customBuilder = recipe.custom ? CUSTOM_BUILDERS[recipe.custom] : null;
  const custom = customBuilder ? customBuilder(kit, recipeWithStatus) : null;
  if (recipe.custom && !customBuilder) console.warn(`[building] 没有这个 custom 构造器：${recipe.custom}`);
  const group = kit.group;
  group.name = `building:${type}`;

  // 拾取体：比本体略大的不可见盒（点小建筑容易点空）
  let hit = null;
  if (opts.pickable !== false) {
    const size = r * 1.6;
    const hg = kit.trackGeo(new THREE.BoxGeometry(size, r * 2.2, size));
    const hm = kit.trackMat(
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, transparent: true, opacity: 0 })
    );
    hit = new THREE.Mesh(hg, hm);
    hit.position.y = r * 0.8;
    hit.userData.buildingType = type;
    if (opts.meta) hit.userData.meta = opts.meta;
    group.add(hit);
  }

  // 贴地软阴影（规范 §3：所有图标一律带 blob shadow）
  const shadowGeo = kit.trackGeo(new THREE.PlaneGeometry(r * 3.1, r * 3.1));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = kit.trackMat(
    new THREE.MeshBasicMaterial({
      map: getShadowTexture(),
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    })
  );
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.006;
  shadow.renderOrder = 0;
  group.add(shadow);

  // 高亮可调的那些材质（加色发光件 + 线），选中时整体提亮
  const glowMats = [];
  for (const m of kit.mats) {
    if (m.isMeshBasicMaterial && m.transparent && m.blending === THREE.AdditiveBlending) glowMats.push(m);
    if (m.isLineBasicMaterial && m.transparent) glowMats.push(m);
  }
  const baseOpacity = glowMats.map((m) => m.opacity);
  const phase = (opts.seed || 1) * 0.7;

  // 强调件（状态环 + 光柱）的材质引用：只有它们跟着 color / selectColor 换色。
  const accentMats = [];
  for (const h of spec.halo) {
    if (h && h.material && h.material.color) accentMats.push(h.material);
  }
  const beamColor =
    spec.beam && spec.beam.material && spec.beam.material.uniforms
      ? spec.beam.material.uniforms.uColor
      : null;

  /** 把强调件统一换成某个色（0xRRGGBB） */
  function applyAccent(hex) {
    for (const m of accentMats) m.color.setHex(hex);
    if (beamColor && beamColor.value) beamColor.value.setHex(hex);
  }

  let selected = false;
  let disposed = false;

  function update(t) {
    if (disposed) return;
    const time = isFinite(t) ? t : 0;
    // 竖向光柱：加色 + 可配置呼吸。pulse=0 时保持稳定，避免联合站远景闪烁。
    if (spec.beam && spec.beam.material && spec.beam.material.uniforms) {
      const u = spec.beam.material.uniforms;
      if (u.uTime) u.uTime.value = time;
      if (u.uOpacity) {
        const base = selected
          ? (beamCfg.selectedOpacity ?? (beamCfg.opacity ?? 0.42) * 1.8)
          : (beamCfg.opacity ?? 0.42);
        const pulse = Math.max(0, Math.min(1, beamCfg.pulse === undefined ? 0.14 : Number(beamCfg.pulse) || 0));
        u.uOpacity.value = base * (1 - pulse + pulse * Math.sin(time * 2.2 + phase));
      }
    }
    // 闪烁件（航空灯/告警灯）：2.8Hz，正弦取半波
    for (const item of kit.timed) {
      if (item && item.blink) {
        const s = Math.sin(time * Math.PI * 2 * 2.8 + phase);
        item.mat.opacity = selected ? 0.55 + 0.45 * Math.abs(s) : s > 0.3 ? 1 : 0.18;
      }
    }
    // 状态环缓慢自转
    for (const h of spec.halo) {
      if (h && h.rotation) h.rotation.y = time * 0.18 + phase;
    }
    // 脉冲环：向外扩散并淡出（gateway / 一次变 / 二次变）
    for (const p of spec.pulses) {
      if (!p || !p.userData || !p.userData.isPulse) continue;
      const speed = p.userData.speed || 1.2;
      const k = (time * speed + phase + (p.userData.phase || 0)) % 1;
      const s = 1 + k * 0.22;
      p.scale.set(s, 1, s);
      p.material.opacity = (p.userData.baseOpacity || 0.4) * (1 - k) * (selected ? 1.4 : 1);
    }
    // custom 出口自己的动画（风机转子 / 风电簇）
    if (custom && custom.update) custom.update(time);
  }

  function setSelected(on) {
    if (disposed) return;
    selected = !!on;
    for (let i = 0; i < glowMats.length; i++) {
      glowMats[i].opacity = clamp(baseOpacity[i] * (selected ? 1.85 : 1), 0, 1);
    }
    // 配了 selectColor 才换色；没配就只保留上面的提亮（不改变语义色）
    if (selectCol !== null) applyAccent(selected ? selectCol : accentCol);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const g of kit.geos) g.dispose();
    for (const m of kit.mats) m.dispose();
    for (const t of kit.texs) t.dispose();
    kit.geos.length = 0;
    kit.mats.length = 0;
    kit.texs.length = 0;
    kit.timed.length = 0;
    if (group.parent) group.parent.remove(group);
    group.clear();
  }

  return {
    group,
    type,
    r,
    hit,
    // 强调色 / 选中色（0xRRGGBB）：QA 与 ?icons=1 预览页要读
    color: accentCol,
    selectColor: selectCol,
    update,
    setSelected,
    dispose,
    getState: () => ({
      type,
      r,
      selected,
      disposed,
      color: accentCol,
      selectColor: selectCol,
      // patch 摘要（只记改了哪些顶层字段），排查「预览和主场景不一致」时用
      patch: opts.recipePatch ? Object.keys(opts.recipePatch).join(",") : "",
    }),
  };
}

/**
 * 把调用方的 recipePatch 合并到配方副本上：顶层浅合并，accent 的子键
 * （ring / beam）再各自浅合并；accent 子键写成 false 表示关掉该强调件。
 * 不传 patch 时原样返回配方引用，行为与旧版完全一致。
 */
function mergeRecipePatch(base, patch) {
  if (!base || !patch || typeof patch !== "object") return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (k === "accent" && v && typeof v === "object" && base.accent && typeof base.accent === "object") {
      const acc = { ...base.accent };
      for (const [ak, av] of Object.entries(v)) {
        acc[ak] = av && typeof av === "object" && acc[ak] && typeof acc[ak] === "object"
          ? { ...acc[ak], ...av }
          : av;
      }
      out.accent = acc;
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** 语义别名：调用方读起来是「释放这栋建筑」 */
export function disposeBuilding(handle) {
  if (handle && handle.dispose) handle.dispose();
}

/** 类型清单（?icons=1 预览页 / 配置校验用） */
export function listBuildingTypes() {
  return Object.keys(RECIPES);
}

/** 确定性伪随机（同 seed 同布局，避免每次刷新小抖动） */
function mulberry32(a) {
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export { RECIPES } from "./recipes.js";
