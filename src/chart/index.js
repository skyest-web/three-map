/**
 * src/chart —— 独立图表模块（唯一入口）
 *
 * 所有图表相关组件集中在这里，统一从本文件导出；模块外不要深引内部文件。
 * 依赖方向：chart → components/layout（外壳复用 PanelModule），反向不依赖。
 *
 * 目录结构：
 *   ChartPanel.vue      图表面板外壳（标题栏 / 单位 / loading / empty），不含图表引擎
 *   core/               内核：ECharts 按需注册、缩放、数据校验、默认配置、实例生命周期
 *   bar/                Bar3DChart   三维柱状图
 *   line/               Line3DChart  三维折线图
 *   ring/               Ring3DChart  三维环形图（占比）
 *   data/demo.js        示例数据（⚠️ 演示数据，不是真实业务数据）
 *
 * 约定（与 src/components 一致）：
 *   1. 文件名 = 组件名 = PascalCase；一个文件只放一个组件；
 *   2. 样式写在组件自己的 <style scoped>，不新增全局样式；
 *   3. 颜色 / 圆角 / 时长走 --nm-* 令牌（宿主 .nm-stage 提供，组件内带同值兜底）；
 *   4. 尺寸写 1K 基准 px，随 body 的 zoom(--app-scale) 缩放，组件内不写 vh / vw；
 *   5. 动效遵守 prefers-reduced-motion。
 *
 * 三个图表组件共用同一套 props（见 core/props.js）：
 *   data / width / height / color / title / tooltip / unit / digits
 *   legend / glow / autoRotate / emptyText / option
 * 并统一派发 validate 事件：{ ok, empty, errors, warnings }。
 *
 * 用法：
 *   import { ChartPanel, Bar3DChart, Line3DChart, Ring3DChart } from "@/chart";
 *
 *   <ChartPanel title="月度对比" unit="MW">
 *     <Bar3DChart :data="data" unit="MW" @validate="onValidate" />
 *   </ChartPanel>
 *
 * 扩展新图表类型：
 *   1. 新建 src/chart/<type>/<Type>Chart.vue，defineProps({ ...baseChartProps })；
 *   2. 用 useChartModel() 做校验与空态，用 assembleOption() 组装 option；
 *   3. 模板里只放一个 <ChartCanvas>；
 *   4. 在 core/echarts.js 里补注册对应的 echarts-gl 安装器；
 *   5. 在本文件补一行导出。
 */

// ── 组件 ──────────────────────────────────────────────
export { default as ChartPanel } from "./ChartPanel.vue";
export { default as Bar3DChart } from "./bar/Bar3DChart.vue";
export { default as Line3DChart } from "./line/Line3DChart.vue";
export { default as Ring3DChart } from "./ring/Ring3DChart.vue";

// ── 示例数据（演示用，非真实业务数据）────────────────────
export {
  DEMO_BAR_DATA,
  DEMO_BROKEN_DATA,
  DEMO_EMPTY_DATA,
  DEMO_LINE_DATA,
  DEMO_RING_DATA,
} from "./data/demo.js";

// ── 扩展新图表类型时需要的内核工具 ───────────────────────
export {
  ChartCanvas,
  DEFAULT_COLORS,
  FONT,
  MOTION,
  TOKENS,
  assembleOption,
  axis3D,
  baseChartProps,
  baseGrid3D,
  deepMerge,
  formatValue,
  hiddenAxis3D,
  normalizeChartData,
  toColorArray,
  tooltipRow,
  useChartModel,
} from "./core/index.js";
