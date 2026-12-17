/**
 * recipes.js —— 建筑配方（★全库唯一「加新建筑要改」的文件）
 *
 * 规矩（方案 §21.7）：
 *   1. 只 export 一个纯对象 RECIPES，不写副作用、不 import three；
 *   2. 尺寸一律用「相对基准半径 r 的倍数」，不写世界坐标；
 *   3. 参数化表达不了的（风机叶片旋转、格构桁架）才用 custom 出口，
 *      整栋 custom 视为违规；
 *   4. 保持纯对象 —— 将来接口下发 JSON 时直接 Object.assign(RECIPES, remote)。
 *
 * 零件表见 primitives.js 的 PARTS；装配见 compose.js。
 * 颜色只用 STYLEGUIDE §1 的 token（0x3cf0b6 / 0xffb648 / 0xff5a6a / 0x9ff7ff）。
 */

export const RECIPES = {
  /** 联合站 / 中心站：六边坪 + 双变压器 + 母排 + 闪电 */
  hub: {
    label: "联合站",
    desc: "六边坪 + 双变压器 + 母排，带闪电与状态环；厂级图上的主站。",
    r: 0.42,
    base: { kind: "hexBase", hScale: 0.24 },
    parts: [
      // pad 必须略高于基座顶面（hexBase 顶面 = hScale * r）：
      // 和基座共面会 z-fight，表现就是底部亮面持续闪烁。
      { kind: "pad", rScale: 0.66, yScale: 0.26 },
      { kind: "box", w: 0.34, h: 0.22, d: 0.26, x: -0.2, y: 0.24, color: 0x1b3330 },
      { kind: "box", w: 0.34, h: 0.22, d: 0.26, x: 0.2, y: 0.24, color: 0x1b3330 },
      { kind: "tube", axis: "x", len: 0.5, rad: 0.014, y: 0.5 },
      { kind: "bolt", size: 0.62, y: 0.66 },
    ],
    // 光柱默认低亮、无扫描/呼吸：联合站在拓扑里是远景节点，
    // 原来的高亮 + 扫描线经 bloom 放大后会整片闪烁。
    accent: {
      ring: { rScale: 0.74 },
      beam: { w: 0.18, h: 1.6, opacity: 0.16, selectedOpacity: 0.3, pulse: 0, scan: 0 },
    },
  },

  /** 计量站：圆坪 + 撬装房 + 立杆 */
  station: {
    label: "计量站",
    desc: "八边坪 + 撬装房 + 立杆，油田最常见的站场单元。",
    r: 0.32,
    base: { kind: "hexBase", rScale: 0.9, hScale: 0.18, sides: 8 },
    parts: [
      { kind: "pad", rScale: 0.6, yScale: 0.2 },
      { kind: "box", w: 0.42, h: 0.26, d: 0.3, y: 0.2, color: 0x1a2f33 },
      { kind: "cyl", rTop: 0.012, rBottom: 0.016, h: 0.52, x: 0.24, y: 0.2, seg: 5, color: 0x9ff7ff },
    ],
    accent: { ring: { rScale: 0.66 }, beam: { w: 0.1, h: 0.9, opacity: 0.3 } },
  },

  /** 注水站：圆坪 + 水泵机组 + 管线 */
  secondary: {
    label: "注水站",
    desc: "双泵机组 + 注水管线，注水系统的中间节点。",
    r: 0.28,
    base: { kind: "hexBase", rScale: 0.86, hScale: 0.16, sides: 8 },
    parts: [
      { kind: "pad", rScale: 0.56, yScale: 0.18 },
      { kind: "box", w: 0.3, h: 0.2, d: 0.42, x: -0.14, y: 0.18, color: 0x1a2f33 },
      { kind: "box", w: 0.3, h: 0.2, d: 0.42, x: 0.14, y: 0.18, color: 0x1a2f33 },
      { kind: "tube", axis: "z", len: 0.5, rad: 0.012, y: 0.34 },
    ],
    accent: { ring: { rScale: 0.6 }, beam: { w: 0.08, h: 0.7, opacity: 0.26 } },
  },

  /** 集控中心：玻璃塔 + 两翼 + 能量核心 + 桅杆 */
  control: {
    label: "集控中心",
    desc: "玻璃塔 + 两翼 + 能量核心 + 桅杆，塔顶带琥珀色航空灯。",
    r: 0.5,
    base: { kind: "hexBase", rScale: 1.05, hScale: 0.18, sides: 6 },
    parts: [
      // 同样要高于基座顶面（control 的 hexBase hScale = 0.18）
      { kind: "pad", rScale: 0.72, yScale: 0.2 },
      { kind: "glass", rTop: 0.2, rBottom: 0.28, h: 0.95, y: 0.18 },
      { kind: "wing", w: 0.46, h: 0.26, x: 0.46, y: 0.42 },
      { kind: "core", rScale: 0.1, y: 0.62 },
      { kind: "antenna", h: 0.55, y: 1.13 },
      // 拓扑中心节点也叫「联合站」，原来的 2.8Hz 闪烁在 bloom 下太抢眼，
      // 改成常亮航空灯；需要闪烁的 national / windmill 仍保留 blinker。
      { kind: "core", rScale: 0.06, y: 1.68, color: 0xffb648, opacity: 0.85 },
    ],
    accent: {
      ring: { rScale: 0.78 },
      beam: { w: 0.16, h: 1.8, opacity: 0.18, selectedOpacity: 0.32, pulse: 0, scan: 0 },
    },
  },

  /** 国网关口：六边平台 + 4 腿格构塔 + 航空灯（备用，未接业务） */
  national: {
    label: "国网关口",
    desc: "四腿格构塔 + 三层横担 + 红色航空障碍灯，接上级电网。",
    r: 0.55,
    base: { kind: "hexBase", rScale: 1.0, hScale: 0.2, sides: 6 },
    parts: [
      { kind: "lattice", h: 1.7, spread: 0.18, armLen: 0.46 },
      { kind: "blinker", w: 0.05, y: 1.78, color: 0xff5a6a, hz: 2.8 },
    ],
    accent: { ring: { rScale: 0.86 }, beam: false },
  },

  /** 光伏：2×2 面板 + 支架（备用） */
  solar: {
    label: "光伏",
    desc: "2×2 组件阵列 + 支架，站场自用电源。",
    r: 0.4,
    base: { kind: "hexBase", rScale: 0.9, hScale: 0.12, sides: 8 },
    parts: [
      { kind: "panel", w: 0.5, d: 0.34, x: -0.26, y: 0.3, z: -0.2 },
      { kind: "panel", w: 0.5, d: 0.34, x: 0.26, y: 0.3, z: -0.2 },
      { kind: "panel", w: 0.5, d: 0.34, x: -0.26, y: 0.3, z: 0.2 },
      { kind: "panel", w: 0.5, d: 0.34, x: 0.26, y: 0.3, z: 0.2 },
      { kind: "cyl", rTop: 0.02, rBottom: 0.024, h: 0.3, y: 0.12, seg: 6, color: 0xd9fff7 },
    ],
    accent: { ring: { rScale: 0.7, opacity: 0.4 }, beam: false },
  },

  /** 储能站：3 电池柜 + 底架（备用） */
  storage: {
    label: "储能站",
    desc: "三组电池柜 + 底架，配合光伏削峰填谷。",
    r: 0.38,
    base: { kind: "hexBase", rScale: 0.95, hScale: 0.14, sides: 8 },
    parts: [
      { kind: "cell", w: 0.3, h: 0.62, d: 0.24, x: -0.34, y: 0.14 },
      { kind: "cell", w: 0.3, h: 0.62, d: 0.24, x: 0, y: 0.14 },
      { kind: "cell", w: 0.3, h: 0.62, d: 0.24, x: 0.34, y: 0.14 },
      { kind: "box", w: 1.0, h: 0.05, d: 0.34, y: 0.1, color: 0x14272b, edge: false },
    ],
    accent: { ring: { rScale: 0.82 }, beam: false },
  },

  /**
   * 风机（风车）：三叶 + 锥形塔筒 + 机舱，转子持续旋转。
   * 参数化表达不了旋转，走 custom 出口 → building/windmill.js
   */
  windmill: {
    label: "风机",
    desc: "三叶风机 + 锥形塔筒 + 机舱，转子持续旋转、叶尖航空灯闪烁。",
    r: 0.62,
    custom: "windmill",
    accent: { ring: { rScale: 0.9, opacity: 0.38 }, beam: false },
  },

  /** 关口/一次变门楼：HTML buildGateway 模式（双箱 + 母线 + 闪电 + 脉冲环） */
  gateway: {
    label: "关口",
    desc: "六边台 + 双设备箱 + 母线 + 闪电 + 光柱；HTML 的关口/一次变入口模式。",
    r: 0.5,
    base: { kind: "hexBase", rScale: 1.0, hScale: 0.2, sides: 6 },
    parts: [
      { kind: "pad", rScale: 0.72, yScale: 0.22, opacity: 0.1 },
      { kind: "box", w: 0.36, h: 0.24, d: 0.28, x: -0.2, y: 0.2, color: 0x1b3330 },
      { kind: "box", w: 0.36, h: 0.24, d: 0.28, x: 0.2, y: 0.2, color: 0x1b3330 },
      { kind: "tube", axis: "x", len: 0.56, rad: 0.014, y: 0.52 },
      { kind: "bolt", size: 0.66, y: 0.7 },
      { kind: "pulseRing", rScale: 0.84, yScale: 0.225, opacity: 0.42, speed: 1.1 },
    ],
    accent: {
      ring: { rScale: 0.8, yScale: 0.21, opacity: 0.5 },
      beam: { w: 0.18, h: 1.8, opacity: 0.16, selectedOpacity: 0.3, pulse: 0, scan: 0 },
    },
  },

  /** 完整一次变：HTML buildStation 模式（双主变 + 门架 + 柜 + 围栏 + 航标） */
  primarySubstation: {
    label: "一次变",
    desc: "完整一次变：双主变 + 门型构架 + 断路器柜 + 围栏 + 地环 + 航标灯。",
    r: 0.68,
    base: { kind: "hexBase", rScale: 1.0, hScale: 0.16, sides: 24 },
    parts: [
      { kind: "pad", rScale: 0.98, yScale: 0.18, opacity: 0.06 },
      { kind: "transformer", x: -0.28, z: 0.05, y: 0.18, s: 1.0 },
      { kind: "transformer", x: 0.28, z: 0.05, y: 0.18, s: 1.0 },
      { kind: "gantry", z: -0.3, w: 0.8, h: 0.46, y: 0.18 },
      { kind: "gantry", z: 0.46, w: 0.8, h: 0.46, y: 0.18 },
      { kind: "cabinet", x: -0.35, z: 0.62, y: 0.18, w: 0.18, h: 0.24, d: 0.12 },
      { kind: "cabinet", x: 0, z: 0.64, y: 0.18, w: 0.18, h: 0.24, d: 0.12 },
      { kind: "cabinet", x: 0.35, z: 0.62, y: 0.18, w: 0.18, h: 0.24, d: 0.12 },
      { kind: "fence", rScale: 1.04, count: 28, h: 0.16, y: 0.16 },
      { kind: "ring", rScale: 0.72, yScale: 0.17, opacity: 0.28 },
      { kind: "ring", rScale: 0.9, yScale: 0.17, opacity: 0.16 },
      { kind: "antenna", h: 0.28, y: 0.64 },
      { kind: "blinker", w: 0.04, y: 0.92, color: 0xffb648 },
      { kind: "pulseRing", rScale: 0.84, yScale: 0.22, opacity: 0.24, speed: 1.0 },
    ],
    accent: {
      ring: { rScale: 0.96, yScale: 0.2, opacity: 0.32 },
      beam: { w: 0.2, h: 1.8, yScale: 0.2, opacity: 0.16, selectedOpacity: 0.3, pulse: 0, scan: 0 },
    },
  },

  /** 二次变/箱式变电站：HTML buildSecondary 模式（箱体 + 门 + 百叶 + 通风口 + 顶灯） */
  boxSubstation: {
    label: "二次变",
    desc: "箱式变电站：箱体 + 门 + 散热百叶 + 通风口 + 顶部状态灯；HTML 二次变模式。",
    r: 0.38,
    base: { kind: "hexBase", rScale: 1.15, hScale: 0.1, sides: 8 },
    parts: [
      { kind: "boxStation", w: 1.0, h: 0.5, d: 0.8, y: 0.1 },
      { kind: "blinker", w: 0.035, y: 0.8, color: 0x9ff7ff },
      { kind: "pulseRing", rScale: 0.95, yScale: 0.12, opacity: 0.3, speed: 1.4 },
    ],
    accent: {
      ring: { rScale: 1.1, yScale: 0.11, opacity: 0.5 },
      beam: false,
    },
  },

  /** 国网塔：HTML buildNational 模式（格构塔 + 双光环 + 光柱 + 红色航标） */
  nationalGrid: {
    label: "国网塔",
    desc: "HTML 模式：四腿格构塔 + 三层横担 + 双光环 + 光柱 + 红色航标灯。",
    r: 0.6,
    base: { kind: "hexBase", rScale: 1.0, hScale: 0.2, sides: 6 },
    parts: [
      { kind: "lattice", h: 1.9, spread: 0.2, armLen: 0.52, y: 0.2 },
      { kind: "halo", rScale: 1.1, y: 0.75, opacity: 0.42 },
      { kind: "halo", rScale: 0.9, y: 1.15, opacity: 0.3 },
      { kind: "blinker", w: 0.05, y: 2.12, color: 0xff5a6a },
    ],
    accent: {
      ring: { rScale: 0.9, yScale: 0.22, opacity: 0.5 },
      beam: { w: 0.22, h: 2.2, yScale: 0.22, opacity: 0.16, selectedOpacity: 0.3, pulse: 0, scan: 0 },
    },
  },

  /** 国网变电所：参考 supply-demand.html buildNational（金色格构塔 + 双环 + 光柱 + 灯珠） */
  nationalStation: {
    label: "国网变电所",
    desc: "六边基台 + 金色锥形格构塔 + 三层横担/绝缘子 + 双光环 + 能量光柱 + 航空灯。",
    r: 1.0,
    custom: "nationalStation",
    accent: {
      ring: false,
      beam: false,
    },
  },

  /** 光伏场：HTML 光伏簇模式（2×2 + 斜撑 + 逆变器 + 状态灯） */
  solarCluster: {
    label: "光伏场",
    desc: "HTML 模式：2×2 组件 + 支架斜撑 + 逆变器 + 状态灯。",
    r: 0.5,
    base: { kind: "hexBase", rScale: 1.0, hScale: 0.12, sides: 8 },
    parts: [
      { kind: "solarArray", y: 0.12 },
      { kind: "pulseRing", rScale: 0.82, yScale: 0.14, opacity: 0.28, speed: 1.3 },
    ],
    accent: {
      ring: { rScale: 0.9, yScale: 0.135, opacity: 0.4 },
      beam: false,
    },
  },

  /** 风电场：HTML 三机一簇模式（3 台风机 + 限发光柱） */
  windCluster: {
    label: "风电场",
    desc: "HTML 模式：三机一簇，转子旋转、叶尖航空灯，限发时红色光柱。",
    r: 0.62,
    base: { kind: "hexBase", rScale: 1.15, hScale: 0.1, sides: 8 },
    parts: [],
    custom: "windCluster",
    accent: {
      ring: { rScale: 1.0, yScale: 0.12, opacity: 0.35 },
      beam: { w: 0.22, h: 1.8, yScale: 0.12, opacity: 0.1, selectedOpacity: 0.24, pulse: 0, scan: 0 },
    },
  },
};

/**
 * 其它可用类型（不在默认注册表里的，靠 extra 注入）：
 *   windmill —— 已按 custom 出口接进 RECIPES（见上面的 windmill 配方与
 *               building/windmill.js）；这里仍保留名单，便于「自定义构造器」的查找。
 *   nationalStation —— 国网变电所，custom 出口见 building/nationalStation.js。
 */
export const CUSTOM_TYPES = ["windmill", "windCluster", "nationalStation"];
