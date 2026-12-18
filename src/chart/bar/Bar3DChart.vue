<!--
  Bar3DChart.vue —— 三维柱状图

  目录：src/chart/bar/
  约定见 src/components/layout/PanelModule.vue 顶部注释。

  数据契约（与 Line3DChart / Ring3DChart 完全一致）：
    data = {
      categories: string[],                              // X 维类目
      series: [{ name: string, data: (number|null)[] }],  // 每个系列一条「深度」上的柱列
    }

  坐标映射：
    X = 类目序号，Y = 系列序号，Z = 数值。
    缺失值（null）直接跳过，不画柱，也**不填 0**；负值原样保留（柱朝下）。

  用法：
    <Bar3DChart :data="data" unit="MW" @validate="onValidate" />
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

const { model, enabled, stateText } = useChartModel(props, emit);

const option = computed(() => {
  if (!model.value.ok || model.value.empty) return null;

  const { categories, series } = model.value;
  const colors = toColorArray(props.color);
  const names = series.map((s) => s.name);

  const seriesOption = series.map((s, si) => {
    const data = [];
    s.data.forEach((v, xi) => {
      // null = 缺失，跳过；0 是有效值，照画（高度为 0 的柱）
      if (v !== null) data.push([xi, si, v]);
    });

    return {
      name: s.name,
      type: "bar3D",
      coordinateSystem: "cartesian3D",
      shading: "lambert",
      bevelSize: 0.6,
      bevelSmoothness: 2,
      itemStyle: { color: colors[si % colors.length], opacity: 0.9 },
      // bar3D 默认 emphasis.label.show = true，字号 14px 会超过模块标题（13px），这里关掉
      label: { show: false },
      emphasis: { label: { show: false }, itemStyle: { opacity: 1 } },
      data,
      animationDurationUpdate: MOTION.durationUpdate,
    };
  });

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
