<!--
  NewMapStage.vue —— 新地图模块的宿主舞台

  职责只有三件：
    1. 给 createNewMap() 一个 DOM 宿主（canvas 与标签层由模块自己挂进去）；
    2. 把模块事件翻译成几个 ref，供地图内控件（视角 / 图层 / 地图切换）渲染；
    3. 卸载时 dispose()（否则 WebGL context 会泄漏）。

  不做：任何业务数据请求、任何 three 操作、任何面板。
  控件全部是「地图自身的交互」：视角预设、图层开关、缩放、复位、换图。
-->
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

import { mapIndex } from "@/api/geometry.js";
import {
  Bar3DChart,
  ChartPanel,
  DEMO_BAR_DATA,
  DEMO_LINE_DATA,
  DEMO_RING_DATA,
  Line3DChart,
  Ring3DChart,
} from "@/chart";
import { PanelModule, PanelRegion } from "@/components";

import { CFG } from "../config.js";
import { createNewMap } from "../index.js";
import "../styles/newmap.css";

/**
 * 左右两侧的模块区：每侧 2 个子模块。
 * 外壳统一用 ChartPanel（内部复用 @/components/layout/PanelModule），
 * 图表本体按 chart 字段分流到 @/chart 里的三个组件。
 *
 * ⚠️ data 目前接的是 @/chart 的**演示数据**，不是业务数据；接真实数据前请勿据此出图。
 */
const PANEL_REGIONS = [
  {
    id: "left",
    modules: [
      { id: "l1", title: "分布式新能源容量", chart: "bar", unit: "MW", data: DEMO_BAR_DATA },
      { id: "l2", title: "分布式新能源发电量", chart: "line", unit: "", data: DEMO_LINE_DATA },
    ],
  },
  {
    id: "right",
    modules: [
      { id: "r1", title: "全油田实时功率曲线", chart: "line", unit: "", data: DEMO_LINE_DATA },
      { id: "r2", title: "柔性负荷响应数据", chart: "ring", unit: "", data: DEMO_RING_DATA },
    ],
  },
];

/** 图表数据校验结果：开发期打到控制台，接真实数据后换成业务自己的提示 */
function onValidate({ errors, warnings }) {
  for (const e of errors) console.warn("[chart] 数据错误：", e);
  for (const w of warnings) console.warn("[chart] 数据提示：", w);
}

const hostRef = ref(null);
const compassRef = ref(null);
const zoomFillRef = ref(null);

let map = null;
let hudRaf = 0;

// ── 展示状态（由模块事件驱动）──────────────────────────
const mapId = ref("");
const mapTitle = ref("");
const districtCount = ref(0);
const buildingCount = ref(0);
const linkCount = ref(0);
const depth = ref(0);
const view = ref("tilt");
const hoverName = ref("");
const hoverBuildingName = ref("");
const selectedName = ref("");
const fps = ref(0);
const layers = ref({ plate: true, marker: true, label: true, grid: true, glow: true, building: true, link: true });

const VIEWS = [
  { id: "tilt", label: "倾斜" },
  { id: "top", label: "俯视" },
  { id: "low", label: "低空" },
  { id: "orbit", label: "环绕" },
];

const LAYERS = [
  { id: "plate", label: "板块" },
  { id: "building", label: "建筑" },
  { id: "link", label: "连线" },
  { id: "marker", label: "标记" },
  { id: "label", label: "标签" },
  { id: "grid", label: "网格" },
  { id: "glow", label: "光效" },
];

/** 切换条上的短名：「第一采油厂」→「一厂」，「采油厂区」→「厂区」 */
function shortOf(title) {
  const m = /^第([一二三四五六七八九十])采油厂$/.exec(title);
  if (m) return `${m[1]}厂`;
  if (title === "采油厂区") return "厂区";
  return title.replace(/油田$/, "");
}

const chips = computed(() => mapIndex.map((m) => ({ id: m.id, label: shortOf(m.title), title: m.title })));

const metaText = computed(() => {
  const parts = [`${districtCount.value} 个区块`];
  if (buildingCount.value) parts.push(`${buildingCount.value} 栋建筑`);
  if (linkCount.value) parts.push(`${linkCount.value} 条连线`);
  if (hoverBuildingName.value) parts.push(`悬停 ${hoverBuildingName.value}`);
  else if (hoverName.value) parts.push(`悬停 ${hoverName.value}`);
  else if (selectedName.value) parts.push(`选中 ${selectedName.value}`);
  return parts.join(" · ");
});

// ── 控件动作 ───────────────────────────────────────────
function pickMap(id) {
  if (!map || id === mapId.value) return;
  map.setMap(id, { transition: "enter" });
}

function pickView(id) {
  map?.setView(id);
}

function toggleLayer(id) {
  map?.setLayer(id, !layers.value[id]);
}

function back() {
  map?.back();
}

function reset() {
  map?.refit();
}

function zoomIn() {
  map?.zoomBy(0.72);
}

function zoomOut() {
  map?.zoomBy(1.38);
}

/** 指南针 / 缩放条：每帧直接读相机状态写 DOM，不进响应式（避免 60fps 的依赖收集） */
function syncHud() {
  hudRaf = requestAnimationFrame(syncHud);
  if (!map || !map.rig) return;
  const cur = map.rig.cur;
  if (compassRef.value) {
    compassRef.value.style.transform = `rotate(${(-cur.theta * 180) / Math.PI}deg)`;
  }
  if (zoomFillRef.value) {
    // 缩放条：按距离的对数映射（近 = 满格）
    const lo = Math.log(CFG.camera.minDistance);
    const hi = Math.log(CFG.camera.maxDistance);
    const k = 1 - (Math.log(cur.radius) - lo) / (hi - lo);
    zoomFillRef.value.style.transform = `scaleX(${Math.max(0.04, Math.min(1, k)).toFixed(3)})`;
  }
}

onMounted(() => {
  const host = hostRef.value;
  if (!host) return;
  map = createNewMap(host);

  map.on("map", (e) => {
    mapId.value = e.id;
    mapTitle.value = e.title;
    districtCount.value = e.districts;
    buildingCount.value = e.buildings || 0;
    linkCount.value = e.links || 0;
    depth.value = e.depth;
    selectedName.value = "";
    hoverName.value = "";
    hoverBuildingName.value = "";
  });
  map.on("view", (e) => {
    view.value = e.name;
  });
  map.on("layer", (e) => {
    layers.value = { ...layers.value, [e.name]: e.on };
  });
  map.on("hover", (e) => {
    hoverName.value = e.name || "";
  });
  map.on("hoverBuilding", (e) => {
    hoverBuildingName.value = e.name || "";
  });
  map.on("select", (e) => {
    selectedName.value = e.name || "";
  });
  map.on("fps", (e) => {
    fps.value = e.fps;
  });

  // 初始图：默认采油厂区总图，可用 ?map=liuchang 指定
  const q = new URLSearchParams(window.location.search).get("map");
  const start = mapIndex.some((m) => m.id === q) ? q : "caiyouchangqu";
  map.setMap(start);

  syncHud();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(hudRaf);
  map?.dispose();
  map = null;
});
</script>

<template>
  <div class="nm-stage">
    <div ref="hostRef" class="nm-stage__host" />
    <div class="nm-stage__vignette" />
    <!-- 四边发光：静态画框 + 呼吸光晕（纯装饰，aria 隐藏） -->
    <div class="nm-stage__edge" />
    <div class="nm-stage__edge-halo" aria-hidden="true" />

    <!-- 左右侧模块区：外壳统一用 ChartPanel，图表本体按类型分流到 @/chart -->
    <PanelRegion v-for="r in PANEL_REGIONS" :key="r.id" :side="r.id">
      <template v-for="(m, i) in r.modules" :key="m.id">
        <ChartPanel v-if="m.chart" :title="m.title" :unit="m.unit" :index="i">
          <Bar3DChart
            v-if="m.chart === 'bar'"
            :data="m.data"
            :unit="m.unit"
            @validate="onValidate"
          />
          <Line3DChart
            v-else-if="m.chart === 'line'"
            :data="m.data"
            :unit="m.unit"
            @validate="onValidate"
          />
          <Ring3DChart
            v-else-if="m.chart === 'ring'"
            :data="m.data"
            :unit="m.unit"
            @validate="onValidate"
          />
        </ChartPanel>
        <PanelModule v-else :title="m.title" :index="i" />
      </template>
    </PanelRegion>

    <!-- 左上：当前地图 + 状态读数 -->
    <div class="nm-hud nm-title">
      <div class="nm-card nm-title__main">
        <i class="nm-title__bar" />
        <div class="nm-title__text">
          <span class="nm-title__name">{{ mapTitle || "加载中" }}</span>
          <span class="nm-title__meta">{{ metaText }}</span>
        </div>
      </div>
      <button v-if="depth > 0" type="button" class="nm-card nm-btn" @click="back">← 返回上级</button>
    </div>
    <div class="nm-fps">{{ fps }} FPS</div>

    <!-- 顶部：地图切换 -->
    <div class="nm-hud nm-card nm-maps">
      <button
        v-for="m in chips"
        :key="m.id"
        type="button"
        class="nm-btn"
        :class="{ 'is-on': m.id === mapId }"
        :title="m.title"
        @click="pickMap(m.id)"
      >{{ m.label }}</button>
    </div>

    <!-- 右上：操作提示 -->
    <div class="nm-hud nm-card nm-hint">
      <kbd>左键拖拽</kbd>平移
      <kbd>右键拖拽</kbd>旋转
      <kbd>滚轮</kbd>缩放
      <kbd>双击</kbd>聚焦 / 下钻
      <kbd>双击空白</kbd>返回上级
      <kbd>空格</kbd>环绕
    </div>

    <!-- 底部：视角预设 -->
    <div class="nm-hud nm-card nm-views">
      <button
        v-for="v in VIEWS"
        :key="v.id"
        type="button"
        class="nm-btn"
        :class="{ 'is-on': view === v.id }"
        @click="pickView(v.id)"
      >{{ v.label }}</button>
    </div>

    <!-- 左下：图层 -->
    <div class="nm-hud nm-card nm-layers">
      <button
        v-for="l in LAYERS"
        :key="l.id"
        type="button"
        class="nm-btn"
        :class="{ 'is-on': layers[l.id] }"
        @click="toggleLayer(l.id)"
      >{{ l.label }}</button>
    </div>

    <!-- 右下：指南针 + 缩放 + 复位 -->
    <div class="nm-hud nm-side">
      <button type="button" class="nm-card nm-compass" title="点击复位视角" @click="reset">
        <svg ref="compassRef" viewBox="0 0 44 44" aria-hidden="true">
          <circle cx="22" cy="22" r="19" fill="none" stroke="rgba(88,232,255,0.28)" stroke-width="1" />
          <path d="M22 7 L26 22 L22 19 L18 22 Z" fill="#58e8ff" />
          <path d="M22 37 L26 22 L22 25 L18 22 Z" fill="rgba(125,166,181,0.55)" />
        </svg>
      </button>
      <div class="nm-card nm-zoom">
        <button type="button" class="nm-btn" title="放大" @click="zoomIn">＋</button>
        <div class="nm-zoom__gauge"><i ref="zoomFillRef" class="nm-zoom__fill" /></div>
        <button type="button" class="nm-btn" title="缩小" @click="zoomOut">－</button>
      </div>
    </div>
  </div>
</template>
