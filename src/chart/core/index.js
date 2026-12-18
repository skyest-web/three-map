/**
 * chart/core/index.js —— 图表内核出口
 *
 * 三个图表组件（bar / line / ring）共用这一层；新增图表类型时也只需要用到这里的工具。
 * 模块外请从 `@/chart` 引入，不要深引 core 内部文件。
 */
export { default as echarts } from "./echarts.js";
export { getPixelRatio, getViewScale, onViewScaleChange, watchViewScale } from "./scale.js";
export { normalizeChartData } from "./validate.js";
export { useChart } from "./useChart.js";
export { baseChartProps } from "./props.js";
export { assembleOption, useChartModel } from "./option.js";
export {
  DEFAULT_COLORS,
  FONT,
  MOTION,
  TOKENS,
  axis3D,
  baseGrid3D,
  baseLegend,
  baseTitle,
  baseTooltip,
  deepMerge,
  formatValue,
  glowPostEffect,
  hiddenAxis3D,
  prefersReducedMotion,
  toColorArray,
  tooltipRow,
} from "./theme.js";
export { default as ChartCanvas } from "./ChartCanvas.vue";
