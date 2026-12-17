// 二维几何工具（纯函数，不依赖 three）
// 坐标约定：与 SVG 一致（x 向右、y/z 向下），不镜像。
// 供 terrain / texgen 复用：包围盒、面积、质心、点在多边形内、内部点、
// 折线简化（rdp）、平滑（chaikin）、采样等。

export const EPS = 1e-6;

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a || EPS), 0, 1);
  return t * t * (3 - 2 * t);
}

// 确定性伪随机（同一 seed 每次一致）
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 1831565813) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- 包围盒 / 面积 / 质心 ----------
export function bboxOf(points) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const x = points[i][0];
    const y = points[i][1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (!isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0, w: 0, h: 0, cx: 0, cy: 0 };
  return {
    minX,
    minY,
    maxX,
    maxY,
    w: maxX - minX,
    h: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

// 有符号面积（逆时针为正，坐标系 y 向下时符号相反，取绝对值即可）
export function polygonArea(points) {
  let s = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export function ringArea(points) {
  return Math.abs(polygonArea(points));
}

// 多边形（含孔洞）面积：外轮廓 - 孔洞
export function polygonsArea(polygons) {
  let total = 0;
  for (const poly of polygons || []) {
    if (!poly || !poly.outer || poly.outer.length < 3) continue;
    total += ringArea(poly.outer);
    for (const hole of poly.holes || []) {
      if (hole && hole.length >= 3) total -= ringArea(hole);
    }
  }
  return total;
}

export function polygonBounds(polygons) {
  const all = [];
  for (const poly of polygons || []) {
    if (poly && poly.outer) all.push(...poly.outer);
  }
  return bboxOf(all);
}

export function centroid(points) {
  let a = 0;
  let cx = 0;
  let cy = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const q = points[(i + 1) % n];
    const f = p[0] * q[1] - q[0] * p[1];
    a += f;
    cx += (p[0] + q[0]) * f;
    cy += (p[1] + q[1]) * f;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-9) {
    let sx = 0;
    let sy = 0;
    for (const p of points) {
      sx += p[0];
      sy += p[1];
    }
    return [sx / (n || 1), sy / (n || 1)];
  }
  return [cx / (6 * a), cy / (6 * a)];
}

// ---------- 点 / 距离 ----------
export function pointInPolygon(x, y, poly) {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

// polygons: [{outer, holes}]；孔洞内视为外部
export function pointInPolygons(x, y, polygons) {
  for (const poly of polygons || []) {
    if (!poly || !poly.outer || poly.outer.length < 3) continue;
    if (!pointInPolygon(x, y, poly.outer)) continue;
    let inHole = false;
    for (const hole of poly.holes || []) {
      if (hole && hole.length >= 3 && pointInPolygon(x, y, hole)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

export function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  const x = ax + t * dx;
  const y = ay + t * dy;
  return Math.hypot(px - x, py - y);
}

export function distToPolygonEdge(x, y, poly) {
  let d = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const dd = distToSegment(x, y, a[0], a[1], b[0], b[1]);
    if (dd < d) d = dd;
  }
  return d;
}

export function ringPerimeter(points) {
  let len = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    len += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return len;
}

// 多边形内部离边界最远的点（网格 + 局部细化），用作标签/相机锚点
export function interiorPoint(poly, precision = 0.35) {
  const bb = bboxOf(poly);
  const step0 = Math.max(bb.w, bb.h) / 22 || 1;
  let best = [bb.cx, bb.cy];
  let bestD = -1;
  for (let y = bb.minY; y <= bb.maxY; y += step0) {
    for (let x = bb.minX; x <= bb.maxX; x += step0) {
      if (!pointInPolygon(x, y, poly)) continue;
      const d = distToPolygonEdge(x, y, poly);
      if (d > bestD) {
        bestD = d;
        best = [x, y];
      }
    }
  }
  let step = step0;
  for (let it = 0; it < 3; it++) {
    step *= 0.42;
    const bx = best[0];
    const by = best[1];
    for (let y = by - step * 4; y <= by + step * 4; y += step) {
      for (let x = bx - step * 4; x <= bx + step * 4; x += step) {
        if (!pointInPolygon(x, y, poly)) continue;
        const d = distToPolygonEdge(x, y, poly);
        if (d > bestD) {
          bestD = d;
          best = [x, y];
        }
      }
    }
  }
  return { point: best, clearance: Math.max(0, bestD) };
}

// 多岛多边形的内部点：取面积最大的那个岛
export function polygonsInteriorPoint(polygons) {
  let best = null;
  let bestArea = -1;
  for (const poly of polygons || []) {
    if (!poly || !poly.outer || poly.outer.length < 3) continue;
    const a = ringArea(poly.outer);
    if (a > bestArea) {
      bestArea = a;
      best = poly;
    }
  }
  if (!best) return { point: [0, 0], clearance: 0 };
  return interiorPoint(best.outer);
}

// ---------- 折线处理 ----------
// Chaikin 角切平滑（closed=true 时保持闭合，首点不重复）
export function chaikin(points, iterations = 1, closed = true) {
  let pts = points;
  for (let it = 0; it < iterations; it++) {
    const out = [];
    const n = pts.length;
    const last = closed ? n : n - 1;
    if (n < 2) return pts;
    for (let i = 0; i < last; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    pts = out;
  }
  return pts;
}

// Ramer-Douglas-Peucker 简化，closed=true 时回到闭合环（首点不重复）
export function rdp(points, epsilon = 1, closed = true) {
  let pts = points;
  if (!pts || pts.length < 4) return pts ? pts.slice() : [];
  if (closed) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) pts = pts.slice(0, -1);
    if (pts.length < 4) return pts.slice();
    pts = pts.concat([pts[0]]);
  } else {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) pts = pts.slice(0, -1);
    if (pts.length < 3) return pts.slice();
  }
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const range = stack.pop();
    const a = range[0];
    const b = range[1];
    let maxD = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distToSegment(pts[i][0], pts[i][1], pts[a][0], pts[a][1], pts[b][0], pts[b][1]);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > epsilon && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  if (closed && out.length > 1) out.pop();
  return out;
}

// 去掉间距过小的相邻点（避免退化三角形）
export function dedupeRing(points, minDist = 1e-4) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = out.length ? out[out.length - 1] : null;
    if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) < minDist) continue;
    out.push(p);
  }
  if (out.length > 2) {
    const a = out[0];
    const b = out[out.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < minDist) out.pop();
  }
  return out;
}

export function isClockwise(points) {
  return polygonArea(points) < 0;
}

// 等比缩放一个环（以质心为中心），用于制作外扩的发光轮廓
export function scaleRing(points, k) {
  const c = centroid(points);
  return points.map((p) => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]);
}

// 环上等距采样（供点阵/粒子装饰用）
export function sampleRing(points, step) {
  const out = [];
  const n = points.length;
  if (n < 2) return out;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = Math.max(1, Math.floor(len / step));
    for (let j = 0; j < k; j++) {
      const t = j / k;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}
