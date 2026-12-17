/**
 * primitives.js —— 建筑零件库（配方里 kind 的实现）
 *
 * 层级：engine/building（纯 three，不 import vue / store / DOM）
 *
 * 约定：每个零件是一个函数 `(kit, part) => void`，自己把 mesh 加进 kit.group。
 * 零件只认「相对自己的参数」，不认建筑类型 —— 这样配方才能自由拼装。
 *
 * 单位：全部以 r（建筑基准半径）为比例的绝对值，r 由配方给定、由地图尺度换算。
 */

import * as THREE from "three";

/** 深色金属的默认材质参数（顶面/侧面各一档，见 STYLEGUIDE §2） */
const METAL = { color: 0x162a26, top: 0x0b3a31, side: 0x0a2a24, opacity: 1 };
const TAU = Math.PI * 2;

/** 六棱柱基座：所有「有坪」的建筑共用 */
function hexBase(kit, p) {
  const r = kit.r * (p.rScale || 1);
  const h = kit.r * (p.hScale || 0.22);
  const geo = kit.trackGeo(new THREE.CylinderGeometry(r, r * (p.flare || 1.04), h, p.sides || 6));
  const mesh = new THREE.Mesh(geo, kit.solid(p.color || METAL.color, p.top || METAL.top, 0.45, 0.52, 0.62));
  mesh.position.y = h / 2;
  kit.group.add(mesh);
  const edge = kit.edgesOf(geo, p.edgeOpacity || 0.42, p.edgeColor || 0x9ff7ff);
  edge.translateY(h / 2);
  kit.group.add(edge);
}

/** 圆盘平台 */
function pad(kit, p) {
  const mesh = kit.disc(kit.r * (p.rScale || 0.62), p.opacity ?? 0.12, p.color, p.seg || 6);
  mesh.translateY(kit.r * (p.yScale || 0.225));
  kit.group.add(mesh);
}

/** 平面光环（状态色/装饰） */
function ring(kit, p) {
  const mesh = kit.ring(kit.r * (p.rScale || 0.64), kit.r * (p.wScale || 0.02), p.opacity ?? 0.6, p.color || 0x9ff7ff);
  mesh.translateY(kit.r * (p.yScale || 0.228));
  kit.group.add(mesh);
}

/** 立方块（箱变、电池柜、变压器、机房…） */
function box(kit, p) {
  const r = kit.r;
  const geo = kit.trackGeo(new THREE.BoxGeometry(r * p.w, r * p.h, r * p.d));
  const mesh = new THREE.Mesh(geo, kit.solid(p.color || METAL.color, p.top || METAL.top, 0.4, 0.5, 0.6));
  mesh.position.set(r * (p.x || 0), r * (p.y || 0) + (r * p.h) / 2, r * (p.z || 0));
  kit.group.add(mesh);
  if (p.edge !== false) {
    const edge = kit.edgesOf(geo, p.edgeOpacity ?? 0.3, p.edgeColor || 0x9ff7ff);
    edge.position.copy(mesh.position);
    kit.group.add(edge);
  }
  return mesh;
}

/** 圆柱（塔身、筒体、立杆） */
function cyl(kit, p) {
  const r = kit.r;
  const geo = kit.trackGeo(new THREE.CylinderGeometry(r * p.rTop, r * p.rBottom, r * p.h, p.seg || 12, 1, !!p.open));
  const mesh = new THREE.Mesh(geo, kit.solid(p.color || METAL.color, p.top || METAL.top, p.emi ?? 0.3, 0.4, 0.5));
  mesh.position.set(r * (p.x || 0), r * (p.y || 0) + (r * p.h) / 2, r * (p.z || 0));
  kit.group.add(mesh);
  return mesh;
}

/** 细管/母线/横担（沿某轴的圆管） */
function tube(kit, p) {
  const r = kit.r;
  const len = r * p.len;
  const geo = kit.trackGeo(new THREE.CylinderGeometry(r * (p.rad || 0.012), r * (p.rad || 0.012), len, 6));
  const mesh = new THREE.Mesh(geo, kit.solid(p.color || 0x9ff7ff, p.color || 0x9ff7ff, 0.6, 0.7, 0.8));
  if (p.axis === "x") mesh.rotation.z = Math.PI / 2;
  else if (p.axis === "z") mesh.rotation.x = Math.PI / 2;
  mesh.position.set(r * (p.x || 0), r * (p.y || 0), r * (p.z || 0));
  kit.group.add(mesh);
  return mesh;
}

/** 格构塔（4 腿 + 3 层横担 + 绝缘子），national 用 */
function lattice(kit, p) {
  const r = kit.r;
  const h = r * (p.h || 1.6);
  const baseY = r * (p.y || 0);
  const legR = r * 0.02;
  const spread = r * (p.spread || 0.16);
  const legGeo = kit.trackGeo(new THREE.CylinderGeometry(legR, legR, h, 5));
  const legMat = kit.solid(0x1b3330, 0x123028, 0.35, 0.45, 0.55);
  const corners = [
    [spread, spread],
    [-spread, spread],
    [spread, -spread],
    [-spread, -spread],
  ];
  corners.forEach(([x, z]) => {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(x, baseY + h / 2, z);
    kit.group.add(leg);
  });
  // 3 层横担，每层两端各 3 个绝缘子
  for (let i = 0; i < 3; i++) {
    const y = baseY + h * (0.45 + i * 0.2);
    const armLen = r * (p.armLen || 0.42) * (1 - i * 0.12);
    const arm = new THREE.Mesh(
      kit.trackGeo(new THREE.BoxGeometry(armLen, r * 0.026, r * 0.026)),
      legMat
    );
    arm.position.set(0, y, 0);
    kit.group.add(arm);
    [-1, 1].forEach((sx) => {
      for (let k = 0; k < 3; k++) {
        const ins = new THREE.Mesh(
          kit.trackGeo(new THREE.CylinderGeometry(r * 0.012, r * 0.012, r * 0.05, 5)),
          kit.solid(0xd9fff7, 0xd9fff7, 0.6, 0.7, 0.8)
        );
        ins.position.set(sx * (armLen / 2 - r * 0.03 - k * r * 0.05), y - r * 0.028, 0);
        kit.group.add(ins);
      }
    });
  }
}

/** 光伏面板（含 1px 白铝框），solar 用 */
function panel(kit, p) {
  const r = kit.r;
  const w = r * (p.w || 0.56);
  const d = r * (p.d || 0.38);
  const bodyGeo = kit.trackGeo(new THREE.BoxGeometry(w, r * 0.03, d));
  const faceGeo = kit.trackGeo(new THREE.BoxGeometry(w * 0.92, r * 0.012, d * 0.9));
  const body = new THREE.Mesh(bodyGeo, kit.solid(0x132c2f, 0x0d2226, 0.2, 0.3, 0.4));
  const face = new THREE.Mesh(faceGeo, kit.solid(0x1d6f8c, 0x123f52, 0.5, 0.6, 0.7));
  const group = new THREE.Group();
  group.add(body);
  face.position.y = r * 0.022;
  group.add(face);
  group.position.set(r * (p.x || 0), r * (p.y || 0), r * (p.z || 0));
  group.rotation.set(p.tilt ?? -0.52, p.rot || 0, 0);
  kit.group.add(group);
}

/** 电池柜（门缝 + 电池条 + 风扇），storage 用 */
function cell(kit, p) {
  const r = kit.r;
  const w = r * (p.w || 0.3);
  const h = r * (p.h || 0.62);
  const d = r * (p.d || 0.22);
  const geo = kit.trackGeo(new THREE.BoxGeometry(w, h, d));
  const body = new THREE.Mesh(geo, kit.solid(0x1a2f33, 0x10242a, 0.25, 0.35, 0.45));
  body.position.set(r * (p.x || 0), r * (p.y || 0) + h / 2, r * (p.z || 0));
  kit.group.add(body);
  // 电池条（蓝色竖条）
  const barGeo = kit.trackGeo(new THREE.BoxGeometry(w * 0.16, h * 0.42, r * 0.01));
  const bar = new THREE.Mesh(barGeo, kit.solid(0x2fa6ff, 0x2fa6ff, 0.7, 0.8, 0.9));
  bar.position.set(body.position.x, body.position.y + h * 0.06, body.position.z + d / 2 + r * 0.006);
  kit.group.add(bar);
}

/** 白色闪电符号（hub 的比例锚） */
function bolt(kit, p) {
  const size = kit.r * (p.size || 0.5);
  const pts = [
    [0.1, 1.0],
    [-0.28, 0.3],
    [-0.02, 0.3],
    [-0.16, -0.2],
    [0.3, 0.46],
    [0.02, 0.46],
  ];
  const shape = new THREE.Shape();
  pts.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  const geo = kit.trackGeo(
    new THREE.ExtrudeGeometry(shape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 1,
    })
  );
  geo.center();
  geo.scale(size, size, size);
  const mesh = new THREE.Mesh(geo, kit.solid(0xffffff, 0xffffff, 0.9, 1, 1));
  mesh.position.set(kit.r * (p.x || 0), kit.r * (p.y || 0.5), kit.r * (p.z || 0));
  kit.group.add(mesh);
}

/** 竖向光柱（状态色，加色混合） */
function beam(kit, p) {
  // kit.beam(topR, bottomR, height, opacity, scan, color)：color 不传就取 kit.glow（= 状态色）
  // scan 透传给 shader：0 = 稳定光柱，不跑扫描线（联合站用，避免远景闪烁）
  const w = kit.r * (p.w || 0.16);
  const b = kit.beam(w * 0.6, w, kit.r * (p.h || 1.4), p.opacity ?? 0.4, p.scan ?? 0.38, p.color);
  b.translateY(kit.r * (p.yScale || 0.3));
  kit.group.add(b);
}

/** 闪烁信标（航空灯/告警灯） */
function blinker(kit, p) {
  // kit.blinker(radius, color, baseOpacity)；闪烁频率在 building/index.js 的 update 里统一按 2.8Hz 走
  const b = kit.blinker(kit.r * (p.w || 0.06), p.color || 0xff5a6a, 1);
  b.position.set(kit.r * (p.x || 0), kit.r * (p.y || 1.4), kit.r * (p.z || 0));
  kit.group.add(b);
}

/** 天线/桅杆 */
function antenna(kit, p) {
  cyl(kit, { rTop: 0.006, rBottom: 0.008, h: p.h || 0.5, x: p.x, y: p.y, z: p.z, seg: 4, color: 0x9ff7ff, top: 0x9ff7ff });
}

/** 玻璃塔身（control 用，半透明加色） */
function glass(kit, p) {
  const r = kit.r;
  const geo = kit.trackGeo(new THREE.CylinderGeometry(r * (p.rTop || 0.22), r * (p.rBottom || 0.3), r * (p.h || 0.9), 8, 1, true));
  const mat = kit.neon(p.color || 0x2dffc0);
  mat.transparent = true;
  mat.opacity = p.opacity ?? 0.16;
  mat.blending = THREE.AdditiveBlending;
  mat.depthWrite = false;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(r * (p.x || 0), r * (p.y || 0) + (r * (p.h || 0.9)) / 2, r * (p.z || 0));
  kit.group.add(mesh);
  const edge = kit.edgesOf(geo, 0.5, p.color || 0x9ff7ff);
  edge.position.copy(mesh.position);
  kit.group.add(edge);
}

/** 能量核心（发光球） */
function core(kit, p) {
  const geo = kit.trackGeo(new THREE.SphereGeometry(kit.r * (p.rScale || 0.12), 12, 10));
  const coreMat = kit.neon(p.color || 0x2dffc0);
  coreMat.transparent = true;
  coreMat.opacity = p.opacity ?? 0.9;
  const mesh = new THREE.Mesh(geo, coreMat);
  mesh.position.set(kit.r * (p.x || 0), kit.r * (p.y || 0.5), kit.r * (p.z || 0));
  kit.group.add(mesh);
}

/** 侧翼（control 的两片薄板） */
function wing(kit, p) {
  const r = kit.r;
  const geo = kit.trackGeo(new THREE.BoxGeometry(r * (p.w || 0.5), r * (p.h || 0.3), r * (p.d || 0.02)));
  [-1, 1].forEach((sx) => {
    const mesh = new THREE.Mesh(geo, kit.solid(0x193234, 0x102a2a, 0.3, 0.4, 0.5));
    mesh.position.set(sx * r * (p.x || 0.42), r * (p.y || 0.42), r * (p.z || 0));
    kit.group.add(mesh);
    const edge = kit.edgesOf(geo, 0.42, 0x9ff7ff);
    edge.position.copy(mesh.position);
    kit.group.add(edge);
  });
}

/**
 * 主变压器：油箱 + 两侧散热片 + 3 只高压套管。
 * 用于 primarySubstation（完整一次变），尺寸按 s 缩放。
 */
function transformer(kit, p) {
  const s = p.s || 1;
  const x = p.x || 0;
  const y = p.y || 0;
  const z = p.z || 0;
  // 基础
  box(kit, { w: 0.42 * s, h: 0.04, d: 0.32 * s, x, y, z, color: 0x10242a, top: 0x0a2a24, edgeOpacity: 0.18 });
  // 油箱
  box(kit, { w: 0.28 * s, h: 0.2 * s, d: 0.22 * s, x, y: y + 0.04, z, color: 0x18302e, top: 0x0d2226 });
  // 顶盖
  box(kit, {
    w: 0.3 * s,
    h: 0.025 * s,
    d: 0.24 * s,
    x,
    y: y + 0.24 * s,
    z,
    color: 0x1b3330,
    top: 0x123028,
    edgeOpacity: 0.2,
  });
  // 散热片：左右各 4 片
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i += 1) {
      box(kit, {
        w: 0.012,
        h: 0.16 * s,
        d: 0.18 * s,
        x: x + side * (0.15 * s + i * 0.022 * s),
        y: y + 0.06,
        z,
        color: 0x162a26,
        top: 0x0b3a31,
        edge: false,
      });
    }
  }
  // 高压套管
  for (let i = -1; i <= 1; i += 1) {
    cyl(kit, {
      rTop: 0.008 * s,
      rBottom: 0.012 * s,
      h: 0.08 * s,
      x: x + i * 0.07 * s,
      y: y + 0.27 * s,
      z,
      seg: 5,
      color: 0xd9fff7,
      top: 0xd9fff7,
    });
  }
}

/** 门型构架：两根立柱 + 横梁 + 3 串绝缘子 */
function gantry(kit, p) {
  const w = p.w || 0.8;
  const h = p.h || 0.45;
  const y = p.y || 0.14;
  const z = p.z || 0;
  for (const sx of [-1, 1]) {
    cyl(kit, { rTop: 0.01, rBottom: 0.014, h, x: (sx * w) / 2, y, z, seg: 5, color: 0x1b3330, top: 0x123028 });
  }
  box(kit, { w, h: 0.025, d: 0.025, y: y + h, z, color: 0x1b3330, top: 0x123028 });
  for (let i = -1; i <= 1; i += 1) {
    cyl(kit, {
      rTop: 0.008,
      rBottom: 0.008,
      h: 0.06,
      x: i * w * 0.3,
      y: y + h - 0.06,
      z,
      seg: 5,
      color: 0xd9fff7,
      top: 0xd9fff7,
    });
  }
}

/** 断路器柜/控制柜：柜体 + 柜门 + 指示灯 */
function cabinet(kit, p) {
  const w = p.w || 0.18;
  const h = p.h || 0.24;
  const d = p.d || 0.12;
  const x = p.x || 0;
  const y = p.y || 0;
  const z = p.z || 0;
  box(kit, { w, h, d, x, y, z, color: 0x1a2f33, top: 0x10242a });
  // 柜门
  box(kit, {
    w: w * 0.68,
    h: h * 0.82,
    d: 0.006,
    x,
    y: y + h * 0.09,
    z: z + d / 2 + 0.003,
    color: 0x24423d,
    top: 0x18332f,
    edge: false,
  });
  // 状态指示灯
  const ind = new THREE.Mesh(kit.trackGeo(new THREE.SphereGeometry(kit.r * 0.012, 6, 4)), kit.neon(0x9ff7ff));
  ind.position.set(kit.r * (x + w * 0.24), kit.r * (y + h * 0.72), kit.r * (z + d / 2 + 0.012));
  kit.group.add(ind);
}

/** 厂区围栏：一圈立柱 + 顶部连线 */
function fence(kit, p) {
  const r = kit.r;
  const rad = r * (p.rScale || 1.0);
  const count = p.count || 24;
  const h = p.h || 0.14;
  const y = p.y || 0;
  const postGeo = kit.trackGeo(new THREE.CylinderGeometry(r * 0.006, r * 0.008, r * h, 4));
  const postMat = kit.solid(0x2b4a44, 0x123028, 0.25, 0.6, 0.5);
  const pts = [];
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * TAU;
    const px = Math.cos(a) * rad;
    const pz = Math.sin(a) * rad;
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(px, r * y + (r * h) / 2, pz);
    kit.group.add(post);
    pts.push(new THREE.Vector3(px, r * (y + h * 0.65), pz));
  }
  const linePts = [];
  for (let i = 0; i < count; i += 1) {
    linePts.push(pts[i], pts[(i + 1) % count]);
  }
  kit.group.add(kit.lineMesh(linePts, 0.35, 0x9ff7ff));
}

/** 水平光环（Torus），nationalGrid 用 */
function halo(kit, p) {
  const geo = kit.trackGeo(new THREE.TorusGeometry(kit.r * (p.rScale || 1), kit.r * (p.wScale || 0.012), 6, 48));
  geo.rotateX(Math.PI / 2);
  const mat = kit.neon(p.color);
  mat.transparent = true;
  mat.opacity = p.opacity ?? 0.4;
  mat.blending = THREE.AdditiveBlending;
  mat.depthWrite = false;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = kit.r * (p.y || 0.8);
  mesh.renderOrder = 2;
  kit.group.add(mesh);
}

/** 会向外扩散并淡出的脉冲环（gateway / 一次变 / 二次变用） */
function pulseRing(kit, p) {
  const opacity = p.opacity ?? 0.4;
  const mesh = kit.ring(kit.r * (p.rScale || 0.9), kit.r * (p.wScale || 0.02), opacity, p.color);
  mesh.position.y = kit.r * (p.yScale || 0.24);
  mesh.userData.isPulse = true;
  mesh.userData.baseOpacity = opacity;
  mesh.userData.speed = p.speed ?? 1.2;
  mesh.userData.phase = p.phase || 0;
  kit.group.add(mesh);
}

/** 任意两点之间的斜撑/拉杆 */
function strut(kit, p) {
  const a = new THREE.Vector3(kit.r * (p.x1 || 0), kit.r * (p.y1 || 0), kit.r * (p.z1 || 0));
  const b = new THREE.Vector3(kit.r * (p.x2 || 0), kit.r * (p.y2 || 0), kit.r * (p.z2 || 0));
  const dir = b.clone().sub(a);
  const len = dir.length();
  if (len <= 1e-6) return;
  const geo = kit.trackGeo(new THREE.CylinderGeometry(kit.r * (p.rad || 0.008), kit.r * (p.rad || 0.008), len, 5));
  const mesh = new THREE.Mesh(geo, kit.solid(p.color || 0x9ff7ff, p.color || 0x9ff7ff, 0.6, 0.7, 0.8));
  mesh.position.copy(a.clone().add(b).multiplyScalar(0.5));
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  kit.group.add(mesh);
}

/** 箱式变电站：基座 + 箱体 + 屋顶 + 门 + 散热片 + 通风口 */
function boxStation(kit, p) {
  const w = p.w || 1.0;
  const h = p.h || 0.5;
  const d = p.d || 0.8;
  const x = p.x || 0;
  const y = p.y || 0;
  const z = p.z || 0;
  // 基座
  box(kit, { w: w * 1.15, h: 0.1, d: d * 1.15, x, y, z, color: 0x10242a, top: 0x0a2a24, edgeOpacity: 0.18 });
  // 箱体
  box(kit, { w, h, d, x, y: y + 0.1, z, color: 0x1a2f33, top: 0x0d2226 });
  // 屋顶
  box(kit, { w: w * 1.06, h: 0.06, d: d * 1.06, x, y: y + 0.1 + h, z, color: 0x1b3330, top: 0x123028 });
  // 柜门
  box(kit, {
    w: w * 0.24,
    h: h * 0.7,
    d: 0.008,
    x,
    y: y + 0.14,
    z: z + d / 2 + 0.004,
    color: 0x24423d,
    top: 0x18332f,
    edge: false,
  });
  // 门把手
  box(kit, {
    w: 0.02,
    h: 0.02,
    d: 0.012,
    x: x + w * 0.08,
    y: y + 0.1 + h * 0.35,
    z: z + d / 2 + 0.012,
    color: 0xd9fff7,
    top: 0xd9fff7,
    edge: false,
  });
  // 散热片
  for (let i = 0; i < 4; i += 1) {
    box(kit, {
      w: 0.016,
      h: h * 0.62,
      d: d * 0.08,
      x: x + w / 2 + 0.012,
      y: y + 0.12,
      z: z - d * 0.3 + i * d * 0.2,
      color: 0x162a26,
      top: 0x0b3a31,
      edge: false,
    });
  }
  // 通风口
  for (let i = 0; i < 3; i += 1) {
    box(kit, {
      w: w * 0.18,
      h: 0.014,
      d: 0.008,
      x: x - w * 0.28 + i * w * 0.28,
      y: y + 0.16,
      z: z + d / 2 + 0.006,
      color: 0x9ff7ff,
      top: 0x9ff7ff,
      edge: false,
    });
  }
}

/** 光伏阵列：2×2 面板 + 立杆 + 斜撑 + 逆变器 + 状态灯 */
function solarArray(kit, p) {
  const x = p.x || 0;
  const y = p.y || 0;
  const z = p.z || 0;
  // 立杆
  cyl(kit, { rTop: 0.018, rBottom: 0.024, h: 0.32, x, y, z, seg: 6, color: 0xd9fff7, top: 0xd9fff7 });
  // 2×2 面板 + 斜撑
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      panel(kit, { w: 0.5, d: 0.34, x: x + sx * 0.26, y: y + 0.3, z: z + sz * 0.2, tilt: -0.52 });
      strut(kit, {
        x1: x,
        y1: y + 0.08,
        z1: z,
        x2: x + sx * 0.26,
        y2: y + 0.29,
        z2: z + sz * 0.2,
        rad: 0.006,
        color: 0x9ff7ff,
      });
    }
  }
  // 逆变器
  box(kit, { w: 0.16, h: 0.18, d: 0.1, x: x + 0.42, y: y + 0.04, z: z - 0.3, color: 0x1a2f33, top: 0x10242a });
  // 状态灯
  const light = kit.blinker(kit.r * 0.018, 0x9ff7ff, 1);
  light.position.set(kit.r * (x + 0.42), kit.r * (y + 0.24), kit.r * (z - 0.3));
  kit.group.add(light);
}

/** 零件注册表：配方里的 kind → 实现 */
export const PARTS = {
  hexBase,
  pad,
  ring,
  box,
  cyl,
  tube,
  lattice,
  panel,
  cell,
  bolt,
  beam,
  blinker,
  antenna,
  glass,
  core,
  wing,
  transformer,
  gantry,
  cabinet,
  fence,
  halo,
  pulseRing,
  strut,
  boxStation,
  solarArray,
};

/** 给外部校验「配方里写了不存在的 kind」用 */
export function hasPart(kind) {
  return Object.prototype.hasOwnProperty.call(PARTS, kind);
}
