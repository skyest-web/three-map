/**
 * buildings.js —— 建筑数据的本地加载器
 *
 * 层级：api（唯一允许读 src/data 的地方），与 geometry.js 同一套约定。
 * 输入：地图 id
 * 输出：{ mapId, buildings: [...], links: [...] }（没有数据的图返回空数组，不返回 null）
 *
 * 数据的 x / y 是 SVG 用户单位，与 src/data/maps/<id>.json 同一坐标系，
 * 换算成世界坐标由 world/buildings.js 用 terrain 的 frame 完成（和板块同一套换算）。
 */

import { BUILDING_INDEX, hasBuildingData, loadBuildings } from "@/data/buildings/index.js";

export { BUILDING_INDEX };

/** 取一张图的建筑数据（永远 resolve，没有就返回空壳） */
export async function fetchBuildings(mapId) {
  return loadBuildings(mapId);
}

/** 该图是否有真实建筑数据（没有的图由 world/buildings.js 按区块自动布点） */
export function mapHasBuildings(mapId) {
  return hasBuildingData(mapId);
}
