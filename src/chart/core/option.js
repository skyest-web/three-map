/**
 * chart/core/option.js —— 从 props 到最终 ECharts option 的公共环节
 *
 * 三个图表组件只负责「自己的 series / 坐标轴怎么拼」，其余全部走这里：
 *
 *   useChartModel()  数据校验 + 空态 / 错误态判定，并把校验结果通过 validate 事件透出
 *   assembleOption() 套上公共的标题 / 提示框 / 图例 / 3D 场景 / 动画，最后合并用户 option
 *
 * 这样做的好处：新增图表类型时不会漏掉「空数据不建实例」「缩放档位重建」「减少动态效果」
 * 这些每个组件都得处理一遍的事。
 */
import { computed, watch } from "vue";

import {
  MOTION,
  baseGrid3D,
  baseLegend,
  baseTitle,
  baseTooltip,
  deepMerge,
  glowPostEffect,
  prefersReducedMotion,
} from "./theme.js";
import { normalizeChartData } from "./validate.js";

/**
 * 数据校验 + 状态派生。
 *
 * @param {object} props 组件 props（需要 data / emptyText）
 * @param {(payload: object) => void} emit 组件的 emit，用于派发 validate 事件
 * @param {{ allowNegative?: boolean, refine?: (m: object) => object }} [opts]
 *        allowNegative=false 时遇到负值直接报错（占比图用）；
 *        refine 可以在校验结果上追加本图表类型特有的规则（返回同一个对象即可）。
 * @returns {{ model: import("vue").ComputedRef<object>, enabled: import("vue").ComputedRef<boolean>, stateText: import("vue").ComputedRef<string> }}
 */
export function useChartModel(props, emit, opts = {}) {
  const { allowNegative = true, refine = null } = opts;

  const model = computed(() => {
    const m = normalizeChartData(props.data, { allowNegative });
    return typeof refine === "function" ? refine(m) : m;
  });

  // 校验结果原样透出：调用方可以据此提示「数据长度不一致」这类问题，组件不自己吞掉
  watch(
    model,
    (m) => {
      emit("validate", { ok: m.ok, empty: m.empty, errors: [...m.errors], warnings: [...m.warnings] });
    },
    { immediate: true }
  );

  /** false = 没有可画的数据，不创建 ECharts 实例（省一个 WebGL context） */
  const enabled = computed(() => model.value.ok && !model.value.empty);

  /** 占位文案：数据本身有问题时显示原因，而不是笼统的「暂无数据」 */
  const stateText = computed(() =>
    model.value.ok ? props.emptyText : model.value.errors[0] || "数据格式不正确"
  );

  return { model, enabled, stateText };
}

/**
 * 把各图表类型拼好的零件组装成完整 option。
 *
 * @param {object} props 组件 props
 * @param {object} parts
 * @param {object} [parts.grid3D]     grid3D 补丁（盒子尺寸、视角等）
 * @param {object} parts.xAxis3D
 * @param {object} parts.yAxis3D
 * @param {object} parts.zAxis3D
 * @param {object[]} parts.series
 * @param {string[]} [parts.legendData]
 * @param {object} [parts.legend]    图例补丁（位置、formatter 等）
 * @param {(params: object) => string} [parts.formatter] 提示框 formatter
 */
export function assembleOption(props, parts) {
  const grid3D = deepMerge(baseGrid3D(), parts.grid3D || {});

  if (props.glow) {
    grid3D.postEffect = glowPostEffect();
  }
  if (props.autoRotate) {
    grid3D.viewControl = { ...grid3D.viewControl, autoRotate: true, autoRotateSpeed: 8 };
  }

  const tooltip = baseTooltip(props.tooltip);
  if (props.tooltip && typeof parts.formatter === "function") {
    tooltip.formatter = parts.formatter;
  }

  const legend = deepMerge(baseLegend(props.legend, parts.legendData || []), parts.legend || {});

  const option = {
    backgroundColor: "transparent",
    // 动画是 ECharts 自己的，不受 CSS 的 prefers-reduced-motion 管，这里手动遵守
    animation: !prefersReducedMotion(),
    animationDuration: MOTION.duration,
    animationDurationUpdate: MOTION.durationUpdate,
    animationEasing: MOTION.easing,
    animationEasingUpdate: MOTION.easingUpdate,
    title: baseTitle(props.title),
    tooltip,
    legend,
    grid3D,
    xAxis3D: parts.xAxis3D,
    yAxis3D: parts.yAxis3D,
    zAxis3D: parts.zAxis3D,
    series: parts.series,
  };

  // 用户的 option 补丁最后合并：数组整体替换、对象逐键递归，函数原样覆盖
  return props.option ? deepMerge(option, props.option) : option;
}
