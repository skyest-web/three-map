/**
 * 图标公共设施（kit）
 * ------------------------------------------------------------
 * 材质 / 共享几何 / canvas 纹理 / 发光件 / 线框等小工具，
 * 供 src/icons/*.js 每个图标文件复用；不包含任何具体图标。
 *
 * 约定（与 terrain.js 一致）：
 *   - 所有尺寸按 opts.r（世界单位）等比缩放，不写死案例里的米级尺寸；
 *   - 顶面/底座落在本地 y≈0，group 由调用方摆到地形顶面（通常 topY + 0.05）；
 *   - 发光件用 MeshBasicMaterial + AdditiveBlending + toneMapped:false，会被 bloom 拾取；
 *   - 纹理只用运行时 canvas 生成（无外部贴图/字体文件）。
 */
import * as THREE from "three";
import { statusColor } from "../util.js";

const TAU = Math.PI * 2;

const DEFAULT_R = { hub: 3.0, national: 5.0, control: 2.6, station: 2.4, secondary: 1.6, solar: 2.0, storage: 1.8 };
// 与场景基调一致的 mint / cyan 系
const DEFAULT_COLOR = { hub: 0x9effe6, national: 0xcfe9ff, control: 0xffcf7a, station: 0x7ff0d6, secondary: 0x74dcef, solar: 0x9ed8ff, storage: 0x9ed8ff };

function num(v, d) {
  return typeof v === "number" && isFinite(v) ? v : d;
}
function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}
function cssOf(color, alpha) {
  const c = color instanceof THREE.Color ? color : new THREE.Color(color);
  // Color 内部是线性值，转回 sRGB 用于 canvas 绘制
  const r = Math.round(255 * Math.min(1, Math.max(0, srgb(c.r))));
  const g = Math.round(255 * Math.min(1, Math.max(0, srgb(c.g))));
  const b = Math.round(255 * Math.min(1, Math.max(0, srgb(c.b))));
  return alpha === undefined ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}
function srgb(v) {
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

/* ------------------------------------------------------------------ *
 * 顶面坪贴图（站点坪 / 变压器符号 / 电压等级字）
 * 思路同案例 makeStationPadTexture(28667)：环形刻度 + 十字线 + 中心符号
 * ------------------------------------------------------------------ */
/**
 * @param {object} opts
 *   opts.color          主色（hex 数字 / css 字符串），默认 mint
 *   opts.voltage        电压等级文字，如 "35" / "110"（默认 "")
 *   opts.label          中心下方小字，默认 "kV"
 *   opts.size           canvas 边长，默认 384（≤512）
 *   opts.symbol         "hub" | "station" | "solar"，决定中心符号
 *   opts.ringOpacity    外环基础透明度，默认 0.6
 * @returns {THREE.CanvasTexture}
 */

/**
 * 画布文字（电压等级 / 单位小字）的字号：相对 pad 边长的比例（原始基准值）。
 * 只改字号比例，排版位置与绘制逻辑保持不变。
 */
const PAD_FONT = { voltage: 0.085, label: 0.048 };

/** 画布文字的额外分辨率倍数（跟随 --app-scale，2K / 4K 下不糊） */
let padTextScale = 1;
/** 仍然存活的 pad 纹理：缩放档位变化时统一重绘 */
const padTextures = new Set();

/** 当前画布文字分辨率倍数 */
export function getPadTextScale() {
  return padTextScale;
}

/**
 * 设置画布文字分辨率倍数并重绘所有存活纹理。
 * 由 newmap 层在 --app-scale 变化时调用（1 / 1.25 / 2）。
 */
export function setPadTextScale(scale) {
  const next = Number.isFinite(scale) && scale > 0 ? scale : 1;
  if (next === padTextScale) return;
  padTextScale = next;
  for (const rec of [...padTextures]) rec.redraw();
}

export function makeTechPadTexture(opts = {}) {
  const baseSize = clamp(Math.round(num(opts.size, 384)), 64, 512);
  const color = opts.color === undefined ? DEFAULT_COLOR.station : opts.color;
  const symbol = opts.symbol || "station";
  const ringOpacity = num(opts.ringOpacity, 0.6);
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d");
  let tex = null;

  function draw() {
    // 分辨率跟随缩放系数：文字与刻度在 2K / 4K 下保持清晰
    const size = clamp(Math.round(baseSize * padTextScale), 64, 1024);
    canvas.width = canvas.height = size;
    const C = size / 2;
    const R = size * 0.5;

  // 内圈暗底
  const base = g.createRadialGradient(C, C, R * 0.08, C, C, R);
  base.addColorStop(0, "rgba(4,20,18,0.55)");
  base.addColorStop(0.72, "rgba(4,18,16,0.28)");
  base.addColorStop(1, "rgba(3,16,14,0)");
  g.fillStyle = base;
  g.beginPath();
  g.arc(C, C, R * 0.98, 0, TAU);
  g.fill();

  // 同心刻度环
  g.strokeStyle = cssOf(color, ringOpacity);
  g.lineWidth = Math.max(1, size * 0.006);
  for (const f of [0.38, 0.58, 0.78, 0.9]) {
    g.beginPath();
    g.arc(C, C, R * f, 0, TAU);
    g.stroke();
  }
  // 外圈刻度齿
  g.strokeStyle = cssOf(color, ringOpacity * 0.42);
  g.lineWidth = Math.max(1, size * 0.0045);
  const ticks = 36;
  for (let i = 0; i < ticks; i++) {
    const a = (i / ticks) * TAU;
    const r0 = i % 3 === 0 ? R * 0.82 : R * 0.87;
    g.beginPath();
    g.moveTo(C + Math.cos(a) * r0, C + Math.sin(a) * r0);
    g.lineTo(C + Math.cos(a) * R * 0.92, C + Math.sin(a) * R * 0.92);
    g.stroke();
  }
  // 十字线
  g.strokeStyle = cssOf(color, ringOpacity * 0.3);
  g.lineWidth = Math.max(1, size * 0.0035);
  g.beginPath();
  g.moveTo(C - R * 0.78, C);
  g.lineTo(C + R * 0.78, C);
  g.moveTo(C, C - R * 0.78);
  g.lineTo(C, C + R * 0.78);
  g.stroke();

  // 中心符号（发光白 mint）
  const ink = cssOf(0xcffef2, 0.92);
  const accent = cssOf(color, 0.95);
  g.lineWidth = Math.max(1.5, size * 0.011);
  if (symbol === "hub") {
    // 六边形 + 内环（调度中心）
    g.strokeStyle = ink;
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + (i / 6) * TAU;
      const x = C + Math.cos(a) * R * 0.2;
      const y = C + Math.sin(a) * R * 0.2;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.stroke();
    g.strokeStyle = accent;
    g.beginPath();
    g.arc(C, C, R * 0.1, 0, TAU);
    g.stroke();
  } else if (symbol === "solar") {
    // 光伏：方框 + 斜线
    g.strokeStyle = ink;
    g.strokeRect(C - R * 0.19, C - R * 0.13, R * 0.38, R * 0.26);
    g.strokeStyle = accent;
    g.beginPath();
    for (let i = 1; i < 3; i++) {
      const x = C - R * 0.19 + (R * 0.38 * i) / 3;
      g.moveTo(x, C - R * 0.13);
      g.lineTo(x, C + R * 0.13);
    }
    g.moveTo(C - R * 0.19, C);
    g.lineTo(C + R * 0.19, C);
    g.stroke();
  } else {
    // 联合站：两台变压器符号（圆 + 折线）+ 母线
    g.strokeStyle = ink;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.arc(C + s * R * 0.14, C - R * 0.04, R * 0.085, 0, TAU);
      g.stroke();
      g.beginPath();
      g.arc(C + s * R * 0.14, C + R * 0.06, R * 0.085, 0, TAU);
      g.stroke();
    }
    g.strokeStyle = accent;
    g.beginPath();
    g.moveTo(C - R * 0.3, C - R * 0.17);
    g.lineTo(C + R * 0.3, C - R * 0.17);
    g.stroke();
  }

  // 电压等级字
  const voltage = opts.voltage === undefined || opts.voltage === null ? "" : String(opts.voltage);
  const label = opts.label === undefined ? "kV" : String(opts.label);
  if (voltage || label) {
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = cssOf(0xe8fff9, 0.88);
    if (voltage) {
      g.font = `600 ${Math.round(size * PAD_FONT.voltage)}px "Microsoft YaHei", sans-serif`;
      g.fillText(voltage, C, C + R * 0.4);
    }
    if (label) {
      g.fillStyle = cssOf(color, 0.7);
      g.font = `500 ${Math.round(size * PAD_FONT.label)}px "Microsoft YaHei", sans-serif`;
      g.fillText(label, C, C + R * 0.4 + size * (voltage ? 0.075 : 0.0));
    }
  }

    if (tex) tex.needsUpdate = true;
  }

  draw();

  tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.center.set(0.5, 0.5);
  tex.needsUpdate = true;

  const rec = { redraw: draw };
  padTextures.add(rec);
  tex.addEventListener?.("dispose", () => padTextures.delete(rec));
  return tex;
}

/* ------------------------------------------------------------------ *
 * 通用小件
 * ------------------------------------------------------------------ */
function beamMaterial(color, opacity, scan = 0.38) {
  // scan = 扫描线强度（0 = 稳定光柱，不再随时间闪烁；默认 0.38 保持原观感）
  const scanAmt = Math.max(0, Math.min(1, Number(scan) || 0));
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: color.clone() },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
      uScan: { value: scanAmt },
    },
    vertexShader: "varying vec2 vUv;\nvoid main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: [
      "uniform vec3 uColor; uniform float uOpacity; uniform float uTime; uniform float uScan;",
      "varying vec2 vUv;",
      "void main(){",
      "  float a = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.5, vUv.y);",
      "  float scan = (1.0 - uScan) + uScan * sin(vUv.y * 16.0 - uTime * 3.2);",
      "  gl_FragColor = vec4(uColor, a * uOpacity * scan);",
      "}",
    ].join("\n"),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function triCount(mesh) {
  const g = mesh.geometry;
  if (!g) return 0;
  const base = g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
  const inst = mesh.isInstancedMesh ? mesh.count : 1;
  return base * inst;
}

/**
 * 组件工厂内部上下文：统一登记可释放资源 + 单位换算
 */
function makeKit(r, color, seedRand) {
  const geos = [];
  const mats = [];
  const texs = [];
  const timed = []; // 需要 update 的材质（beam / 闪烁灯）
  const group = new THREE.Group();
  const glow = new THREE.Color(color);

  function trackGeo(g) {
    geos.push(g);
    return g;
  }
  function trackMat(m) {
    mats.push(m);
    return m;
  }
  function trackTex(t) {
    texs.push(t);
    return t;
  }

  // 发光圆环（平铺）
  function ring(rad, width, opacity, col) {
    const geo = trackGeo(new THREE.RingGeometry(Math.max(0.001, rad - width), rad, 32));
    geo.rotateX(-Math.PI / 2);
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: trackCol(col, glow),
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 2;
    return m;
  }
  // 发光圆盘
  function disc(rad, opacity, col, segments) {
    const geo = trackGeo(new THREE.CircleGeometry(rad, Math.max(6, segments || 24)));
    geo.rotateX(-Math.PI / 2);
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: trackCol(col, glow),
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 1;
    return m;
  }
  // 深色金属实体
  function solid(baseHex, emissiveHex, intensity, rough, metal) {
    return trackMat(
      new THREE.MeshStandardMaterial({
        color: baseHex,
        emissive: emissiveHex === undefined ? 0x0b3a31 : emissiveHex,
        emissiveIntensity: intensity === undefined ? 0.45 : intensity,
        roughness: rough === undefined ? 0.5 : rough,
        metalness: metal === undefined ? 0.55 : metal,
      })
    );
  }
  // 高亮自发光件（toneMapped:false，触发 bloom）
  function neon(col) {
    return trackMat(new THREE.MeshBasicMaterial({ color: trackCol(col, glow), toneMapped: false }));
  }
  // 轮廓线
  function lineMesh(points, opacity, col) {
    const geo = trackGeo(new THREE.BufferGeometry().setFromPoints(points));
    const mat = trackMat(
      new THREE.LineBasicMaterial({
        color: trackCol(col, glow),
        transparent: true,
        opacity,
        toneMapped: false,
      })
    );
    return new THREE.LineSegments(geo, mat);
  }
  // 线框边
  function edgesOf(geo, opacity, col) {
    const eg = trackGeo(new THREE.EdgesGeometry(geo));
    const mat = trackMat(
      new THREE.LineBasicMaterial({ color: trackCol(col, glow), transparent: true, opacity, toneMapped: false })
    );
    return new THREE.LineSegments(eg, mat);
  }
  // 光柱
  function beam(topR, botR, h, opacity, scan = 0.38, col) {
    const geo = trackGeo(new THREE.CylinderGeometry(topR, botR, h, 14, 1, true));
    // col 不传就沿用 kit 的状态色（历史行为）；配方里显式给了 accent.beam.color
    // 或配置里带了 color/selectColor 时，光柱必须能单独改色，所以留这个口子
    const mat = trackMat(beamMaterial(col === undefined ? glow : new THREE.Color(col), opacity, scan));
    timed.push(mat);
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 3;
    return m;
  }
  // 闪烁灯珠
  function blinker(rad, col, baseOpacity) {
    const geo = trackGeo(new THREE.SphereGeometry(rad, 8, 6));
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: trackCol(col, glow),
        transparent: true,
        opacity: baseOpacity === undefined ? 1 : baseOpacity,
        toneMapped: false,
      })
    );
    const m = new THREE.Mesh(geo, mat);
    timed.push({ mat, blink: true });
    return m;
  }
  return { group, r, glow, geos, mats, texs, timed, trackGeo, trackMat, trackTex, ring, disc, solid, neon, lineMesh, edgesOf, beam, blinker, rand: seedRand };
}

function trackCol(col, fallback) {
  if (col === undefined || col === null) return fallback.clone();
  return new THREE.Color(col);
}


export { TAU, DEFAULT_R, DEFAULT_COLOR, num, clamp, cssOf, srgb, beamMaterial, triCount, makeKit, trackCol };
