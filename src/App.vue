<!--
  App.vue —— 独立工程的根组件

  独立之后不再需要 `?newmap=1` 开关：整个工程就是新地图，
  直接挂 NewMapStage（内部自带全屏舞台、HUD 与 dispose）。
-->
<script setup>
import NewMapStage from "@/newmap/components/NewMapStage.vue";
</script>

<template>
  <NewMapStage />
</template>
