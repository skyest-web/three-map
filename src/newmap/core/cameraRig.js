/**
 * newmap/core/cameraRig.js —— 相机状态机（球坐标 + 阻尼跟随 + 飞行补间）
 *
 * 为什么自己写而不用 OrbitControls：
 *   1. 地图的手感是「抓地面」而不是「绕物体转」：左键拖的是地面上的点，
 *      缩放要朝光标所在的位置推——这两件事 OrbitControls 都要绕一大圈。
 *   2. 视角预设 / 聚焦 / 换图都要走同一套「球坐标飞行」，终点由 rig 统一结算，
 *      不会出现「控制器阻尼把手动插值吃掉」这种两套状态互相打架的问题。
 *   3. 任何时刻只有 cur / goal 两个状态，交互只改 goal，cur 每帧阻尼追上——
 *      惯性、缩放、旋转自然就都是平滑的。
 *
 * 状态：
 *   target —— 视线落点（始终在 y=0 的地面上）
 *   radius —— 相机到 target 的距离
 *   polar  —— 与竖直方向的夹角（0 = 正俯视）
 *   theta  —— 绕 Y 轴的方位角
 */

import * as THREE from "three";

import { CFG, DEG } from "../config.js";
import { clamp, damp, easeInOutCubic, shortestAngle } from "./tween.js";

const GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

export function createCameraRig(camera) {
  const C = CFG.camera;

  const cur = { target: new THREE.Vector3(0, 0, 0), radius: 46, polar: CFG.views.tilt.polar, theta: CFG.views.tilt.azimuth };
  const goal = { target: cur.target.clone(), radius: cur.radius, polar: cur.polar, theta: cur.theta };

  /** 飞行补间（null = 没有在飞） */
  let tween = null;
  /** 松手后的惯性速度（世界单位/秒、弧度/秒） */
  const inertia = { vx: 0, vz: 0, vTheta: 0, vPolar: 0 };
  /** 自动环绕角速度（弧度/秒） */
  let orbitSpeed = 0;
  /** 环绕临时挂起（用户正在拖拽时不跟手势抢相机） */
  let orbitHold = false;
  /** target 允许活动的范围（世界坐标），null = 不限制 */
  let bounds = null;

  const probe = new THREE.PerspectiveCamera();
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tmpHit = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();

  function positionOf(s, out) {
    const sp = Math.sin(s.polar);
    return out.set(
      s.target.x + s.radius * sp * Math.sin(s.theta),
      s.target.y + s.radius * Math.cos(s.polar),
      s.target.z + s.radius * sp * Math.cos(s.theta),
    );
  }

  function applyToCamera() {
    positionOf(cur, camera.position);
    camera.lookAt(cur.target);
  }

  function clampGoal() {
    goal.radius = clamp(goal.radius, C.minDistance, C.maxDistance);
    goal.polar = clamp(goal.polar, C.minPolar, C.maxPolar);
    if (!bounds) return;
    const px = (bounds.maxX - bounds.minX) * C.boundsPad;
    const pz = (bounds.maxZ - bounds.minZ) * C.boundsPad;
    goal.target.x = clamp(goal.target.x, bounds.minX - px, bounds.maxX + px);
    goal.target.z = clamp(goal.target.z, bounds.minZ - pz, bounds.maxZ + pz);
  }

  /** 立刻把 cur 对齐到 goal（初始化 / 重置时用） */
  function snap() {
    cur.target.copy(goal.target);
    cur.radius = goal.radius;
    cur.polar = goal.polar;
    cur.theta = goal.theta;
    tween = null;
    inertia.vx = inertia.vz = inertia.vTheta = inertia.vPolar = 0;
    applyToCamera();
  }

  /**
   * 飞行到指定状态。没给的字段保持当前 goal。
   * @param {{target?:THREE.Vector3, radius?:number, polar?:number, theta?:number}} to
   * @param {{duration?:number, ease?:(t:number)=>number}} [opt]
   */
  function flyTo(to, opt = {}) {
    const duration = Math.max(0.01, opt.duration ?? CFG.motion.flyDur);
    const ease = opt.ease ?? easeInOutCubic;
    const from = {
      target: cur.target.clone(),
      radius: cur.radius,
      polar: cur.polar,
      theta: cur.theta,
    };
    const dst = {
      target: (to.target ? to.target.clone() : goal.target.clone()),
      radius: to.radius ?? goal.radius,
      polar: to.polar ?? goal.polar,
      theta: to.theta ?? goal.theta,
    };
    // 约束先落在终点上（否则飞到一半被钳住会「先冲过头再弹回」）
    const keep = goal.target.clone();
    goal.target.copy(dst.target);
    goal.radius = dst.radius;
    goal.polar = dst.polar;
    goal.theta = dst.theta;
    clampGoal();
    dst.target.copy(goal.target);
    dst.radius = goal.radius;
    dst.polar = goal.polar;
    dst.theta = goal.theta;
    goal.target.copy(keep);
    tween = {
      from,
      to: dst,
      // 方位角走最短弧，避免为了转 20° 绕一整圈
      dTheta: shortestAngle(from.theta, dst.theta),
      dur: duration,
      ease,
      t: 0,
    };
    inertia.vx = inertia.vz = inertia.vTheta = inertia.vPolar = 0;
    // 飞行起点 = 当前实际位置（可能是上一段飞行被打断的中间态）
    goal.target.copy(cur.target);
    goal.radius = cur.radius;
    goal.polar = cur.polar;
    goal.theta = cur.theta;
  }

  /** 用户一动手就打断飞行（否则会和手势抢相机） */
  function interrupt() {
    if (!tween) return;
    tween = null;
    goal.target.copy(cur.target);
    goal.radius = cur.radius;
    goal.polar = cur.polar;
    goal.theta = cur.theta;
  }

  /**
   * 朝某个地面点缩放：anchor 在屏幕上保持不动（滚轮缩放的核心手感）。
   * @param {number} factor >1 拉远，<1 推近
   * @param {THREE.Vector3|null} anchor 世界坐标的地面点
   */
  function zoomAt(factor, anchor) {
    interrupt();
    const r0 = goal.radius;
    const r1 = clamp(r0 * factor, C.minDistance, C.maxDistance);
    if (anchor) {
      const k = r1 / r0;
      goal.target.x = anchor.x + (goal.target.x - anchor.x) * k;
      goal.target.z = anchor.z + (goal.target.z - anchor.z) * k;
    }
    goal.radius = r1;
    clampGoal();
  }

  function rotateBy(dTheta, dPolar) {
    interrupt();
    goal.theta += dTheta;
    goal.polar = clamp(goal.polar + dPolar, C.minPolar, C.maxPolar);
  }

  /** 地面平移（世界单位） */
  function panBy(dx, dz) {
    interrupt();
    goal.target.x += dx;
    goal.target.z += dz;
    clampGoal();
  }

  /** 松手惯性：速度按 inertiaDecay 指数衰减 */
  function addInertia(v) {
    inertia.vx = clamp(v.vx || 0, -C.inertiaMax, C.inertiaMax);
    inertia.vz = clamp(v.vz || 0, -C.inertiaMax, C.inertiaMax);
    inertia.vTheta = clamp(v.vTheta || 0, -6, 6);
    inertia.vPolar = clamp(v.vPolar || 0, -6, 6);
  }

  function stopInertia() {
    inertia.vx = inertia.vz = inertia.vTheta = inertia.vPolar = 0;
  }

  function setOrbit(on) {
    orbitSpeed = on ? C.orbitSpeed : 0;
  }

  /** 环绕挂起：拖拽期间暂停推进，松手后继续（不影响「环绕」开关本身的状态） */
  function setOrbitHold(hold) {
    orbitHold = !!hold;
  }

  function isFlying() {
    return !!tween;
  }

  /** 限制 target 的活动范围（世界坐标包围盒） */
  function setBounds(box) {
    bounds = box ? { ...box } : null;
  }

  /**
   * 屏幕 NDC → y=0 地面上的世界点。
   * @param {boolean} useGoal true = 用「目标状态」算（拖拽 / 缩放时用，避免阻尼反馈抖动）
   */
  function groundPointNdc(x, y, useGoal = true) {
    const s = useGoal ? goal : cur;
    probe.fov = camera.fov;
    probe.aspect = camera.aspect;
    probe.near = camera.near;
    probe.far = camera.far;
    probe.updateProjectionMatrix();
    positionOf(s, probe.position);
    probe.lookAt(s.target);
    probe.updateMatrixWorld(true);
    raycaster.setFromCamera(ndc.set(x, y), probe);
    const hit = raycaster.ray.intersectPlane(GROUND, tmpHit);
    return hit ? tmpHit : null;
  }

  /**
   * 「刚好装下」一块内容所需的相机距离。
   *
   * 推导：设内容在视线方向上的半纵深为 u = boxD/2、俯仰角为 polar，
   * 靠近相机的那条边在视轴上的深度是 d - u·sin(polar)，它在屏幕上的偏移是 u·cos(polar)，
   * 要让这条边不出画就得  u·cos(polar) ≤ (d - u·sin(polar))·tan(fov/2)
   * →  d ≥ u·(cos(polar)/tan(fov/2) + sin(polar))。
   * 横向同理（宽度偏移垂直于视轴，但要按近边的深度算）。
   * 少了那个 sin 项，斜视时近边一定会被裁掉一圈 —— 这是旧取景里「地图总有一边出血」的原因。
   *
   * @param {number} boxW 内容宽（世界 X）
   * @param {number} boxD 内容深（世界 Z）
   * @param {number} polar 俯仰角
   * @param {number} zoom >1 留边
   */
  function fitDistance(boxW, boxD, polar, zoom = 1) {
    const vFov = camera.fov * DEG;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const u = boxD / 2;
    const sinP = Math.sin(polar);
    const distV = u * (Math.cos(polar) / Math.tan(vFov / 2) + sinP);
    const distH = boxW / 2 / Math.tan(hFov / 2) + u * sinP;
    return Math.max(distV, distH) * zoom;
  }

  function update(dt) {
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.dur);
      const k = tween.ease(tween.t);
      cur.target.lerpVectors(tween.from.target, tween.to.target, k);
      cur.radius = tween.from.radius + (tween.to.radius - tween.from.radius) * k;
      cur.polar = tween.from.polar + (tween.to.polar - tween.from.polar) * k;
      cur.theta = tween.from.theta + tween.dTheta * k;
      if (tween.t >= 1) {
        goal.target.copy(tween.to.target);
        goal.radius = tween.to.radius;
        goal.polar = tween.to.polar;
        goal.theta = tween.to.theta;
        tween = null;
      }
      applyToCamera();
      return;
    }

    // 惯性 + 自动环绕只作用在 goal 上，cur 依旧阻尼跟随
    if (orbitSpeed && !orbitHold) goal.theta += orbitSpeed * dt;
    if (inertia.vx || inertia.vz || inertia.vTheta || inertia.vPolar) {
      goal.target.x += inertia.vx * dt;
      goal.target.z += inertia.vz * dt;
      goal.theta += inertia.vTheta * dt;
      goal.polar += inertia.vPolar * dt;
      const decay = Math.exp(-C.inertiaDecay * dt);
      inertia.vx *= decay;
      inertia.vz *= decay;
      inertia.vTheta *= decay;
      inertia.vPolar *= decay;
      if (Math.abs(inertia.vx) + Math.abs(inertia.vz) < 1e-3) inertia.vx = inertia.vz = 0;
      if (Math.abs(inertia.vTheta) + Math.abs(inertia.vPolar) < 1e-4) inertia.vTheta = inertia.vPolar = 0;
    }
    clampGoal();

    const k = 1 - Math.exp(-C.stiffness * dt);
    cur.target.x = damp(cur.target.x, goal.target.x, C.stiffness, dt);
    cur.target.z = damp(cur.target.z, goal.target.z, C.stiffness, dt);
    cur.radius += (goal.radius - cur.radius) * k;
    cur.polar += (goal.polar - cur.polar) * k;
    cur.theta += (goal.theta - cur.theta) * k;
    applyToCamera();
  }

  /** 相机当前朝向在地面上的「前」方向（键盘平移 / 惯性用） */
  function groundForward(out) {
    return out.set(-Math.sin(cur.theta), 0, -Math.cos(cur.theta));
  }
  function groundRight(out) {
    return out.set(Math.cos(cur.theta), 0, -Math.sin(cur.theta));
  }

  function getState() {
    return {
      target: cur.target.toArray().map((n) => +n.toFixed(3)),
      radius: +cur.radius.toFixed(3),
      polarDeg: +(cur.polar / DEG).toFixed(2),
      azimuthDeg: +(cur.theta / DEG).toFixed(2),
      flying: !!tween,
      orbit: orbitSpeed !== 0,
      orbitHold,
    };
  }

  return {
    cur,
    goal,
    update,
    snap,
    flyTo,
    interrupt,
    zoomAt,
    rotateBy,
    panBy,
    addInertia,
    stopInertia,
    setOrbit,
    setOrbitHold,
    isFlying,
    setBounds,
    groundPointNdc,
    groundForward,
    groundRight,
    fitDistance,
    positionOf,
    getState,
  };
}
