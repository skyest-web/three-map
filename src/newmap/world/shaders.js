/**
 * newmap/world/shaders.js —— 全部 GLSL（顶面 / 侧壁 / 发光带 / 环境 / 标记）
 *
 * 统一约定：
 *   - 颜色 uniform 一律传 THREE.Color（已转线性空间），合成链末尾统一做 sRGB 输出；
 *   - 板块类着色器用「物体空间坐标」而不是世界坐标：区块只会整体上下抬升，
 *     物体空间 = 地图根节点局部空间，指针光斑 / 涟漪坐标由上层换算后传入，
 *     这样换图时的缩放平移（下钻过渡）不会让纹理和光斑错位；
 *   - 状态量统一是 0~1 的 uHover / uSelect / uDim / uFade，由弹簧推进，
 *     着色器里不做任何时间判断（除流光与涟漪）。
 *
 * ⚠ 一条踩过的坑：GLSL 的 pow(x, y) 在 x 为负时是未定义行为（多数驱动返回 NaN），
 * 而泛光会把一个 NaN 像素糊成整屏黑。这里所有「平方」都写成 x*x，
 * 所有 pow 的底数都先夹到非负。
 */

/** 值噪声 + fbm：顶面等高线与明暗起伏都用它 */
const NOISE = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm(vec2 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return s;
}
`;

// ── 顶面 ────────────────────────────────────────────────────
export const TOP_VERT = /* glsl */ `
varying vec3 vPos;
void main() {
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const TOP_FRAG = /* glsl */ `
uniform float uTime;
uniform float uSeed;
uniform float uHover;
uniform float uSelect;
uniform float uDim;
uniform float uFade;
uniform vec3 uBase;
uniform vec3 uAccent;
uniform vec3 uBg;
uniform vec2 uPointer;
uniform vec3 uRipple;      // x, z, 起始时间
uniform float uRippleAmp;
// ── 真实卫星底纹（大庆）──
// 纹理按 NoColorSpace 上传，采样出来是「显示空间」的值：
// 亮度调制沿用旧引擎 texgen 里标定好的那套 gain / bias；
// 混色时用 ph*ph 近似转线性（不用 pow，避免负底数出 NaN）。
uniform sampler2D uPhoto;
uniform float uPhotoMix;    // 0 = 未解码 / 解码失败，1 = 已叠上
uniform float uPhotoGain;
uniform float uPhotoBias;
uniform float uPhotoReveal; // 悬停 / 选中时混入真实影像色的比例
uniform float uPhotoBoost;
uniform vec2 uPhotoClamp;   // 增益上下限
uniform vec4 uPhotoRect;    // minX, minZ, 1/w, 1/d（物体空间 xz → uv）
varying vec3 vPos;
${NOISE}
void main() {
  vec2 p = vPos.xz;

  // 大尺度明暗起伏：让整块板不是一张死色
  float relief = fbm(p * 0.17 + uSeed);
  vec3 col = uBase * (0.70 + 0.62 * relief);

  // 卫星肌理：只借亮度起伏（农田条带 / 泡沼 / 路网），不借颜色，
  // 区块色相与「近黑 + 荧光边」的调子因此都保留
  vec2 puv = clamp((p - uPhotoRect.xy) * uPhotoRect.zw, 0.0, 1.0);
  vec3 ph = texture2D(uPhoto, puv).rgb;
  float lp = dot(ph, vec3(0.299, 0.587, 0.114));
  float pgain = clamp(1.0 + (lp - uPhotoBias) * uPhotoGain, uPhotoClamp.x, uPhotoClamp.y);
  col *= mix(1.0, pgain, uPhotoMix);

  // 等高线：噪声取等值线，线宽用 fwidth 抗锯齿，缩放时不会闪烁
  float n = fbm(p * 0.46 + uSeed * 1.7);
  float c = abs(fract(n * 9.0) - 0.5);
  float w = fwidth(n * 9.0) * 1.2 + 0.012;
  float contour = 1.0 - smoothstep(0.0, w, c);
  col += uAccent * contour * (0.05 + 0.20 * uHover + 0.16 * uSelect);

  // 细点阵：给大面积区域一点「测绘感」
  vec2 q = fract(p * 2.6) - 0.5;
  float dots = 1.0 - smoothstep(0.035, 0.075, length(q));
  col += uAccent * dots * 0.045;

  // 悬停 / 选中：把真实影像的颜色混进来（已经转成蓝灰，不会把板块拉回绿色）
  vec3 phLin = ph * ph;
  float reveal = clamp(uPhotoReveal * uPhotoMix * (0.55 * uHover + 0.75 * uSelect), 0.0, 1.0);
  col = mix(col, phLin * uPhotoBoost, reveal);

  // 悬停：光标处的聚光 + 一道缓慢扫过的斜向光带
  float d = distance(p, uPointer);
  col += uAccent * uHover * (0.34 * exp(-d * d * 0.85) + 0.05);
  float sweep = fract(uTime * 0.32 + uSeed);
  float along = (p.x + p.y) * 0.7071;
  float sx = (along * 0.16 + 2.4) - sweep * 4.8;
  float band = exp(-sx * sx * 1.6);
  col += uAccent * band * uHover * 0.32;

  // 选中：整体染色 + 呼吸（染色量压低，否则过泛光后会发白）
  float pulse = 0.5 + 0.5 * sin(uTime * 3.1);
  col = mix(col, col * 0.70 + uAccent * 0.16, uSelect * (0.72 + 0.28 * pulse));

  // 点击涟漪：以命中点为圆心向外扩散的一圈亮环
  float rt = uTime - uRipple.z;
  if (rt > 0.0 && rt < 1.6) {
    float k = 1.0 - rt / 1.6;
    float dr = distance(p, uRipple.xy);
    float r1 = dr - rt * 3.2;
    float r2 = dr - rt * 1.7;
    float ring = exp(-r1 * r1 * 16.0);
    float ring2 = exp(-r2 * r2 * 22.0);
    col += uAccent * (ring * 1.25 + ring2 * 0.6) * k * k * uRippleAmp;
  }

  // 压暗：先去饱和再压亮度（比直接乘黑更像「退到背景」）
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(l) * 0.5, uDim * 0.85);
  col *= 1.0 - uDim * 0.35;

  // 入场 / 退场：从背景色里浮出来
  col = mix(col, uBg, uFade);

  gl_FragColor = vec4(col, 1.0);
}
`;

// ── 侧壁 ────────────────────────────────────────────────────
export const SIDE_VERT = /* glsl */ `
varying vec3 vPos;
varying vec3 vN;
void main() {
  vPos = position;
  vN = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const SIDE_FRAG = /* glsl */ `
uniform float uTop;
uniform float uBottom;
uniform float uTime;
uniform float uHover;
uniform float uSelect;
uniform float uDim;
uniform float uFade;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uTopC;
uniform vec3 uAccent;
uniform vec3 uBg;
varying vec3 vPos;
varying vec3 vN;
void main() {
  float h = clamp((vPos.y - uBottom) / max(uTop - uBottom, 0.001), 0.0, 1.0);

  // 三段岩层渐变
  vec3 col = mix(uDeep, uMid, smoothstep(0.05, 0.60, h));
  col = mix(col, uTopC, smoothstep(0.62, 0.98, h));

  // 水平层理
  float strata = smoothstep(0.34, 0.50, fract(h * 12.0 + 0.15));
  col += vec3(0.0, 0.030, 0.070) * strata * 0.40;

  // 斜向矿脉：悬停 / 选中时变亮，像有能量顺着岩壁往上走
  float vein = pow(0.5 + 0.5 * sin((vPos.x * 1.3 + vPos.z * 0.8) * 5.2), 6.0);
  col += uAccent * vein * (0.08 + (1.0 - h) * 0.30) * (0.45 + uHover * 1.3 + uSelect * 1.1);

  // 板底亮边：勾出厚度
  float base = 1.0 - smoothstep(0.0, 0.16, h);
  col += uAccent * base * (0.42 + 0.3 * uHover);

  // 自下而上的扫描光带
  float scan = smoothstep(0.93, 1.0, fract(h * 0.5 - uTime * 0.045));
  col += uAccent * scan * 0.30;

  // 倒角高光：法线朝上的那一圈就是倒角，给它一条亮线
  float chamfer = smoothstep(0.20, 0.75, vN.y);
  col += uAccent * chamfer * (0.42 + 0.55 * uHover + 0.55 * uSelect);

  col *= 1.0 - uDim * 0.62;
  col = mix(col, uBg, uFade);

  gl_FragColor = vec4(col, 1.0);
}
`;

// ── 轮廓发光带 ──────────────────────────────────────────────
export const RIBBON_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const RIBBON_FRAG = /* glsl */ `
uniform float uTime;
uniform float uHover;
uniform float uSelect;
uniform float uDim;
uniform float uFade;
uniform float uReveal;   // 0→1.05：描边沿周长「长出来」
uniform float uRepeat;   // 流光脉冲个数
uniform float uCore;     // 亮线宽度（v 方向 0~1）
uniform float uPhase;
uniform vec3 uAccent;
varying vec2 vUv;
void main() {
  float v = vUv.y;

  // 亮线：贴着板边的一小段
  float core = 1.0 - smoothstep(uCore * 0.45, uCore, v);
  // 柔光：从板边向内衰减（用乘法而不是 pow —— 插值出来的 v 可能略大于 1，pow 负底会出 NaN）
  float g = max(0.0, 1.0 - v);
  float glow = g * g * g;
  // 流光：沿周长跑动的亮段
  float flow = smoothstep(0.72, 1.0, fract(vUv.x * uRepeat - uTime * 0.16 + uPhase));
  // 生长：uReveal 之前的一段不可见
  float grown = 1.0 - smoothstep(uReveal - 0.05, uReveal, vUv.x);

  float a = core * (0.62 + 0.55 * uHover + 0.55 * uSelect)
          + glow * (0.09 + 0.42 * uHover + 0.48 * uSelect)
          + flow * (glow * 0.55 + core * 0.35) * (0.30 + 0.9 * uHover + 0.9 * uSelect);

  a *= grown * (1.0 - uDim * 0.78) * (1.0 - uFade);
  gl_FragColor = vec4(uAccent, a);
}
`;

// ── 环境：地面网格 ──────────────────────────────────────────
// 网格平面是绕 X 轴转过 90° 的 PlaneGeometry，物体空间的 z 恒为 0，
// 所以这里必须取世界坐标，否则只会画出沿 x 的一条线。
export const GRID_VERT = /* glsl */ `
varying vec3 vPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const GRID_FRAG = /* glsl */ `
uniform float uTime;
uniform float uRadius;
uniform float uOpacity;
uniform vec3 uColor;
varying vec3 vPos;
float gridLine(vec2 p, float cell) {
  vec2 g = abs(fract(p / cell - 0.5) - 0.5) / fwidth(p / cell);
  return 1.0 - min(min(g.x, g.y), 1.0);
}
void main() {
  vec2 p = vPos.xz;
  float r = length(p);
  float fine = gridLine(p, 1.0);
  float coarse = gridLine(p, 5.0);
  float line = fine * 0.28 + coarse * 0.72;

  // 径向淡出：中心亮、远处融进背景
  float fade = 1.0 - smoothstep(uRadius * 0.18, uRadius, r);

  // 从地图中心向外扩散的脉冲环
  float head = mod(uTime * 5.0, uRadius * 1.15);
  float rr = r - head;
  float ring = exp(-rr * rr * 0.35) * (1.0 - smoothstep(uRadius * 0.6, uRadius, head));

  float a = (line * 0.42 + ring * 0.20) * fade * uOpacity;
  gl_FragColor = vec4(uColor, a);
}
`;

// ── 环境：星点 ──────────────────────────────────────────────
export const STAR_VERT = /* glsl */ `
attribute float aPhase;
attribute float aSize;
uniform float uTime;
uniform float uScale;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  vAlpha = 0.45 + 0.55 * sin(uTime * 1.1 + aPhase * 6.2831853);
  gl_PointSize = aSize * uScale;
}
`;

export const STAR_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = (1.0 - smoothstep(0.05, 0.5, d)) * vAlpha * uOpacity;
  gl_FragColor = vec4(uColor, a);
}
`;

// ── 标记：光柱 ──────────────────────────────────────────────
export const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const BEAM_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  float h = clamp(vUv.y, 0.0, 1.0);         // 0 = 柱脚，1 = 柱顶
  float body = pow(1.0 - h, 1.45);
  float flow = smoothstep(0.55, 1.0, fract(h * 2.2 - uTime * 0.55));
  float a = (body * 0.85 + flow * 0.40 * (1.0 - h)) * uOpacity;
  gl_FragColor = vec4(uColor, a);
}
`;
