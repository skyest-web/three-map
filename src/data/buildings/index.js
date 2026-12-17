/**
 * data/buildings/index.js —— 建筑清单与按需加载映射
 *
 * 数据来源：原工程 web/public/mock/maps/<id>/buildings.json（x / y 是 SVG 用户单位，
 * 与 src/data/maps/<id>.json 同一套坐标系；meta.districtId 指向它所在的区块）。
 *
 * 用动态 import 的原因：与 data/maps 同一套做法 —— 进哪张图加载哪张，
 * 将来把 loader 换成接口时上层不用改。
 */

export const BUILDING_INDEX = [
  {
    "id": "bachang",
    "count": 0,
    "links": 0
  },
  {
    "id": "caiyouchangqu",
    "count": 1,
    "links": 1
  },
  {
    "id": "erchang",
    "count": 0,
    "links": 0
  },
  {
    "id": "hailaer",
    "count": 0,
    "links": 0
  },
  {
    "id": "jiuchang",
    "count": 0,
    "links": 0
  },
  {
    "id": "liuchang",
    "count": 27,
    "links": 19
  },
  {
    "id": "qichang",
    "count": 0,
    "links": 0
  },
  {
    "id": "sanchang",
    "count": 0,
    "links": 0
  },
  {
    "id": "shichang",
    "count": 0,
    "links": 0
  },
  {
    "id": "sichang",
    "count": 0,
    "links": 0
  },
  {
    "id": "wuchang",
    "count": 0,
    "links": 0
  },
  {
    "id": "yichang",
    "count": 0,
    "links": 0
  }
];

const LOADERS = {
  bachang: () => import("./bachang.json"),
  caiyouchangqu: () => import("./caiyouchangqu.json"),
  erchang: () => import("./erchang.json"),
  hailaer: () => import("./hailaer.json"),
  jiuchang: () => import("./jiuchang.json"),
  liuchang: () => import("./liuchang.json"),
  qichang: () => import("./qichang.json"),
  sanchang: () => import("./sanchang.json"),
  shichang: () => import("./shichang.json"),
  sichang: () => import("./sichang.json"),
  wuchang: () => import("./wuchang.json"),
  yichang: () => import("./yichang.json"),
};

/** 取一张图的建筑数据；未知 id 或该图没有建筑时返回空壳（调用方不需要判空） */
export function loadBuildings(id) {
  const fn = LOADERS[id];
  if (!fn) return Promise.resolve({ mapId: id, buildings: [], links: [] });
  return fn().then((m) => {
    const data = m.default ?? m;
    return {
      mapId: data.mapId || id,
      buildings: Array.isArray(data.buildings) ? data.buildings : [],
      links: Array.isArray(data.links) ? data.links : [],
    };
  });
}

/** 该图是否「有真实建筑数据」（没有的图由 world/buildings.js 按区块自动布点） */
export function hasBuildingData(id) {
  const row = BUILDING_INDEX.find((r) => r.id === id);
  return !!row && row.count > 0;
}
