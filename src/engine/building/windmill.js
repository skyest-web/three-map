/**
 * windmill.js —— 风机（风车），走"custom 出口"
 *
 * 为什么不在 recipes.js 里用零件拼：转子要持续旋转，参数化零件表表达不了
 * （recipes.js 顶部规则第 3 条：叶片旋转这种只能走 custom）。
 * 这里只负责几何与动画，材质/几何登记仍然过 kit，所以 dispose 由门面统一处理。
 *
 * 尺寸单位与其它建筑一致：都按 r（世界单位）等比缩放，底座落在 y≈0。
 * 造型对照原型 `src/icons/windmill.js`（白色三叶 + 锥形塔筒 + 叶尖航空灯）。
 */
import * as THREE from "three";

/** 转子角速度（弧度/秒，按 r 归一，小机型转得快一点） */
const SPIN = 1.15;

/**
 * 造一台风机，挂到 kit.group 的指定局部位置。
 * windmill（单机）和 windCluster（三机一簇）共用这个构造器。
 *
 * @param {object} kit makeKit() 返回的工厂
 * @param {{x?:number,z?:number,scale?:number,rot?:number,spin?:number}} opts
 */
export function buildTurbine(kit, opts = {}) {
  const r = kit.r * (opts.scale || 1);
  const root = new THREE.Group();
  root.position.set(kit.r * (opts.x || 0), kit.r * (opts.y || 0), kit.r * (opts.z || 0));
  root.rotation.y = opts.rot || 0;
  kit.group.add(root);

  // ── 塔基：矮圆柱 + 一圈发光环，跟其它建筑的地坪语言一致
  const baseGeo = kit.trackGeo(new THREE.CylinderGeometry(r * 0.5, r * 0.58, r * 0.16, 8));
  baseGeo.translate(0, r * 0.08, 0);
  const baseMat = kit.solid(0x14312d, 0x0b3a31, 0.5, 0.62, 0.5);
  root.add(new THREE.Mesh(baseGeo, baseMat));

  const ring = kit.ring(r * 0.66, r * 0.02, 0.4);
  ring.position.y = r * 0.17;
  root.add(ring);

  // ── 塔筒：下粗上细，略微向前倾一点（避免完全垂直显得死板）
  const towerH = r * 1.6;
  const towerGeo = kit.trackGeo(new THREE.CylinderGeometry(r * 0.09, r * 0.2, towerH, 12));
  towerGeo.translate(0, r * 0.16 + towerH / 2, 0);
  const towerMat = kit.solid(0xe7f4ef, 0x0b3a31, 0.22, 0.55, 0.28);
  root.add(new THREE.Mesh(towerGeo, towerMat));

  const hubY = r * 0.16 + towerH;

  // ── 机舱：横躺的胶囊，朝 +z（正面朝观众）
  const nacGeo = kit.trackGeo(new THREE.CapsuleGeometry(r * 0.09, r * 0.26, 4, 10));
  nacGeo.rotateX(Math.PI / 2);
  nacGeo.translate(0, hubY, -r * 0.06);
  const nacMat = kit.solid(0xdff2ec, 0x0b3a31, 0.25, 0.5, 0.3);
  root.add(new THREE.Mesh(nacGeo, nacMat));

  // ── 转子：三片叶 + 轮毂，整组绕 z 轴旋转
  const rotor = new THREE.Group();
  rotor.position.set(0, hubY, r * 0.12);
  root.add(rotor);

  const hubGeo = kit.trackGeo(new THREE.CylinderGeometry(r * 0.075, r * 0.075, r * 0.1, 10));
  hubGeo.rotateX(Math.PI / 2);
  const hubMat = kit.solid(0x9ff7ff, 0x0b3a31, 0.6, 0.4, 0.6);
  rotor.add(new THREE.Mesh(hubGeo, hubMat));

  const bladeGeo = kit.trackGeo(new THREE.BoxGeometry(r * 0.052, r * 0.86, r * 0.016));
  const bladeMat = kit.solid(0xf2fffb, 0x0b3a31, 0.18, 0.6, 0.2);
  const bladeEdge = kit.edgesOf(bladeGeo, 0.28);
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.z = a;
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    // 叶片根部离轮毂留一点缝（r*0.09），向外伸
    blade.position.set(0, r * 0.52, 0);
    holder.add(blade);
    const edge = bladeEdge.clone();
    edge.position.copy(blade.position);
    holder.add(edge);
    rotor.add(holder);
  }

  // ── 叶尖/机舱顶航空灯（红色闪烁）
  const lamp = kit.blinker(r * 0.03, 0xff5a6a, 1);
  lamp.position.set(0, hubY + r * 0.16, -r * 0.06);
  root.add(lamp);

  return {
    group: root,
    /** 每帧调用（由 building/index.js 的 update 转发） */
    update(time) {
      rotor.rotation.z = time * SPIN * (opts.spin || 1);
    },
  };
}

/** 单机风机：保持原有 windmill 类型行为 */
export function buildWindmill(kit, recipe) {
  return buildTurbine(kit, { x: 0, z: 0, scale: 1 });
}
