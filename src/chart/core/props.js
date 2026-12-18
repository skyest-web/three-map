/**
 * chart/core/props.js —— 三个图表组件共用的 props 定义
 *
 * 所有图表类型的数据入口与配置项保持一致，业务侧换图表类型时不用改数据形状：
 *
 *   data     统一数据契约 { categories, series }，见 core/validate.js
 *   width    数字 = 1K 基准 px；字符串原样交给 CSS。默认撑满父容器
 *   height   同上
 *   color    色板，数组或单色字符串；数组长度不足时按序循环
 *   title    图表内标题（默认空 —— 面板标题由 ChartPanel / PanelModule 负责）
 *   tooltip  是否显示提示框
 *   unit     数值单位，只出现在提示框里；没给就不显示，不猜
 *   digits   数值保留的小数位；null = 自动（整数原样，小数最多 2 位）
 *   legend   是否显示图例
 *   glow     是否打开后处理辉光（全屏多一遍渲染，4K 下有代价，默认关）
 *   autoRotate 是否缓慢自转
 *   emptyText 空数据时的占位文案
 *   option   深度合并到最终 ECharts option 的补丁，用于覆盖任何默认项
 *
 * 新增图表类型时：`defineProps({ ...baseChartProps, ...自己的 })`。
 */
import { DEFAULT_COLORS } from "./theme.js";

export const baseChartProps = {
  data: { type: Object, default: null },
  width: { type: [String, Number], default: "100%" },
  height: { type: [String, Number], default: "100%" },
  color: { type: [Array, String], default: () => DEFAULT_COLORS },
  title: { type: String, default: "" },
  tooltip: { type: Boolean, default: true },
  unit: { type: String, default: "" },
  digits: { type: Number, default: null },
  legend: { type: Boolean, default: true },
  glow: { type: Boolean, default: false },
  autoRotate: { type: Boolean, default: false },
  emptyText: { type: String, default: "暂无数据" },
  option: { type: Object, default: null },
};
