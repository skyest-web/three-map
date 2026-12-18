/**
 * chart/core/useChart.js —— ECharts 实例的生命周期封装（三个图表组件共用）
 *
 * 解决的是同一批问题：
 *   1. 初始化：容器还没尺寸时不能 init（ECharts 会拿到 0×0），等有尺寸再创建；
 *   2. 像素比：按 devicePixelRatio × --app-scale 设缓冲，缩放档位变化时**重建实例**
 *      （zrender 的 dpr 在构造时固定，ECharts 没有 setPixelRatio）；
 *   3. 尺寸：ResizeObserver 跟随容器变化，rAF 合并同一帧内的多次回调；
 *   4. 销毁：dispose + 断开观察器 + 取消 rAF —— WebGL context 不释放会泄漏；
 *   5. 空数据：不创建实例（省一个 WebGL context），直接由组件渲染空态；
 *   6. 异常：init / setOption 抛错时进入 error 态，不让整个页面崩。
 *
 * 用法：
 *   const hostRef = ref(null);
 *   const { status, message, render } = useChart(hostRef, { option, enabled });
 *   // option: Ref<对象>；enabled: Ref<boolean>（false 时不创建实例）
 */
import { onBeforeUnmount, ref, watch } from "vue";

import echarts from "./echarts.js";
import { getPixelRatio, onViewScaleChange, watchViewScale } from "./scale.js";

/** 尺寸为 0 时最多等这么多帧，避免无限等待一个永远不出现的容器 */
const MAX_WAIT_FRAMES = 120;

/** 需要改写指针坐标的事件（zrender 会按支持情况注册 mouse 或 pointer 那一组） */
const POINTER_EVENTS = [
  "mousedown",
  "mousemove",
  "mouseup",
  "mouseout",
  "click",
  "dblclick",
  "contextmenu",
  "wheel",
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointerout",
];

/**
 * 修正 CSS zoom 下的指针坐标。
 *
 * 问题：zrender 的 clientToLocal 直接取 `e.offsetX / e.offsetY`，而 Chrome 在
 * `zoom` 下给的是**视觉像素**；画布的逻辑尺寸却是 `clientWidth`（未缩放）。
 * 两者差一个 --app-scale，于是 hover、tooltip、拖拽旋转全部偏到画布外面 ——
 * 实测 2K 档（zoom 1.25 / 2）下图表完全点不中。
 *
 * 做法：在捕获阶段把 offsetX / offsetY 改写成逻辑像素
 *   逻辑坐标 = (clientX - rect.left) × clientWidth / rect.width
 * 用比例换算而不是除以 --app-scale，是为了顺带兼容 transform: scale()。
 * zoom 为 1 时 rect.width === clientWidth，结果与浏览器原值一致，不会引入偏差。
 *
 * 监听挂在父节点上（捕获阶段）：事件目标是画布（宿主节点的子孙），
 * 父节点的捕获监听一定早于 zrender 挂在宿主节点上的冒泡监听。
 *
 * @param {HTMLElement} el zrender 的根节点（宿主）
 * @returns {() => void} 取消函数
 */
function patchPointerOffset(el) {
  const target = el.parentNode || el;

  const fix = (e) => {
    const rect = el.getBoundingClientRect();
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!rect.width || !rect.height || !w || !h) return;
    const zrX = (e.clientX - rect.left) * (w / rect.width);
    const zrY = (e.clientY - rect.top) * (h / rect.height);
    try {
      Object.defineProperty(e, "offsetX", { configurable: true, get: () => zrX });
      Object.defineProperty(e, "offsetY", { configurable: true, get: () => zrY });
    } catch {
      // 个别环境不允许改写：退回浏览器原值（zoom=1 下本来就正确）
    }
  };

  for (const type of POINTER_EVENTS) target.addEventListener(type, fix, true);
  return () => {
    for (const type of POINTER_EVENTS) target.removeEventListener(type, fix, true);
  };
}

export function useChart(hostRef, { option, enabled }) {
  const status = ref("idle"); // idle | ready | empty | error
  const message = ref("");

  let chart = null;
  let ro = null;
  let rafId = 0;
  let waitFrames = 0;
  let disposed = false;
  let offScale = null;
  let unpatchPointer = null;
  let unwatchOption = null;
  let unwatchEnabled = null;

  function destroy() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (ro) {
      ro.disconnect();
      ro = null;
    }
    if (unpatchPointer) {
      unpatchPointer();
      unpatchPointer = null;
    }
    if (chart) {
      try {
        chart.dispose();
      } catch (err) {
        console.error("[chart] dispose 出错", err);
      }
      chart = null;
    }
  }

  function applyOption() {
    if (!chart || disposed) return;
    const opt = option.value;
    if (!opt) return;
    try {
      // replaceMerge：系列数量变化时不会残留上一版的 series
      chart.setOption(opt, { replaceMerge: ["series"] });
      status.value = "ready";
      message.value = "";
    } catch (err) {
      console.error("[chart] setOption 出错", err);
      status.value = "error";
      message.value = "图表渲染失败";
    }
  }

  function create() {
    if (disposed) return;
    // 走到这里说明之前排的 rAF 已经执行完（或根本没有）。必须清掉 id：
    // 否则等待尺寸的那轮重试结束后 rafId 会一直留着旧值，
    // scheduleResize 看到非 0 就永远不再响应容器变化，图表会一直空白。
    rafId = 0;

    const el = hostRef.value;
    if (!el || chart) return;

    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) {
      // 容器还没布局好：下一帧再试，超过上限就放弃（容器可能被 display:none 藏起来了）
      if (waitFrames++ < MAX_WAIT_FRAMES) {
        rafId = requestAnimationFrame(create);
      } else {
        status.value = "idle";
      }
      return;
    }
    waitFrames = 0;

    try {
      chart = echarts.init(el, null, {
        renderer: "canvas",
        devicePixelRatio: getPixelRatio(w, h),
      });
    } catch (err) {
      console.error("[chart] init 出错", err);
      status.value = "error";
      message.value = "图表初始化失败（可能不支持 WebGL）";
      return;
    }

    // echarts-gl 拿不到 WebGL 时会在容器里塞一个 .ecgl-nowebgl 占位节点
    if (el.querySelector(".ecgl-nowebgl")) {
      destroy();
      status.value = "error";
      message.value = "当前环境不支持 WebGL，无法渲染 3D 图表";
      return;
    }

    unpatchPointer = patchPointerOffset(el);
    applyOption();
  }

  function scheduleResize() {
    if (rafId || disposed) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (disposed) return;
      const el = hostRef.value;
      if (!el || !el.clientWidth || !el.clientHeight) return;
      if (!chart) {
        // 之前容器尺寸一直是 0（折叠 / display:none），create() 等到上限后放弃了；
        // 现在有尺寸了，补建实例，否则图表会一直空白。
        if (!enabled.value) return;
        waitFrames = 0;
        create();
        return;
      }
      try {
        chart.resize();
      } catch (err) {
        console.error("[chart] resize 出错", err);
      }
    });
  }

  /** 重建实例：缩放档位变了（dpr 变了）或者从空数据变成有数据时用 */
  function rebuild() {
    destroy();
    if (disposed) return;
    if (!enabled.value) {
      status.value = "empty";
      return;
    }
    create();
  }

  function sync() {
    if (disposed) return;
    if (!enabled.value) {
      // 空数据：销毁实例，把 WebGL context 让出去
      destroy();
      status.value = "empty";
      message.value = "";
      return;
    }
    if (!chart) {
      create();
      return;
    }
    applyOption();
  }

  function observe() {
    const el = hostRef.value;
    if (!el || typeof ResizeObserver === "undefined") return;
    ro = new ResizeObserver(scheduleResize);
    ro.observe(el);
  }

  // ── 生命周期 ────────────────────────────────────────────
  const stopWatch = watch(
    () => hostRef.value,
    (el) => {
      if (!el || disposed) return;
      observe();
      sync();
    },
    { immediate: true, flush: "post" },
  );

  unwatchOption = watch(option, applyOption, { flush: "post" });
  unwatchEnabled = watch(enabled, sync, { flush: "post" });

  const stopScaleWatch = watchViewScale();
  offScale = onViewScaleChange(() => rebuild());

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopWatch();
    unwatchOption?.();
    unwatchEnabled?.();
    offScale?.();
    stopScaleWatch();
    destroy();
    status.value = "idle";
  }

  onBeforeUnmount(dispose);

  return { status, message, rebuild, dispose };
}
