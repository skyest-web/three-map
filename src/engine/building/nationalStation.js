/**
 * nationalStation.js —— 国网变电所（参考 dqwj-command/supply-demand.html 的 buildNational）
 *
 * 为什么走 custom：锥形格构塔逐层收分、三层横担、绝缘子串和双光环用零件表拼不划算，
 * 参考页本身也是独立构造器。尺寸全部按 kit.r 归一，底座落在 y≈0，方便和普通建筑混排。
 */
import * as THREE from "three";

const TAU = Math.PI * 2;

/** 国网金：塔身线框 / 光柱 / 刻度环统一用这一组暖色 */
const GOLD = 0xe8b45a;
const GOLD_LIGHT = 0xffd98c;

export function buildNationalStation(kit) {
  const { r, group } = kit;
  const padTop = r * 0.2;

  // 1) 六边深色基台 + 金色刻度环（对应参考页 pad / baseRing / disc）
  const pad = new THREE.Mesh(
    kit.trackGeo(new THREE.CylinderGeometry(r * 0.92, r * 1.0, r * 0.2, 6)),
    kit.solid(0x0a1828, 0x1a2a18, 0.55, 0.45, 0.65),
  );
  pad.position.y = r * 0.1;
  group.add(pad);

  const baseRing = kit.ring(r * 1.02, r * 0.012, 0.66, GOLD);
  baseRing.position.y = padTop + 0.001;
  group.add(baseRing);

  const baseDisc = kit.disc(r * 1.28, 0.05, GOLD);
  baseDisc.position.y = padTop + 0.001;
  group.add(baseDisc);

  // 2) 地面同心虚线环：参考页一圈圈刻度用短线段拼，避免实心环糊成一块
  for (const [rad, opacity] of [[1.06, 0.42], [1.28, 0.26], [1.5, 0.16]]) {
    const pts = [];
    const segments = 48;
    for (let i = 0; i < segments; i += 2) {
      const a0 = (i / segments) * TAU;
      const a1 = ((i + 1) / segments) * TAU;
      pts.push(new THREE.Vector3(Math.cos(a0) * r * rad, 0, Math.sin(a0) * r * rad));
      pts.push(new THREE.Vector3(Math.cos(a1) * r * rad, 0, Math.sin(a1) * r * rad));
    }
    const ring = kit.lineMesh(pts, opacity, GOLD);
    ring.position.y = padTop + 0.002;
    group.add(ring);
  }

  // 3) 锥形格构塔：6 层收分 + 交叉斜撑（对应参考页 frame）
  const levels = [0, 0.3, 0.6, 0.9, 1.14, 1.4].map((v) => v * r);
  const baseX = r * 0.38;
  const baseZ = r * 0.28;
  const topX = r * 0.11;
  const topZ = r * 0.08;
  const cornerAt = (li, ci) => {
    const t = levels[li] / (r * 1.4);
    const x = baseX + (topX - baseX) * t;
    const z = baseZ + (topZ - baseZ) * t;
    const sx = ci === 0 || ci === 3 ? -1 : 1;
    const sz = ci < 2 ? -1 : 1;
    return new THREE.Vector3(x * sx, levels[li], z * sz);
  };
  const framePts = [];
  for (let li = 0; li < levels.length; li++) {
    const cs = [0, 1, 2, 3].map((ci) => cornerAt(li, ci));
    for (let ci = 0; ci < 4; ci++) {
      const next = (ci + 1) % 4;
      framePts.push(cs[ci], cs[next]);
      if (li < levels.length - 1) {
        const up = cornerAt(li + 1, ci);
        const upNext = cornerAt(li + 1, next);
        framePts.push(cs[ci], up);
        framePts.push(cs[ci], upNext);
        framePts.push(cs[next], up);
      }
    }
  }
  // 3 层横担 + 斜撑
  for (const [yf, wf] of [[1.02, 0.82], [1.18, 0.74], [1.34, 0.66]]) {
    const y = yf * r;
    const w = wf * r;
    framePts.push(new THREE.Vector3(-w, y, 0), new THREE.Vector3(w, y, 0));
    framePts.push(new THREE.Vector3(0, y + r * 0.13, 0), new THREE.Vector3(-w, y, 0));
    framePts.push(new THREE.Vector3(0, y + r * 0.13, 0), new THREE.Vector3(w, y, 0));
  }
  const frame = kit.lineMesh(framePts, 0.72, GOLD);
  frame.position.y = padTop;
  group.add(frame);

  // 4) 绝缘子串（横担两端）
  const ceramic = kit.solid(0xe6f6ff, 0x2a4f7e, 0.2, 0.35, 0.2);
  const stemGeo = kit.trackGeo(new THREE.CylinderGeometry(r * 0.018, r * 0.024, r * 0.22, 6));
  const discGeo = kit.trackGeo(new THREE.CylinderGeometry(r * 0.045, r * 0.045, r * 0.012, 8));
  for (const [yf, wf] of [[1.02, 0.82], [1.18, 0.74], [1.34, 0.66]]) {
    for (const sx of [-1, 1]) {
      const x = sx * wf * r;
      const y = padTop + yf * r;
      const stem = new THREE.Mesh(stemGeo, ceramic);
      stem.position.set(x, y - r * 0.11, 0);
      group.add(stem);
      for (let k = 0; k < 3; k++) {
        const d = new THREE.Mesh(discGeo, ceramic);
        d.position.set(x, y - r * 0.04 - k * r * 0.055, 0);
        group.add(d);
      }
    }
  }

  // 5) 光柱 + 双光环 + 航空灯（对应参考页 beam / halo / beacon）
  const beamH = r * 2.8;
  const beam = kit.beam(r * 0.05, r * 0.28, beamH, 0.16, 0.12, GOLD);
  beam.position.y = padTop + beamH / 2;
  group.add(beam);

  const halo1 = kit.ring(r * 0.86, r * 0.008, 0.6, GOLD_LIGHT);
  halo1.position.y = padTop + r * 0.85;
  group.add(halo1);

  const halo2 = kit.ring(r * 1.16, r * 0.006, 0.22, GOLD_LIGHT);
  halo2.position.y = padTop + r * 0.7;
  group.add(halo2);

  const beacon = kit.blinker(r * 0.07, 0xffe0ac, 1);
  beacon.position.y = padTop + r * 1.5;
  group.add(beacon);

  const beamMat = beam.material;

  return {
    update(t) {
      const time = t || 0;
      if (beamMat && beamMat.uniforms) {
        if (beamMat.uniforms.uTime) beamMat.uniforms.uTime.value = time;
        if (beamMat.uniforms.uOpacity) {
          beamMat.uniforms.uOpacity.value = 0.14 + 0.04 * Math.sin(time * 1.8);
        }
      }
      // 光环只做轻微呼吸/反向旋转，不碰透明度，避免和选中提亮打架
      const k = 1 + 0.03 * Math.sin(time * 1.6);
      halo1.scale.set(k, 1, k);
      const k2 = 1 + 0.05 * Math.sin(time * 1.1 + 1);
      halo2.scale.set(k2, 1, k2);
      halo1.rotation.y = time * 0.22;
      halo2.rotation.y = -time * 0.16;
    },
  };
}
