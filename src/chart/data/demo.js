/**
 * chart/data/demo.js —— 示例数据
 *
 * ⚠️ 全部是**演示数据**：数值随手编的，不来自任何真实业务系统，也没有单位口径。
 *    只用来在开发时看组件效果；接真实数据前请勿引用这里的内容出图。
 *
 * 数据契约与 core/validate.js 一致：
 *   { categories: string[], series: [{ name, data: (number|null)[] }] }
 *
 *   - 缺失值写 null（不要写 0，0 是有效值）；
 *   - 每个 series.data 的长度应等于 categories.length，长度不一致会被截断并给出 warning；
 *   - ring 只使用第一个系列，其余系列会被忽略并给出 warning。
 */

/** 柱状图演示数据：2 个系列 × 6 个类目 */
export const DEMO_BAR_DATA = {
  categories: ["一月", "二月", "三月", "四月", "五月", "六月"],
  series: [
    { name: "甲组", data: [32, 48, 41, 63, 55, 72] },
    { name: "乙组", data: [21, 30, 38, 27, 44, 36] },
  ],
};

/** 折线图演示数据：3 个系列 × 8 个类目 */
export const DEMO_LINE_DATA = {
  categories: ["01", "02", "03", "04", "05", "06", "07", "08"],
  series: [
    { name: "甲组", data: [18, 26, 24, 35, 31, 46, 42, 55] },
    { name: "乙组", data: [12, 15, 22, 19, 28, 26, 33, 30] },
    { name: "丙组", data: [6, 9, 8, 14, 12, 17, 21, 19] },
  ],
};

/** 环形图演示数据：1 个系列 × 5 个扇区 */
export const DEMO_RING_DATA = {
  categories: ["甲类", "乙类", "丙类", "丁类", "戊类"],
  series: [{ name: "占比", data: [38, 24, 17, 13, 8] }],
};

/** 空数据：全部缺失 → 组件显示空态，不创建 WebGL 实例 */
export const DEMO_EMPTY_DATA = {
  categories: ["一月", "二月", "三月"],
  series: [{ name: "甲组", data: [null, null, null] }],
};

/**
 * 异常数据（故意写错，用来验证校验与容错）：
 *   - series[0] 比 categories 短 → 超出部分截断 + warning
 *   - 含非数字字符串 → 按缺失处理，不填 0
 *   - series[1] 整个缺 data → 按全缺失处理 + warning
 */
export const DEMO_BROKEN_DATA = {
  categories: ["一月", "二月", "三月", "四月"],
  series: [
    { name: "甲组", data: [12, "abc", 30] },
    { name: "乙组" },
  ],
};
