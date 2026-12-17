/**
 * newmap/world/buildingTip.js —— 建筑悬停提示（单个 DOM 元素）
 *
 * 与 world/labels.js 的区别：
 *   - labels 是「一栋一个元素」，常驻在场景里跟着板块走；
 *   - 这里只有 **一个** 元素，鼠标移到哪栋建筑就搬到哪栋上面 —— 几十栋建筑
 *     不必各养一个 DOM，也不用在换图时逐个创建 / 销毁。
 *
 * 三个设计点：
 *   1. 内容与建筑一一对应：show() 的入参来自 world/buildings.js 的 tipOf(id)，
 *      同一栋建筑的 id / 名称 / 类型 / 状态不变时不会重排 DOM。
 *   2. 不挡视线、不打断交互：pointer-events: none —— 鼠标划过提示本身不会
 *      丢掉悬停（否则提示会跟着闪）；整体贴在建筑**顶部上方**，不盖住建筑本体。
 *   3. 流畅：位置用 transform 写，且只在位移 > 0.5px 时才写；
 *      显隐走 opacity 过渡（140ms），不做位移动画 —— 镜头在动时提示必须紧跟锚点。
 *
 * 越界处理：先按「锚点正上方」摆；上方放不下（贴到屏幕上沿）就翻到下方；
 * 再做一次四边夹紧，保证提示永远完整留在画布内。
 */

import { CFG } from "../config.js";

const K = CFG.building.tip;

/** 状态三态的中文名（与 engine/util.js 的 STATUS_COLOR 一一对应） */
const STATUS_TEXT = { normal: "正常", warn: "告警", limit: "越限" };

/**
 * @param {HTMLElement} container 与标签层同一个宿主（canvas 的父元素）
 */
export function createBuildingTip(container) {
  const root = document.createElement("div");
  root.className = "nm-btips";

  // 锚点上的定位环：提示框被夹到别处时，仍能看出「现在指的是哪栋」
  const pin = document.createElement("i");
  pin.className = "nm-btip__pin";

  const el = document.createElement("div");
  el.className = "nm-btip";
  el.setAttribute("role", "tooltip");

  const nameEl = document.createElement("div");
  nameEl.className = "nm-btip__name";
  const metaEl = document.createElement("div");
  metaEl.className = "nm-btip__meta";
  el.append(nameEl, metaEl);

  root.append(pin, el);
  container.appendChild(root);

  /** 当前内容指纹（内容没变就不重排、不重新测量） */
  let key = "";
  let shown = false;
  let w = 0;
  let h = 0;
  let x = -9999;
  let y = -9999;
  let px = -9999;
  let py = -9999;
  let below = false;

  function chip(text, cls) {
    const s = document.createElement("span");
    s.className = cls;
    s.textContent = text;
    return s;
  }

  function render(info) {
    nameEl.textContent = info.name;
    metaEl.replaceChildren(
      chip(info.typeLabel, "nm-btip__tag"),
      chip(STATUS_TEXT[info.status] || STATUS_TEXT.normal, `nm-btip__status is-${info.status}`),
    );
    if (info.hostName) metaEl.append(chip(info.hostName, "nm-btip__host"));
    // 地图外的建筑不属于任何区块，标一下它在哪
    if (info.offMap) metaEl.append(chip("地图外", "nm-btip__tag is-off"));
    // 自动布点的建筑不是业务数据，标一下避免误读成真实台账
    if (info.auto) metaEl.append(chip("示例", "nm-btip__tag is-auto"));
  }

  function setOn(on) {
    if (on === shown) return;
    shown = on;
    el.classList.toggle("is-on", on);
    pin.classList.toggle("is-on", on);
  }

  /**
   * 显示某栋建筑的提示；传 null = 隐藏。
   * @param {{id:string,name:string,typeLabel:string,status:string,hostName:?string,auto:boolean}|null} info
   */
  function show(info) {
    if (!info) {
      hide();
      return;
    }
    const k = `${info.id}|${info.name}|${info.typeLabel}|${info.status}|${info.hostName}|${info.offMap}|${info.auto}`;
    if (k !== key) {
      key = k;
      render(info);
      // 内容变了才需要重新测量（visibility:hidden 的元素仍然有布局，可以量）
      w = el.offsetWidth;
      h = el.offsetHeight;
    } else if (!w || !h) {
      w = el.offsetWidth;
      h = el.offsetHeight;
    }
    setOn(true);
  }

  function hide() {
    setOn(false);
  }

  /**
   * 每帧调用：把提示摆到锚点上方。
   * @param {(x:number,y:number,z:number)=>{x:number,y:number,visible:boolean,dist:number}} project
   * @param {{x:number,y:number,z:number}|null} anchor 建筑顶部（世界坐标）；null = 这帧不该显示
   */
  function update(project, anchor) {
    if (!shown) return;
    if (!anchor) {
      hide();
      return;
    }
    const p = project(anchor.x, anchor.y, anchor.z);
    if (!p.visible) {
      hide();
      return;
    }
    const W = root.clientWidth;
    const H = root.clientHeight;
    let tx = p.x - w / 2;
    let ty = p.y - h - K.gap;
    let flip = false;
    if (ty < K.pad) {
      // 上方放不下（贴到屏幕上沿）：翻到锚点下方
      ty = p.y + K.gap;
      flip = true;
    }
    tx = Math.min(Math.max(tx, K.pad), Math.max(K.pad, W - w - K.pad));
    ty = Math.min(Math.max(ty, K.pad), Math.max(K.pad, H - h - K.pad));

    if (Math.abs(tx - x) > 0.5 || Math.abs(ty - y) > 0.5) {
      x = tx;
      y = ty;
      el.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
    }
    if (Math.abs(p.x - px) > 0.5 || Math.abs(p.y - py) > 0.5) {
      px = p.x;
      py = p.y;
      pin.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
    }
    if (flip !== below) {
      below = flip;
      el.classList.toggle("is-below", flip);
    }
  }

  return {
    root,
    show,
    hide,
    update,
    isShown: () => shown,
    dispose() {
      root.remove();
      shown = false;
      key = "";
    },
  };
}
