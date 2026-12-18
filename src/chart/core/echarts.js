/**
 * chart/core/echarts.js —— ECharts + echarts-gl 的按需注册（全局只注册一次）
 *
 * 为什么单独一个文件：
 *   - echarts-gl 的安装器都是「副作用型」的（每个 install.js 都会 `import '../../echarts-gl'`），
 *     集中在一处注册最好排查，将来加新的 GL 图表类型也只改这里；
 *   - 组件里只 import 这一个模块，不直接碰 echarts / echarts-gl。
 *
 * 关于打包体积：
 *   echarts-gl 内部硬依赖 `echarts/lib/echarts`（core + canvas 渲染器 + dataset），
 *   所以 2D 图表的**具体类型**不会被 tree-shake 掉，但也不会把 line/bar/pie 等 2D 图表打进来。
 *   这里刻意深引 `echarts-gl/lib/chart/<type>/install` 而不是 `echarts-gl/charts`：
 *   后者会把 map3D / globe / flowGL / graphGL 等全部带上，对本项目完全无用。
 *
 * 注意：`echarts/core` 与 echarts-gl 内部的 `echarts/lib/echarts` 最终都指向同一个
 * `lib/core/echarts.js` 单例，注册表是共享的，不会出现「两套 ECharts」。
 */
import * as echarts from "echarts/core";
import { LegendComponent, TitleComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { install as Bar3DChart } from "echarts-gl/lib/chart/bar3D/install";
import { install as Line3DChart } from "echarts-gl/lib/chart/line3D/install";
import { install as SurfaceChart } from "echarts-gl/lib/chart/surface/install";
import { install as Grid3DComponent } from "echarts-gl/lib/component/grid3D/install";

echarts.use([
  CanvasRenderer,
  TitleComponent,
  TooltipComponent,
  LegendComponent,
  Grid3DComponent,
  Bar3DChart,
  Line3DChart,
  SurfaceChart,
]);

export default echarts;
