<!--
  PanelModule.vue —— 模块外壳（标题栏 + 内容区）

  目录：src/components/layout/
  约定（统一组件规范）：
    1. 文件名 = 组件名 = PascalCase；一个文件只放一个组件；
    2. 样式全部写在 <style scoped>，不新增全局样式；
    3. 颜色 / 圆角 / 时长一律走 --nm-* 令牌（由宿主 .nm-stage 提供，带同值兜底，
       脱离舞台单独使用时也不至于没颜色）；
    4. 尺寸写 1K 基准 px，随 body 的 zoom(--app-scale) 一起缩放，组件内不写 vh / vw；
    5. 动效统一用 --nm-dur / --nm-ease，并遵守 prefers-reduced-motion。

  插槽：
    - default：内容区（业务自己填）
    - extra：标题栏右侧（单位、图例、操作按钮等）
-->
<script setup>
import { computed } from "vue";

const props = defineProps({
  title: { type: String, default: "" },
  /** 在所属区域内的序号：用于入场动画错峰 */
  index: { type: Number, default: 0 },
  /** 关掉入场动画（内容已在视口内、不希望再动时用） */
  animate: { type: Boolean, default: true },
});

const styleVars = computed(() => ({
  "--nm-panel-delay": props.animate ? `${props.index * 90}ms` : "0ms",
}));
</script>

<template>
  <section class="nm-module" :style="styleVars">
    <i class="nm-module__corner nm-module__corner--tl" />
    <i class="nm-module__corner nm-module__corner--tr" />
    <i class="nm-module__corner nm-module__corner--bl" />
    <i class="nm-module__corner nm-module__corner--br" />

    <header class="nm-module__head">
      <i class="nm-module__mark" />
      <h3 class="nm-module__title">{{ title }}</h3>
      <div class="nm-module__extra"><slot name="extra" /></div>
    </header>

    <div class="nm-module__body"><slot /></div>
  </section>
</template>

<style scoped>
.nm-module {
  position: relative;
  /* 上下堆叠：等宽占满区域，平分区域高度 */
  flex: 1 1 0;
  min-width: 0;
  min-height: 168px;

  display: flex;
  flex-direction: column;
  pointer-events: auto;

  background: var(--nm-panel, rgba(4, 19, 29, 0.62));
  border: 1px solid var(--nm-line, rgba(88, 232, 255, 0.16));
  border-radius: 4px;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.38);

  transition:
    border-color var(--nm-dur, 180ms) var(--nm-ease, cubic-bezier(0.22, 0.61, 0.36, 1)),
    background-color var(--nm-dur, 180ms) var(--nm-ease, cubic-bezier(0.22, 0.61, 0.36, 1));

  animation: nm-module-in 520ms var(--nm-ease, cubic-bezier(0.22, 0.61, 0.36, 1)) both;
  animation-delay: var(--nm-panel-delay, 0ms);
}

.nm-module:hover {
  border-color: var(--nm-line-hi, rgba(88, 232, 255, 0.42));
  background: var(--nm-panel-hi, rgba(6, 26, 38, 0.72));
}

/* 顶边高光线：让面板在暗背景上有一道「亮边」 */
.nm-module::before {
  content: "";
  position: absolute;
  top: -1px;
  left: 12px;
  right: 12px;
  height: 1px;
  background: linear-gradient(90deg, transparent, var(--nm-cyan, #58e8ff), transparent);
  opacity: 0.55;
  pointer-events: none;
}

/* 四角角标 */
.nm-module__corner {
  position: absolute;
  width: 8px;
  height: 8px;
  border: 1px solid var(--nm-line-hi, rgba(88, 232, 255, 0.42));
  opacity: 0.5;
  pointer-events: none;
  transition: opacity var(--nm-dur, 180ms) var(--nm-ease, cubic-bezier(0.22, 0.61, 0.36, 1));
}

.nm-module__corner--tl {
  top: -1px;
  left: -1px;
  border-right: 0;
  border-bottom: 0;
  border-top-left-radius: 4px;
}

.nm-module__corner--tr {
  top: -1px;
  right: -1px;
  border-left: 0;
  border-bottom: 0;
  border-top-right-radius: 4px;
}

.nm-module__corner--bl {
  bottom: -1px;
  left: -1px;
  border-right: 0;
  border-top: 0;
  border-bottom-left-radius: 4px;
}

.nm-module__corner--br {
  bottom: -1px;
  right: -1px;
  border-left: 0;
  border-top: 0;
  border-bottom-right-radius: 4px;
}

.nm-module:hover .nm-module__corner {
  opacity: 1;
}

/* 标题栏 */
.nm-module__head {
  position: relative;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--nm-line, rgba(88, 232, 255, 0.16));
}

/* 标题栏底边扫光：入场时从左往右扫一次 */
.nm-module__head::after {
  content: "";
  position: absolute;
  left: 0;
  bottom: -1px;
  width: 100%;
  height: 1px;
  background: linear-gradient(90deg, transparent, var(--nm-cyan, #58e8ff), transparent);
  transform: scaleX(0);
  transform-origin: left center;
  pointer-events: none;
  animation: nm-module-sweep 900ms var(--nm-ease, cubic-bezier(0.22, 0.61, 0.36, 1)) both;
  animation-delay: calc(var(--nm-panel-delay, 0ms) + 220ms);
}

.nm-module__mark {
  flex: none;
  width: 3px;
  height: 14px;
  background: var(--nm-cyan, #58e8ff);
  box-shadow: 0 0 10px var(--nm-cyan, #58e8ff);
  border-radius: 2px;
}

.nm-module__title {
  flex: 1;
  margin: 0;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--nm-text, #e9fbff);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nm-module__extra {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--nm-sub, #7da6b5);
}

.nm-module__extra:empty {
  display: none;
}

/* 内容区：留空，等业务填充 */
.nm-module__body {
  position: relative;
  flex: 1;
  min-height: 0;
}

@keyframes nm-module-in {
  from {
    opacity: 0;
    transform: translateY(14px) scale(0.985);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes nm-module-sweep {
  from {
    transform: scaleX(0);
    opacity: 0;
  }
  to {
    transform: scaleX(1);
    opacity: 0.9;
  }
}

@media (prefers-reduced-motion: reduce) {
  .nm-module,
  .nm-module__head::after {
    animation: none;
  }
}
</style>
