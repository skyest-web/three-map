/**
 * src/components —— 通用组件目录
 *
 *   layout/  布局类（模块外壳、模块区容器……）
 *
 * 图表组件不在这里：它们集中在独立模块 src/chart/（唯一入口 src/chart/index.js）。
 *
 * 约定：
 *   1. 文件名 = 组件名 = PascalCase；一个文件只放一个组件；
 *   2. 样式写在组件自己的 <style scoped>，不新增全局样式；
 *   3. 颜色 / 圆角 / 时长走 --nm-* 令牌（宿主 .nm-stage 提供，组件内带同值兜底）；
 *   4. 尺寸写 1K 基准 px，随 body 的 zoom(--app-scale) 缩放，组件内不写 vh / vw；
 *   5. 动效遵守 prefers-reduced-motion。
 *
 * 用法：import { PanelModule, PanelRegion } from "@/components";
 */
export * from "./layout/index.js";
