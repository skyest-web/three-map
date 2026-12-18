<!--
  PanelRegion.vue —— 模块区容器（左右侧一列，模块上下堆叠）

  目录：src/components/layout/
  约定见 PanelModule.vue 顶部注释。

  只负责「把若干 PanelModule 排成一列，并避开舞台上的 HUD」：
    - flex-direction: column + gap，模块等宽、平分区域高度；
    - pointer-events: none：模块之间的空隙不拦地图拖拽，只有模块本体接收事件；
    - 上下留白（top / bottom）按 side 区分，避开标题 / 切换条 / 提示 / 图层条 / 指南针。
-->
<script setup>
defineProps({
  /** 靠哪一侧：决定左右定位与底部避让高度 */
  side: {
    type: String,
    default: "left",
    validator: (v) => v === "left" || v === "right",
  },
});
</script>

<template>
  <aside class="nm-region" :class="`nm-region--${side}`">
    <slot />
  </aside>
</template>

<style scoped>
.nm-region {
  --nm-region-gap: 12px;

  position: absolute;
  top: 100px;
  z-index: 4;
  display: flex;
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: stretch;
  justify-content: flex-start;
  gap: var(--nm-region-gap);
  width: clamp(320px, 32%, 900px);
  /* 模块之间的空隙不拦地图拖拽，只有模块本体接收事件 */
  pointer-events: none;
}

/* 左侧：避让左上标题 / FPS 与左下图层条 */
.nm-region--left {
  left: 20px;
  bottom: 76px;
}

/* 右侧：避让右上提示与右下指南针 / 缩放条 */
.nm-region--right {
  right: 20px;
  bottom: 160px;
}

/* 窄屏：模块区收窄并下移（顶部切换条在窄屏会换到第二行），给中间地图留出空间；
   同时左侧底部要多让一截 —— 窄屏下图层条会抬到 bottom:70px，比宽屏高一档 */
@media (max-width: 1180px) {
  .nm-region {
    top: 150px;
    width: clamp(220px, 30%, 340px);
  }

  .nm-region--left {
    bottom: 112px;
  }
}
</style>
