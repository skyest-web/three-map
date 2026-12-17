/**
 * data/maps/index.js —— 地图清单与按需加载映射
 *
 * 从原仓库 web/src/data/maps/ 拆出来的（数据与生成方式不变）。
 * 地图源文件（SVG）与生成脚本（tools/build-maps.mjs、tools/split-maps-web.mjs）
 * 仍留在原仓库；这里只保留拆分后的 JSON 与按需加载映射。
 *
 * 用动态 import 的原因：12 张图 110KB，进哪张加载哪张；这也与接口化后的
 * /maps/<id>/geometry 一一对应，将来把 loader 换成 fetch 时上层不用改。
 */

export const MAP_INDEX = [
  {
    "id": "yichang",
    "title": "第一采油厂",
    "districts": 10
  },
  {
    "id": "erchang",
    "title": "第二采油厂",
    "districts": 9
  },
  {
    "id": "sanchang",
    "title": "第三采油厂",
    "districts": 8
  },
  {
    "id": "sichang",
    "title": "第四采油厂",
    "districts": 9
  },
  {
    "id": "wuchang",
    "title": "第五采油厂",
    "districts": 6
  },
  {
    "id": "liuchang",
    "title": "第六采油厂",
    "districts": 6
  },
  {
    "id": "qichang",
    "title": "第七采油厂",
    "districts": 7
  },
  {
    "id": "bachang",
    "title": "第八采油厂",
    "districts": 7
  },
  {
    "id": "jiuchang",
    "title": "第九采油厂",
    "districts": 8
  },
  {
    "id": "shichang",
    "title": "第十采油厂",
    "districts": 17
  },
  {
    "id": "hailaer",
    "title": "海拉尔油田",
    "districts": 6
  },
  {
    "id": "caiyouchangqu",
    "title": "采油厂区",
    "districts": 17
  }
];

const LOADERS = {
  yichang: () => import("./yichang.json"),
  erchang: () => import("./erchang.json"),
  sanchang: () => import("./sanchang.json"),
  sichang: () => import("./sichang.json"),
  wuchang: () => import("./wuchang.json"),
  liuchang: () => import("./liuchang.json"),
  qichang: () => import("./qichang.json"),
  bachang: () => import("./bachang.json"),
  jiuchang: () => import("./jiuchang.json"),
  shichang: () => import("./shichang.json"),
  hailaer: () => import("./hailaer.json"),
  caiyouchangqu: () => import("./caiyouchangqu.json"),
};

/** 取一张图的几何数据；未知 id 返回 null（调用方负责提示） */
export function loadMap(id) {
  const fn = LOADERS[id];
  if (!fn) return Promise.resolve(null);
  return fn().then((m) => m.default ?? m);
}
