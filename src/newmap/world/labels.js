/**
 * newmap/world/labels.js —— DOM 标签层（区块名）
 *
 * 为什么用 DOM 而不是精灵：中文小字在 WebGL 里要贴图、缩放时还会糊；
 * DOM 文字永远清晰，而且能直接挂 hover / click 事件。
 * 代价是每帧要投影 + 写 transform —— 这里做了两件事把开销压住：
 *   1. 只在位置变化超过 0.5px 时才写样式；
 *   2. 状态类名（hover / selected / dim）只在变化时写，不每帧碰 classList。
 */

import { CFG } from "../config.js";

export function createLabels(container, { onPick, onDouble, onHover } = {}) {
  const root = document.createElement("div");
  root.className = "nm-labels";
  container.appendChild(root);

  /** id → { el, item, x, y, state } */
  const els = new Map();

  function clear() {
    for (const rec of els.values()) rec.el.remove();
    els.clear();
  }

  /**
   * @param {Array<{id:string,name:string,item:object}>} list
   */
  function setItems(list) {
    clear();
    for (const d of list) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "nm-label";
      el.dataset.id = d.id;
      const name = document.createElement("span");
      name.className = "nm-label__name";
      name.textContent = d.name;
      el.appendChild(name);
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onPick?.(d.id);
      });
      // 标签盖在 canvas 上面：双击标签时 canvas 收不到 dblclick，
      // 所以这里自己接一次，否则「双击下钻」在标签上会失效（只剩聚焦）
      el.addEventListener("dblclick", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        onDouble?.(d.id);
      });
      // 标签也是区块的「热区」：鼠标移到名字上等同于移到那块板上
      el.addEventListener("pointerenter", () => onHover?.(d.id));
      el.addEventListener("pointerleave", () => onHover?.(null));
      root.appendChild(el);
      els.set(d.id, { el, item: d.item, x: -9999, y: -9999, state: "", alpha: -1 });
    }
  }

  function setState(id, state) {
    const rec = els.get(id);
    if (!rec || rec.state === state) return;
    rec.state = state;
    rec.el.className = `nm-label${state ? ` ${state}` : ""}`;
  }

  /**
   * @param {(x:number,y:number,z:number)=>{x:number,y:number,visible:boolean,dist:number}} project
   * @param {{hoverId?:string|null, selectedId?:string|null, dimmed?:Set<string>|null}} st
   */
  function update(project, st) {
    for (const [id, rec] of els) {
      const it = rec.item;
      const p = project(it.center[0], it.lift + CFG.label.lift, it.center[1]);
      if (!p.visible) {
        if (rec.alpha !== 0) {
          rec.alpha = 0;
          rec.el.style.opacity = "0";
        }
        continue;
      }
      if (Math.abs(p.x - rec.x) > 0.5 || Math.abs(p.y - rec.y) > 0.5) {
        rec.x = p.x;
        rec.y = p.y;
        rec.el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
      // 板块还在沉浮时标签跟着淡入淡出；镜头拉得很远时也淡掉
      const far = Math.max(0, Math.min(1, (CFG.label.fadeDist - p.dist) / 18));
      const alpha = (1 - (it.fade || 0)) * far;
      if (Math.abs(alpha - rec.alpha) > 0.02) {
        rec.alpha = alpha;
        rec.el.style.opacity = alpha.toFixed(2);
      }
      let state = "";
      if (id === st.selectedId) state = "is-selected";
      else if (id === st.hoverId) state = "is-hover";
      else if (st.dimmed && st.dimmed.has(id)) state = "is-dim";
      setState(id, state);
    }
  }

  return {
    root,
    setItems,
    update,
    clear,
    dispose() {
      clear();
      root.remove();
    },
  };
}
