/**
 * chart/core/validate.js —— 图表数据入口的统一校验与归一化
 *
 * 约定（三个图表组件共用同一套数据契约）：
 *
 *   data = {
 *     categories: string[],                       // X 维类目（bar / line）；ring 时作为扇区名
 *     series: [{ name: string, data: (number|null)[] }],  // 每个系列长度 = categories.length
 *   }
 *
 * 校验规则（缺失与 0 严格区分，不做任何填补）：
 *   - 缺失值（null / undefined / NaN / 非数字）保持为 null，**不填 0**，渲染时跳过该点；
 *   - 负值原样保留（3D 柱 / 线可以画负值），只有 ring 这种占比图会拒绝负值；
 *   - 重复类目、重复系列名**保留原行**，不合并、不求平均、不择一；
 *   - 全部缺失 / 没有任何有效数值 → 视为空数据，组件显示空态而不是画一个空坐标系。
 *
 * 返回值统一为 { ok, empty, errors, warnings, categories, series, stats }，
 * 组件只根据 ok / empty 决定渲染，errors 与 warnings 原样透出给调用方。
 */

/** 有限数字才算有效值；其余一律当缺失 */
function toValue(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function toLabel(v, fallback) {
  if (v === null || v === undefined) return fallback;
  const s = String(v);
  return s === "" ? fallback : s;
}

/**
 * @param {unknown} raw 组件收到的 data prop
 * @param {{ allowNegative?: boolean }} [opts] allowNegative=false 时（含负值即报错，用于占比图）
 */
export function normalizeChartData(raw, opts = {}) {
  const allowNegative = opts.allowNegative !== false;
  const errors = [];
  const warnings = [];

  const out = {
    ok: false,
    empty: true,
    errors,
    warnings,
    categories: [],
    series: [],
    stats: { points: 0, valid: 0, missing: 0, negative: 0, min: null, max: null },
  };

  if (raw === null || raw === undefined) {
    errors.push("data 为空");
    return out;
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    errors.push("data 必须是 { categories, series } 对象");
    return out;
  }

  // ── categories ────────────────────────────────────────
  const rawCats = raw.categories;
  if (!Array.isArray(rawCats)) {
    errors.push("data.categories 必须是数组");
    return out;
  }
  if (rawCats.length === 0) {
    errors.push("data.categories 为空数组");
    return out;
  }
  // 重复类目保留原行，不去重（去重会改变数据行数与口径）
  out.categories = rawCats.map((c, i) => toLabel(c, `#${i + 1}`));
  if (new Set(out.categories).size !== out.categories.length) {
    warnings.push("data.categories 存在重复类目，已按原顺序保留，未合并");
  }

  // ── series ────────────────────────────────────────────
  const rawSeries = raw.series;
  if (!Array.isArray(rawSeries)) {
    errors.push("data.series 必须是数组");
    return out;
  }
  if (rawSeries.length === 0) {
    errors.push("data.series 为空数组");
    return out;
  }

  const n = out.categories.length;
  let valid = 0;
  let missing = 0;
  let negative = 0;
  let min = null;
  let max = null;

  out.series = rawSeries.map((s, si) => {
    const name = toLabel(s && s.name, `系列${si + 1}`);
    const src = s && Array.isArray(s.data) ? s.data : [];
    if (!s || !Array.isArray(s.data)) {
      warnings.push(`series[${si}]（${name}）缺少 data 数组，已按全缺失处理`);
    }
    if (src.length !== n) {
      warnings.push(`series[${si}]（${name}）长度为 ${src.length}，与 categories 的 ${n} 不一致，超出部分已截断`);
    }
    const data = new Array(n);
    for (let i = 0; i < n; i++) {
      const v = toValue(src[i]);
      data[i] = v;
      if (v === null) {
        missing++;
      } else {
        valid++;
        if (v < 0) negative++;
        if (min === null || v < min) min = v;
        if (max === null || v > max) max = v;
      }
    }
    return { name, data };
  });

  const names = out.series.map((s) => s.name);
  if (new Set(names).size !== names.length) {
    warnings.push("data.series 存在重复系列名，已按原顺序保留，未合并");
  }

  out.stats = { points: n * out.series.length, valid, missing, negative, min, max };

  if (!allowNegative && negative > 0) {
    errors.push(`占比图不接受负值（发现 ${negative} 个），请先核对口径`);
    return out;
  }
  if (valid === 0) {
    // 全缺失：不是错误，但没法画，交给组件显示空态
    out.empty = true;
    out.ok = true;
    warnings.push("所有数值均为缺失，无法绘制");
    return out;
  }

  out.empty = false;
  out.ok = true;
  return out;
}
