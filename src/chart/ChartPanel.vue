<!--
  ChartPanel.vue —— 图表面板外壳

  目录：src/chart/（独立图表模块，唯一入口 src/chart/index.js）
  约定见 src/components/layout/PanelModule.vue 顶部注释。

  定位：只做「图表的容器与状态」，不内置任何图表引擎。
    - 外壳复用 layout/PanelModule（标题栏 + 内容区 + 入场动画），不重复写一遍；
    - 标题栏右侧放单位与图例插槽；
    - 内容区自带 loading / empty 两种占位，图表本体通过默认插槽注入。

  用法：
    <ChartPanel title="全油田实时功率曲线" unit="MW" :loading="loading">
      <template #legend>…</template>
      <MyLineChart :data="data" />
    </ChartPanel>
-->
<script setup>
import { PanelModule } from "@/components/layout";

defineProps({
  title: { type: String, default: "" },
  /** 标题栏右侧的单位文本，如 MW / 万吨 */
  unit: { type: String, default: "" },
  /** 在所属区域内的序号：入场动画错峰 */
  index: { type: Number, default: 0 },
  loading: { type: Boolean, default: false },
  empty: { type: Boolean, default: false },
  emptyText: { type: String, default: "暂无数据" },
});
</script>

<template>
  <PanelModule :title="title" :index="index">
    <template #extra>
      <span v-if="unit" class="nm-chart__unit">{{ unit }}</span>
      <slot name="legend" />
    </template>

    <div class="nm-chart">
      <div v-if="loading" class="nm-chart__state">
        <i class="nm-chart__spinner" />
        <span>加载中</span>
      </div>
      <div v-else-if="empty" class="nm-chart__state">{{ emptyText }}</div>
      <slot v-else />
    </div>
  </PanelModule>
</template>

<style scoped>
.nm-chart {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
}

.nm-chart__unit {
  font-size: 11px;
  letter-spacing: 0.04em;
  color: var(--nm-sub, #7da6b5);
}

.nm-chart__state {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 12px;
  color: var(--nm-sub, #7da6b5);
  user-select: none;
}

.nm-chart__spinner {
  width: 12px;
  height: 12px;
  border: 2px solid var(--nm-line, rgba(88, 232, 255, 0.16));
  border-top-color: var(--nm-cyan, #58e8ff);
  border-radius: 50%;
  animation: nm-chart-spin 900ms linear infinite;
}

@keyframes nm-chart-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .nm-chart__spinner {
    animation-duration: 2400ms;
  }
}
</style>
