/**
 * newmap/world/geometry.js —— 板块几何（把 SVG 多边形变成可渲染的棱柱 + 发光带）
 *
 * 全部是纯几何计算，不碰材质与状态。三件事：
 *   1. 环的「板内方向」定向 + 斜接法线（miter）：留缝内缩、发光滑带都靠它；
 *   2. 挤出带倒角的棱柱（顶面在 y=0，向下挤出）；
 *   3. 沿轮廓的发光带（一条带 uv 的三角带，v=0 外缘 → v=1 内缘，
 *      u 沿周长 0→1，用于「描边生长」与「流光」）。
 *
 * 复用 @/engine/geo.js 里已经验证过的纯函数（点面判定 / RDP 简化 / 去重），
 * 不重复实现，也不改动旧文件。
 */

import * as THREE from "three";

import { dedupeRing, pointInPolygon, rdp } from "@/engine/geo.js";

/** 环周长 */
export function ringPerimeter(ring) {
  let len = 0;
  const n = ring.length;
  for (let i = 0; i < n; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    len += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return len;
}

/** 环面积（带符号） */
export function ringSignedArea(ring) {
  let s = 0;
  const n = ring.length;
  for (let i = 0; i < n; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/**
 * 每个顶点的斜接法线（miter），方向统一指向「板内」。
 * @param {Array<[number,number]>} ring
 * @param {boolean} wantInside 外环传 true（板在环内）；孔洞传 false（板在环外）
 */
export function ringMiters(ring, wantInside = true) {
  const n = ring.length;
  const out = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const p0 = ring[(i - 1 + n) % n];
    const p1 = ring[i];
    const p2 = ring[(i + 1) % n];
    let ax = p1[0] - p0[0];
    let az = p1[1] - p0[1];
    let bx = p2[0] - p1[0];
    let bz = p2[1] - p1[1];
    const la = Math.hypot(ax, az) || 1e-9;
    const lb = Math.hypot(bx, bz) || 1e-9;
    ax /= la;
    az /= la;
    bx /= lb;
    bz /= lb;
    // 相邻两段的法线（各取左手侧），求平均后按夹角放大 —— 保证偏移后边线等距
    const n1x = -az;
    const n1z = ax;
    const n2x = -bz;
    const n2z = bx;
    let mx = n1x + n2x;
    let mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-5) {
      mx = n1x;
      mz = n1z;
    } else {
      mx /= ml;
      mz /= ml;
    }
    const cos = mx * n1x + mz * n1z;
    // 夹角太尖时不再继续放大，否则尖角会甩出一根长刺
    const k = 1 / Math.max(0.42, cos);
    out[i] = [mx * k, mz * k];
  }
  // 定向：拿第一个顶点试探一下「沿法线走一小步」落在环内还是环外
  const eps = Math.max(1e-4, ringPerimeter(ring) * 2e-4);
  const p = ring[0];
  const m = out[0];
  const inside = pointInPolygon(p[0] + m[0] * eps, p[1] + m[1] * eps, ring);
  if (inside !== wantInside) {
    for (const v of out) {
      v[0] = -v[0];
      v[1] = -v[1];
    }
  }
  return out;
}

/** 沿斜接法线把环整体偏移（正数 = 朝板内） */
export function offsetRing(ring, dist, miters) {
  return ring.map((p, i) => [p[0] + miters[i][0] * dist, p[1] + miters[i][1] * dist]);
}

/** SVG 用户坐标 → 世界坐标（x 右、z 下，与旧引擎同一套换算，俯视不镜像） */
export function toWorldRing(ring, cx, cy, s) {
  return ring.map((pt) => [(pt[0] - cx) * s, (pt[1] - cy) * s]);
}

/** 去重 + RDP 简化（返回新数组） */
export function simplifyRing(ring, eps) {
  let out = dedupeRing(ring, Math.max(1e-5, eps * 0.15));
  if (eps > 0 && out.length > 4) {
    const simp = rdp(out, eps, true);
    if (simp && simp.length >= 3) out = simp;
  }
  return out;
}

/**
 * 挤出带倒角的棱柱：顶面落在 y=0，板体向下。
 *
 * bevelOffset = -bevel 让「最宽处」等于传入的轮廓（倒角向内收），
 * 否则相邻板块的倒角会互相咬进去，缝就没了。
 */
export function plateGeometry(outer, holes, depth, bevel) {
  const shape = new THREE.Shape();
  outer.forEach((p, i) => (i === 0 ? shape.moveTo(p[0], p[1]) : shape.lineTo(p[0], p[1])));
  shape.closePath();
  for (const h of holes || []) {
    if (!h || h.length < 3) continue;
    const path = new THREE.Path();
    h.forEach((p, i) => (i === 0 ? path.moveTo(p[0], p[1]) : path.lineTo(p[0], p[1])));
    path.closePath();
    shape.holes.push(path);
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 2,
    steps: 1,
    curveSegments: 1,
  });
  // 挤出方向是 +z；转到「向下」后形状的 y 变成世界 z（俯视不镜像）
  geo.rotateX(Math.PI / 2);
  geo.computeBoundingBox();
  geo.translate(0, -geo.boundingBox.max.y, 0);
  return geo;
}

/**
 * 沿轮廓的发光带。
 * @param {Array<{ring:Array<[number,number]>, miters:Array<[number,number]>}>} rings
 * @param {{inner:number, outer:number, y:number}} opt inner = 向板内宽度，outer = 向外溢出
 */
export function ribbonGeometry(rings, { inner, outer, y }) {
  const pos = [];
  const uv = [];
  const idx = [];
  for (const { ring, miters } of rings) {
    const n = ring.length;
    if (n < 3) continue;
    const per = ringPerimeter(ring) || 1;
    const base = pos.length / 3;
    let acc = 0;
    // 多补一个与起点重合的顶点（u=1），否则闭合处 u 会从 ~1 跳回 0，流光/生长会出现一道缝
    for (let i = 0; i <= n; i += 1) {
      const j = i % n;
      const p = ring[j];
      const m = miters[j];
      if (i > 0) {
        const q = ring[(i - 1) % n];
        acc += Math.hypot(p[0] - q[0], p[1] - q[1]);
      }
      const u = i === n ? 1 : acc / per;
      pos.push(p[0] - m[0] * outer, y, p[1] - m[1] * outer);
      uv.push(u, 0);
      pos.push(p[0] + m[0] * inner, y, p[1] + m[1] * inner);
      uv.push(u, 1);
    }
    for (let i = 0; i < n; i += 1) {
      const a = base + i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

/** 一组多边形的包围盒（世界坐标） */
export function polysBounds(polys) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const poly of polys) {
    for (const p of poly.outer) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
  }
  if (!Number.isFinite(minX)) return { minX: -1, maxX: 1, minZ: -1, maxZ: 1, w: 2, d: 2, cx: 0, cz: 0 };
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    w: maxX - minX,
    d: maxZ - minZ,
    cx: (minX + maxX) / 2,
    cz: (minZ + maxZ) / 2,
  };
}
