<!--
  Line3DChart.vue —— 三维折线图

  目录：src/chart/line/
  约定见 src/components/layout/PanelModule.vue 顶部注释。

  数据契约（与 Bar3DChart / Ring3DChart 完全一致）：
    data = {
      categories: string[],                              // X 维类目
      series: [{ name: string, data: (number|null)[] }],
    }

  坐标映射：
    X = 类目序号，Y = 系列序号（每个系列占一条「深度」），Z = 数值。

  关于缺失值：
    line3D 的底层几何是「一条折线」，中间插 NaN 会把整条线搞坏，
    所以这里把一个系列按缺失值切成若干段连续区间，每段一个 line3D series。
    同一系列的所有段共用同一个 name，图例按名切换时会一起开关。

  用法：
    <Line3DChart :data="data" unit="MW" @validate="onValidate" />
-->
<script setup>
import { computed } from "vue";

import {
  ChartCanvas,
  MOTION,
  assembleOption,
  axis3D,
  baseChartProps,
  formatValue,
  toColorArray,
  tooltipRow,
  useChartModel,
} from "../core/index.js";

const props = defineProps({ ...baseChartProps });
const emit = defineEmits(["validate"]);

/** 按缺失值切段：返回 [[ [类目序号, 数值], ... ], ...]，段内连续 */
function splitRuns(data) {
  const runs = [];
  let current = null;
  data.forEach((v, xi) => {
    if (v === null) {
      current = null;
      return;
    }
    if (!current) {
      current = [];
      runs.push(current);
    }
    current.push([xi, v]);
  });
  return runs;
}

const { model, enabled: dataEnabled, stateText: dataStateText } = useChartModel(props, emit, {
  refine: (m) => {
    if (!m.ok || m.empty) return m;
    let isolated = 0;
    for (const s of m.series) {
      for (const run of splitRuns(s.data)) {
        if (run.length < 2) isolated++;
      }
    }
    if (isolated) {
      m.warnings.push(`有 ${isolated} 个数据点前后都是缺失值，单独一个点画不出线段，已跳过`);
    }
    return m;
  },
});

const option = computed(() => {
  if (!model.value.ok || model.value.empty) return null;

  const { categories, series } = model.value;
  const colors = toColorArray(props.color);
  const names = series.map((s) => s.name);

  const seriesOption = [];
  series.forEach((s, si) => {
    const color = colors[si % colors.length];
    for (const run of splitRuns(s.data)) {
      // 长度 1 的段画不出线段（已在 refine 里给出 warning）
      if (run.length < 2) continue;
      seriesOption.push({
        name: s.name,
        type: "line3D",
        coordinateSystem: "cartesian3D",
        lineStyle: { width: 2.5, color, opacity: 0.95 },
        data: run.map(([xi, v]) => [xi, si, v]),
        animationDurationUpdate: MOTION.durationUpdate,
      });
    }
  });

  // 一条线都拼不出来（所有有效点都被缺失值隔开）时不画空坐标系，直接给占位
  if (seriesOption.length === 0) return null;

  return assembleOption(props, {
    grid3D: { viewControl: { distance: 182 } },
    xAxis3D: axis3D("category", { data: categories }),
    yAxis3D: axis3D("category", { data: names }),
    // 单位只挂在 Z 轴上（没给 unit 就不显示，不猜）
    zAxis3D: axis3D("value", { splitNumber: 3, name: props.unit, nameGap: 24 }),
    series: seriesOption,
    legendData: names,
    formatter: (params) => {
      const v = Array.isArray(params?.value) ? params.value : null;
      const si = series.findIndex((s) => s.name === params?.seriesName);
      const cat = v ? categories[v[0]] : "";
      const name = si >= 0 ? series[si].name : (params?.seriesName ?? "");
      const color = colors[si >= 0 ? si % colors.length : 0];
      return tooltipRow(
        cat ? `${cat} · ${name}` : name,
        formatValue(v ? v[2] : null, props.digits),
        props.unit,
        color
      );
    },
  });
});

/** 数据没问题但一条线都拼不出来时，也不创建实例（省一个 WebGL context） */
const enabled = computed(() => dataEnabled.value && option.value !== null);

const stateText = computed(() =>
  dataEnabled.value && option.value === null
    ? "有效数据点不足以连成线段"
    : dataStateText.value
);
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
