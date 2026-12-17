/**
 * newmap/core/controls.js —— 指针 / 滚轮 / 键盘 / 触控 → 相机目标
 *
 * 手势约定（地图式，而不是「模型查看器」式）：
 *   左键拖拽        抓地面平移（松手有惯性）
 *   右键 / Shift+左键 拖拽   旋转 + 俯仰
 *   滚轮            朝光标所在位置缩放
 *   双指            捏合缩放 + 扭转旋转 + 双指平移
 *   方向键 / WASD   平移      Q E 旋转      R F 俯仰      + - 缩放
 *
 * 这里只负责「把输入翻译成 rig 的目标变化」，不做拾取、不做业务判断。
 */

import * as THREE from "three";

import { CFG } from "../config.js";
import { clamp } from "./tween.js";

export function createControls({ dom, rig, onTap, onDoubleTap, onInteract, onKey }) {
  const C = CFG.camera;

  /** 当前按下的指针（触控双指要用） */
  const pointers = new Map();
  /** 当前拖拽状态 */
  let drag = null;
  /** 双指手势状态 */
  let pinch = null;
  /** 键盘按住集合（持续型按键在 update 里按帧推进，避免自动重复的顿挫感） */
  const pressed = new Set();
  /** 上一次「点击」的时间与位置（双击判定） */
  let lastTapAt = 0;
  let lastTapX = 0;
  let lastTapY = 0;

  const anchor = new THREE.Vector3();
  const tmpF = new THREE.Vector3();
  const tmpR = new THREE.Vector3();

  function ndcOf(clientX, clientY) {
    const r = dom.getBoundingClientRect();
    return [
      ((clientX - r.left) / Math.max(1, r.width)) * 2 - 1,
      -(((clientY - r.top) / Math.max(1, r.height)) * 2 - 1),
    ];
  }

  function isDragging() {
    return !!drag || !!pinch;
  }

  function modeOf(ev) {
    if (ev.pointerType === "touch") return "pan";
    if (ev.button === 2 || ev.button === 1) return "rotate";
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) return "rotate";
    return "pan";
  }

  // ── 指针 ────────────────────────────────────────────────
  function onPointerDown(ev) {
    dom.setPointerCapture?.(ev.pointerId);
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    onInteract?.();

    if (pointers.size === 2) {
      // 进入双指手势：取消单指拖拽
      drag = null;
      const [a, b] = [...pointers.values()];
      pinch = {
        dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      };
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const [nx, ny] = ndcOf(cx, cy);
      const p = rig.groundPointNdc(nx, ny, true);
      if (p) anchor.copy(p);
      rig.stopInertia();
      return;
    }

    if (pointers.size > 2) return;

    const mode = modeOf(ev);
    const [nx, ny] = ndcOf(ev.clientX, ev.clientY);
    const p = mode === "pan" ? rig.groundPointNdc(nx, ny, true) : null;
    drag = {
      id: ev.pointerId,
      mode,
      x: ev.clientX,
      y: ev.clientY,
      moved: 0,
      downAt: performance.now(),
      // 抓点：拖拽过程中这个地面点始终跟着光标走
      hasAnchor: !!p,
      vx: 0,
      vz: 0,
      vTheta: 0,
      vPolar: 0,
      lastAt: performance.now(),
    };
    if (p) anchor.copy(p);
    rig.stopInertia();
    dom.style.cursor = "grabbing";
  }

  function onPointerMove(ev) {
    const rec = pointers.get(ev.pointerId);
    if (rec) {
      rec.x = ev.clientX;
      rec.y = ev.clientY;
    }

    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const [nx, ny] = ndcOf(cx, cy);
      // 捏合：手指张开 → 推近（半径按 旧距离/新距离 缩放）
      rig.zoomAt(pinch.dist / dist, rig.groundPointNdc(nx, ny, true));
      // 扭转：双指连线转了多少度，方位角就跟多少
      let da = angle - pinch.angle;
      if (da > Math.PI) da -= Math.PI * 2;
      if (da < -Math.PI) da += Math.PI * 2;
      if (Math.abs(da) > 1e-4) rig.rotateBy(-da, 0);
      // 双指整体拖动：仍然抓地面
      const p = rig.groundPointNdc(nx, ny, true);
      if (p) rig.panBy(anchor.x - p.x, anchor.z - p.z);
      pinch.dist = dist;
      pinch.angle = angle;
      return;
    }

    if (!drag || drag.id !== ev.pointerId) return;
    const now = performance.now();
    const dt = Math.max(0.004, (now - drag.lastAt) / 1000);
    const dx = ev.clientX - drag.x;
    const dy = ev.clientY - drag.y;
    drag.x = ev.clientX;
    drag.y = ev.clientY;
    drag.lastAt = now;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    onInteract?.();

    if (drag.mode === "rotate") {
      const dTheta = -dx * C.rotateSpeed;
      const dPolar = -dy * C.rotateSpeed;
      rig.rotateBy(dTheta, dPolar);
      drag.vTheta += (dTheta / dt - drag.vTheta) * 0.5;
      drag.vPolar += (dPolar / dt - drag.vPolar) * 0.5;
      return;
    }

    if (!drag.hasAnchor) return;
    const [nx, ny] = ndcOf(ev.clientX, ev.clientY);
    const p = rig.groundPointNdc(nx, ny, true);
    if (!p) return;
    const ddx = anchor.x - p.x;
    const ddz = anchor.z - p.z;
    rig.panBy(ddx, ddz);
    drag.vx += (ddx / dt - drag.vx) * 0.5;
    drag.vz += (ddz / dt - drag.vz) * 0.5;
  }

  function onPointerUp(ev) {
    pointers.delete(ev.pointerId);
    dom.releasePointerCapture?.(ev.pointerId);
    if (pinch && pointers.size < 2) pinch = null;

    const d = drag;
    if (!d || d.id !== ev.pointerId) return;
    drag = null;
    dom.style.cursor = "grab";

    const dtMs = performance.now() - d.downAt;
    const isTap = d.moved < CFG.pick.clickSlop * 2 && dtMs < CFG.pick.clickMaxMs;

    if (!isTap) {
      // 拖拽松手：把最后一段速度交给 rig 做惯性滑行
      const stale = performance.now() - d.lastAt > 90;
      if (!stale) {
        if (d.mode === "rotate") rig.addInertia({ vTheta: d.vTheta, vPolar: d.vPolar });
        else rig.addInertia({ vx: d.vx, vz: d.vz });
      }
      return;
    }

    const now = performance.now();
    // 鼠标双击走浏览器原生 dblclick（比手写时间窗可靠）；
    // 触屏没有 dblclick，才在这里自己判一次双指点击
    if (ev.pointerType === "touch") {
      const near = Math.abs(ev.clientX - lastTapX) < 12 && Math.abs(ev.clientY - lastTapY) < 12;
      if (now - lastTapAt < CFG.pick.dblMs && near) {
        lastTapAt = 0;
        onDoubleTap?.(ev.clientX, ev.clientY);
        return;
      }
    }
    lastTapAt = now;
    lastTapX = ev.clientX;
    lastTapY = ev.clientY;
    onTap?.(ev.clientX, ev.clientY);
  }

  function onPointerCancel(ev) {
    pointers.delete(ev.pointerId);
    if (drag && drag.id === ev.pointerId) drag = null;
    if (pointers.size < 2) pinch = null;
    dom.style.cursor = "grab";
  }

  // ── 滚轮 ────────────────────────────────────────────────
  function onWheel(ev) {
    ev.preventDefault();
    onInteract?.();
    let d = ev.deltaY;
    if (ev.deltaMode === 1) d *= 33;
    else if (ev.deltaMode === 2) d *= 400;
    const factor = Math.exp(clamp(d, -400, 400) * C.wheelSpeed);
    const [nx, ny] = ndcOf(ev.clientX, ev.clientY);
    rig.zoomAt(factor, rig.groundPointNdc(nx, ny, true));
    // 缩放会打断惯性，否则滚轮和滑行会互相拉扯
    rig.stopInertia();
  }

  // ── 键盘 ────────────────────────────────────────────────
  const HOLD_KEYS = new Set([
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
    "w", "a", "s", "d", "q", "e", "r", "f", "+", "=", "-", "_",
  ]);

  function editable(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
  }

  function onKeyDown(ev) {
    if (editable(ev.target) || ev.metaKey || ev.altKey) return;
    const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    if (HOLD_KEYS.has(k)) {
      pressed.add(k);
      onInteract?.();
      ev.preventDefault();
      return;
    }
    if (ev.repeat) return;
    const handled = onKey?.(k, ev);
    if (handled) ev.preventDefault();
  }

  function onKeyUp(ev) {
    const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    pressed.delete(k);
  }

  function onBlur() {
    pressed.clear();
  }

  /** 按住型按键：每帧推进 */
  function update(dt) {
    if (!pressed.size) return;
    const pan = C.keyPanSpeed * rig.cur.radius * dt;
    rig.groundForward(tmpF);
    rig.groundRight(tmpR);
    let fx = 0;
    let fz = 0;
    if (pressed.has("ArrowUp") || pressed.has("w")) {
      fx += tmpF.x;
      fz += tmpF.z;
    }
    if (pressed.has("ArrowDown") || pressed.has("s")) {
      fx -= tmpF.x;
      fz -= tmpF.z;
    }
    if (pressed.has("ArrowRight") || pressed.has("d")) {
      fx += tmpR.x;
      fz += tmpR.z;
    }
    if (pressed.has("ArrowLeft") || pressed.has("a")) {
      fx -= tmpR.x;
      fz -= tmpR.z;
    }
    if (fx || fz) rig.panBy(fx * pan, fz * pan);

    const rot = C.keyRotateSpeed * dt;
    if (pressed.has("q")) rig.rotateBy(-rot, 0);
    if (pressed.has("e")) rig.rotateBy(rot, 0);
    if (pressed.has("r")) rig.rotateBy(0, -rot);
    if (pressed.has("f")) rig.rotateBy(0, rot);

    if (pressed.has("+") || pressed.has("=")) rig.zoomAt(Math.exp(-1.6 * dt), null);
    if (pressed.has("-") || pressed.has("_")) rig.zoomAt(Math.exp(1.6 * dt), null);
  }

  const onContextMenu = (ev) => ev.preventDefault();
  const onDblClick = (ev) => {
    ev.preventDefault();
    onInteract?.();
    onDoubleTap?.(ev.clientX, ev.clientY);
  };

  dom.style.cursor = "grab";
  dom.style.touchAction = "none";
  dom.addEventListener("pointerdown", onPointerDown);
  dom.addEventListener("pointermove", onPointerMove);
  dom.addEventListener("pointerup", onPointerUp);
  dom.addEventListener("pointercancel", onPointerCancel);
  dom.addEventListener("wheel", onWheel, { passive: false });
  dom.addEventListener("contextmenu", onContextMenu);
  dom.addEventListener("dblclick", onDblClick);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  return {
    update,
    isDragging,
    /** 悬停在可拾取对象上时由上层调用；拖拽中不改光标 */
    setPointerCursor(on) {
      if (isDragging()) return;
      dom.style.cursor = on ? "pointer" : "grab";
    },
    dispose() {
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("pointercancel", onPointerCancel);
      dom.removeEventListener("wheel", onWheel);
      dom.removeEventListener("contextmenu", onContextMenu);
      dom.removeEventListener("dblclick", onDblClick);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    },
  };
}
