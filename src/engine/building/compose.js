/**
 * compose.js —— 装配器：把「配方」变成 three 对象
 *
 * 层级：engine/building（纯 three）
 *
 * 这是全库唯一「按 kind 查零件表」的地方。加新建筑不需要改这里 ——
 * 只要 recipes.js 里写的 kind 在 primitives.PARTS 里存在。
 *
 * 装配顺序（有讲究）：基座 → 主体 parts → 状态强调（环/光柱）→ 闪烁件。
 * 强调件放最后，是为了让它们的加色混合叠在本体之上，不被本体盖住。
 */

import * as THREE from "three";
import { PARTS } from "./primitives.js";

/** 配方里 accent 的默认值（省得每条配方重复写） */
const ACCENT_DEFAULT = {
  ring: { rScale: 0.72, wScale: 0.02, opacity: 0.55, yScale: 0.02 },
  beam: { w: 0.14, h: 1.5, opacity: 0.42, yScale: 0.18 },
};

/**
 * 按配方装配一个建筑。
 * @param {object} kit 由 makeKit 创建的零件工厂
 * @param {object} recipe 配方（见 recipes.js）
 * @returns {{ halo: THREE.Object3D[], pulses: THREE.Object3D[], beam: THREE.Object3D|null }}
 */
export function compose(kit, recipe) {
  const halo = [];
  const pulses = [];
  let beamObj = null;

  // 1) 基座
  if (recipe.base && PARTS[recipe.base.kind]) {
    PARTS[recipe.base.kind](kit, recipe.base);
  }

  // 2) 主体零件
  for (const part of recipe.parts || []) {
    const fn = PARTS[part.kind];
    if (!fn) {
      console.warn(`[building] 配方 ${recipe.label || "?"} 里有个未知零件：${part.kind}`);
      continue;
    }
    fn(kit, part);
    if (part.kind === "beam") beamObj = kit.group.children[kit.group.children.length - 1];
  }

  // 3) 状态强调：外环 + 光柱（颜色由调用方注入 statusColor）
  const accent = recipe.accent || {};
  if (accent.ring !== false) {
    const r = { ...ACCENT_DEFAULT.ring, ...(accent.ring || {}) };
    PARTS.ring(kit, r);
    halo.push(kit.group.children[kit.group.children.length - 1]);
  }
  if (accent.beam !== false) {
    const b = { ...ACCENT_DEFAULT.beam, ...(accent.beam || {}) };
    PARTS.beam(kit, b);
    beamObj = kit.group.children[kit.group.children.length - 1];
  }

  // 4) 动画件：闪烁灯 + 脉冲环，由配方显式列出，这里只收集引用
  for (const child of kit.group.children) {
    if (child.userData && (child.userData.isBlinker || child.userData.isPulse)) pulses.push(child);
  }

  return { halo, pulses, beam: beamObj };
}

/** 给配方做体检：未知 kind 直接报出来（开发期在 ?icons=1 页面上跑） */
export function validateRecipe(recipe) {
  const missing = [];
  const check = (part) => {
    if (part && part.kind && !PARTS[part.kind]) missing.push(part.kind);
  };
  check(recipe.base);
  (recipe.parts || []).forEach(check);
  return missing;
}
