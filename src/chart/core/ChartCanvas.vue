<!--
  ChartCanvas.vue —— 图表渲染外壳（bar / line / ring 共用）

  目录：src/chart/core/
  约定见 src/components/layout/PanelModule.vue 顶部注释。

  职责只有三件：
    1. 给 ECharts 一个有尺寸的宿主节点，并按 width / height 撑开；
    2. 调 useChart() 管理实例生命周期（创建 / resize / 重建 / 销毁）；
    3. 把「空数据 / 渲染失败」渲染成占位，而不是让页面空一块或直接崩。

  不做：任何数据处理、任何 option 拼装 —— 那些在各图表类型组件里。
  新增图表类型时复用本组件即可，只写 option 计算。
-->
<script setup>
import { computed, ref } from "vue";

import { useChart } from "./useChart.js";

const props = defineProps({
  /** 完整的 ECharts option；为 null 时不创建实例 */
  option: { type: Object, default: null },
  /** false = 没有可画的数据，不创建实例（省一个 WebGL context） */
  enabled: { type: Boolean, default: true },
  /** 尺寸：数字按 1K 基准 px，字符串原样交给 CSS（默认撑满父容器） */
  width: { type: [String, Number], default: "100%" },
  height: { type: [String, Number], default: "100%" },
  emptyText: { type: String, default: "暂无数据" },
  errorText: { type: String, default: "图表渲染失败" },
});

const hostRef = ref(null);

const { status, message } = useChart(hostRef, {
  option: computed(() => props.option),
  enabled: computed(() => props.enabled),
});

const sizeStyle = computed(() => ({
  width: typeof props.width === "number" ? `${props.width}px` : props.width,
  height: typeof props.height === "number" ? `${props.height}px` : props.height,
}));

const stateText = computed(() => {
  if (status.value === "error") return message.value || props.errorText;
  return props.emptyText;
});
</script>

<template>
  <div class="nm-chart3d" :style="sizeStyle">
    <div
      ref="hostRef"
      class="nm-chart3d__host"
      :class="{ 'is-hidden': status === 'empty' || status === 'error' }"
    />
    <div
      v-if="status === 'empty' || status === 'error'"
      class="nm-chart3d__state"
      :class="{ 'is-error': status === 'error' }"
      role="status"
    >{{ stateText }}</div>
  </div>
</template>

<style scoped>
.nm-chart3d {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.nm-chart3d__host {
  width: 100%;
  height: 100%;
}

.nm-chart3d__host.is-hidden {
  visibility: hidden;
}

.nm-chart3d__state {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  box-sizing: border-box;
  font-size: 12px;
  color: var(--nm-sub, #7da6b5);
  text-align: center;
  user-select: none;
}

.nm-chart3d__state.is-error {
  color: var(--nm-warn, #fb7185);
}
</style>
