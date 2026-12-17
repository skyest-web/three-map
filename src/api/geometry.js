/**
 * geometry.js —— 地图几何的本地加载器
 *
 * 层级：api（唯一允许读 src/data 的地方）
 * 输入：地图 id
 * 输出：{ id, title, box, viewBox, districts:[{ id, name, fill, tintFill, rawFill, area, center, polygons }] }
 *
 * 独立工程说明：这是从原仓库 web/src/api/geometry.js 拆出来的，几何是打包进前端的文件，
 * 不走任何接口。将来若要改成 fetch，只改这个文件的实现，上层一行不动。
 */

import { loadMap as loadMapJson } from "@/data/maps/index.js";
import { CASE_MAP_ACCENT, CASE_TERRAIN_TINT, caseTintFor, districtThemeFill } from "@/engine/util.js";

/**
 * 展示层排除名单（按图给 district id）。
 *
 * 2026-11-22 起采油厂区总图的 4 块「非本油田」地块（塔东/塔姆察格/呼伦贝尔市/川渝地区）
 * 已在 maps/采油厂区.svg 里直接删除，数据里只剩 17 块，这里不再需要排除。
 * 机制保留：将来若某张图仍需「入库但不上屏」，往这里加一条即可。
 */
export const EXCLUDED_DISTRICTS = {};

/**
 * 展示层装饰：剔除区块 + 配色。
 *
 * ⚠ 配色为什么必须在这里做（而不是让 terrain 自己按 fill 算）：
 * 区块原始 fill 是很亮的粉/黄/紫，直接交给 terrain 顶面会变成高饱和粉紫，
 * 所以顶面一律走 muteHex 压暗或显式 tintFill。
 * 三个字段：
 *   rawFill  —— 原始色，图例/标签用
 *   tintFill —— 显式顶面色（置空则 terrain 回落 muteHex(fill)）
 *   fill     —— 选中/轮廓/小地图用色
 *
 * palette 默认 "clean"：两栏目统一保留 SVG 原始地块色（需求②；
 * 2026-11-28 验收反馈「两个地图配色不一致」后统一）。
 * 2026-11-29 用户要求顶面对齐 dqwj-command 参考页的统一单色：
 * tintFill 不再置空回落 muteHex(fill)（那会把粉/黄/紫色相带上顶面），
 * 改为全图统一的 CASE_TERRAIN_TINT（参考页正常态灰蓝）。
 * 若当前主题（src/themes.js）声明了 districtFills，clean 模式的地块 fill
 * 改用主题色板（默认蓝色主题 = null，观感不变）。
 * palette = "case" 可选回蓝灰案例色（CASE_PLANT_TINTS / caseTintFor，
 * 参考 dqwj-command/STYLE-MAP.md），fill 统一主青。
 */
export function decorateMap(map, { palette = "clean" } = {}) {
  if (!map) return null;
  const drop = EXCLUDED_DISTRICTS[map.id];
  const list = (map.districts || []).filter((d) => !(drop && drop.has(d.id)));
  if (palette === "clean") {
    return {
      ...map,
      districts: list.map((d, i) => ({
        ...d,
        rawFill: d.fill,
        tintFill: CASE_TERRAIN_TINT,
        fill: districtThemeFill(i) || d.fill,
      })),
    };
  }
  return {
    ...map,
    districts: list.map((d, i) => ({
      ...d,
      rawFill: d.fill,
      tintFill: caseTintFor(i),
      fill: CASE_MAP_ACCENT,
    })),
  };
}

/** 取一张图（已按展示规则过滤 + 配色）。未知 id 返回 null。 */
export async function fetchMapGeometry(mapId, opts = {}) {
  const raw = await loadMapJson(mapId);
  return decorateMap(raw, opts);
}

/** 地图清单（底栏用）。MAP_INDEX 是构建期生成的常量，不需要请求。 */
export { MAP_INDEX as mapIndex } from "@/data/maps/index.js";
