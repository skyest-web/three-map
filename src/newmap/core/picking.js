/**
 * newmap/core/picking.js —— 射线拾取（只负责「光标下面是谁」）
 *
 * 目标列表由上层每帧给出（板块 + 当前可见的标记代理体），这里不做任何过滤策略，
 * 只按距离取最近的一个命中。拾取结果带 world 坐标命中点，
 * 涟漪 / 指针光斑都要用它在板块上定位。
 */

import * as THREE from "three";

export function createPicking({ camera, getTargets }) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  /**
   * @param {number} x NDC x（-1 左 … 1 右）
   * @param {number} y NDC y（-1 下 … 1 上）
   * @returns {{kind:string, id:string, point:THREE.Vector3, object:THREE.Object3D}|null}
   */
  function pickNdc(x, y) {
    const targets = getTargets?.() || [];
    if (!targets.length) return null;
    camera.updateMatrixWorld();
    raycaster.setFromCamera(ndc.set(x, y), camera);
    const hits = raycaster.intersectObjects(targets, false);
    if (!hits.length) return null;
    const hit = hits[0];
    const ud = hit.object.userData || {};
    if (!ud.pickId) return null;
    return {
      kind: ud.pickKind || "district",
      id: ud.pickId,
      point: hit.point.clone(),
      object: hit.object,
    };
  }

  return { pickNdc };
}
