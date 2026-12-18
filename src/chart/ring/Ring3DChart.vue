<!--
  Ring3DChart.vue —— 三维环形图（占比）

  目录：src/chart/ring/
  约定见 src/components/layout/PanelModule.vue 顶部注释。

  数据契约（与 Bar3DChart / Line3DChart 完全一致）：
    data = {
      categories: string[],                              // 扇区名
      series: [{ name: string, data: (number|null)[] }],  // 只用第一个系列
    }
    数值必须非负（占比没有负数），合计必须 > 0；缺失 / 0 的类目不画扇区，但保留在图例里。

  实现说明（echarts-gl 没有原生 3D 环形图）：
    每个扇区用 3 个 parametric surface 拼成一个「管」：
      1. 管身：u 走角度，v∈[0,3] 沿截面矩形走 外壁 → 顶面 → 内壁（底面贴地，不画）；
      2. 起始端盖：u 走半径、v 走高度、角度固定；
      3. 结束端盖：同上，u 方向反过来，让法线朝向扇区外侧。
    同一扇区的 3 个 series 共用同一个 name，图例按名切换时会一起开关，
    提示框也靠 seriesName 反查扇区数据。

    parametric 的数据是「外层 v × 内层 u」生成的，所以 dataShape = [vCount, uCount]。
    这里显式给出 dataShape，避免 echarts-gl 自己去猜（它按 u 是否回退来推断，遇到
    端盖这种 2×2 的网格容易猜错）。

  用法：
    <Ring3DChart :data="data" unit="万吨" @validate="onValidate" />
-->
<script setup>
import { computed } from "vue";

import {
  ChartCanvas,
  FONT,
  MOTION,
  TOKENS,
  assembleOption,
  baseChartProps,
  formatValue,
  hiddenAxis3D,
  toColorArray,
  tooltipRow,
  useChartModel,
} from "../core/index.js";

/** x / y 轴的数据范围 ±AXIS_HALF；环形外半径占其中的 68%，给右侧图例留出余量 */
const AXIS_HALF = 50;
const OUTER = 34;
/** 扇区之间留白（度） */
const GAP_DEG = 2;
/** 每段弧长（度）：越小越圆滑，但顶点数线性增长 */
const SEG_DEG = 3;
const MIN_SEGS = 8;
const MAX_SEGS = 90;

const props = defineProps({
  ...baseChartProps,
  /** 内半径 / 外半径，0~1；越大环越细 */
  innerRatio: { type: Number, default: 0.62 },
  /** 环的视觉高度（1K 基准 px 尺度下的场景单位） */
  ringHeight: { type: Number, default: 16 },
  /** 第一个扇区的起始角（度） */
  startAngle: { type: Number, default: 90 },
});

const emit = defineEmits(["validate"]);

function sumOf(values) {
  return values.reduce((acc, v) => acc + (v === null ? 0 : v), 0);
}

const { model, enabled, stateText } = useChartModel(props, emit, {
  // 占比没有负数：遇到负值直接判为错误，让调用方先核对口径
  allowNegative: false,
  refine: (m) => {
    if (!m.ok || m.empty) return m;
    if (m.series.length > 1) {
      m.warnings.push(
        `环形图只使用第一个系列「${m.series[0].name}」，其余 ${m.series.length - 1} 个已忽略`
      );
    }
    if (!(sumOf(m.series[0].data) > 0)) {
      m.empty = true;
      m.warnings.push("第一个系列的有效数值合计为 0，无法绘制环形图");
    }
    return m;
  },
});

/**
 * 截面轮廓：v∈[0,3] 沿「外壁 → 顶面 → 内壁」走一圈。
 * z 归一化到 0~1，实际高度由 grid3D.boxHeight 决定。
 */
function profile(v, inner, width) {
  if (v <= 1) return { r: OUTER, z: v };
  if (v <= 2) return { r: OUTER - (v - 1) * width, z: 1 };
  return { r: inner, z: 3 - v };
}

function tubeSeries(name, color, a0, span, segs, inner, width) {
  const angle = (u) => a0 + (u / segs) * span;
  return {
    name,
    type: "surface",
    coordinateSystem: "cartesian3D",
    parametric: true,
    shading: "lambert",
    wireframe: { show: false },
    dataShape: [4, segs + 1],
    itemStyle: { color, opacity: 1 },
    parametricEquation: {
      u: { min: 0, max: segs, step: 1 },
      v: { min: 0, max: 3, step: 1 },
      x: (u, v) => profile(v, inner, width).r * Math.cos(angle(u)),
      y: (u, v) => profile(v, inner, width).r * Math.sin(angle(u)),
      z: (u, v) => profile(v, inner, width).z,
    },
    animationDurationUpdate: MOTION.durationUpdate,
  };
}

function capSeries(name, color, angle, inner, width, flip) {
  // flip=true 时 u 从外往内走，让端盖法线朝向扇区外侧（lambert 光照才正确）
  const radius = (u) => (flip ? OUTER - u * width : inner + u * width);
  return {
    name,
    type: "surface",
    coordinateSystem: "cartesian3D",
    parametric: true,
    shading: "lambert",
    wireframe: { show: false },
    dataShape: [2, 2],
    itemStyle: { color, opacity: 1 },
    parametricEquation: {
      u: { min: 0, max: 1, step: 1 },
      v: { min: 0, max: 1, step: 1 },
      x: (u) => radius(u) * Math.cos(angle),
      y: (u) => radius(u) * Math.sin(angle),
      z: (u, v) => v,
    },
    animationDurationUpdate: MOTION.durationUpdate,
  };
}

const option = computed(() => {
  if (!model.value.ok || model.value.empty) return null;

  const { categories, series } = model.value;
  const values = series[0].data;
  const total = sumOf(values);
  const colors = toColorArray(props.color);

  const inner = OUTER * Math.min(0.95, Math.max(0.05, props.innerRatio));
  const width = OUTER - inner;
  const positive = values.filter((v) => v !== null && v > 0).length;

  // 扇区很多时留白不能把整圈吃掉
  const gap = Math.min((GAP_DEG * Math.PI) / 180, ((Math.PI * 2) / positive) * 0.4);
  const usable = Math.PI * 2 - positive * gap;

  const seriesOption = [];
  let angle = (props.startAngle * Math.PI) / 180;

  values.forEach((v, i) => {
    // 缺失 / 0 不画扇区，但类目名仍会出现在图例里，不吞数据
    if (v === null || v <= 0) return;

    const span = (v / total) * usable;
    const segs = Math.max(
      MIN_SEGS,
      Math.min(MAX_SEGS, Math.ceil(((span * 180) / Math.PI) / SEG_DEG))
    );
    const color = colors[i % colors.length];
    const name = categories[i];

    seriesOption.push(tubeSeries(name, color, angle, span, segs, inner, width));
    seriesOption.push(capSeries(name, color, angle, inner, width, false));
    seriesOption.push(capSeries(name, color, angle + span, inner, width, true));

    angle += span + gap;
  });

  const percent = (v) =>
    v !== null && total > 0 ? `${((v / total) * 100).toFixed(1)}%` : "—";

  return assembleOption(props, {
    grid3D: {
      // 环形图不需要坐标轴与盒子，只保留坐标系做数据映射
      show: false,
      axisPointer: { show: false },
      boxWidth: 100,
      boxDepth: 100,
      boxHeight: Math.max(1, props.ringHeight),
      // 右侧留给图例
      left: 0,
      width: "64%",
      viewControl: { alpha: 36, beta: 0, distance: 150, minDistance: 60, maxDistance: 320 },
    },
    xAxis3D: hiddenAxis3D("value", { min: -AXIS_HALF, max: AXIS_HALF }),
    yAxis3D: hiddenAxis3D("value", { min: -AXIS_HALF, max: AXIS_HALF }),
    zAxis3D: hiddenAxis3D("value", { min: 0, max: 1 }),
    series: seriesOption,
    legendData: categories,
    legend: {
      // 竖排靠右：面板普遍偏窄，横排放不下 5 个带占比的图例（会被截成滚动条）
      orient: "vertical",
      right: 4,
      top: "middle",
      left: "auto",
      bottom: "auto",
      itemGap: 8,
      type: "scroll",
      // 图例文字压到 10px：面板最窄 240px，环 + 图例要一起放得下
      textStyle: { color: TOKENS.sub, fontSize: FONT.axis, fontFamily: FONT.family },
      pageTextStyle: { color: TOKENS.sub, fontSize: FONT.axis },
      // 图例直接带占比：环形图没有数据标签，数值只能靠图例与提示框给出
      formatter: (name) => {
        const i = categories.indexOf(name);
        return i < 0 ? name : `${name} ${percent(values[i])}`;
      },
    },
    formatter: (params) => {
      const i = categories.indexOf(params?.seriesName);
      if (i < 0) return "";
      const v = values[i];
      return tooltipRow(
        categories[i],
        `${formatValue(v, props.digits)}（占 ${percent(v)}）`,
        props.unit,
        colors[i % colors.length]
      );
    },
  });
});
</script>

<template>
  <ChartCanvas
    :option="option"
    :enabled="enabled"
    :width="width"
    :height="height"
    :empty-text="stateText"
  />
</template>
