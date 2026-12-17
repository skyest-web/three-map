/**
 * newmap/world/markers.js —— 标记图层：每个区块一根光柱 + 底环 + 顶珠
 *
 * 标记是「地图上的可交互锚点」，不承担业务数据：
 *   - 悬停标记 → 联动高亮它所在的区块；
 *   - 点击标记 → 聚焦该区块（镜头飞过去）；
 *   - 图层关闭 → 光柱缩回、淡出（不是硬切）。
 *
 * 标记组挂在 terrain.root 下，所以换图时的缩放平移（下钻过渡）它跟着走。
 */

import * as THREE from "three";

import { CFG } from "../config.js";
import { createSpring } from "../core/tween.js";
import { BEAM_FRAG, BEAM_VERT } from "./shaders.js";

const K = CFG.marker;

export function createMarkers(terrain) {
  const group = new THREE.Group();
  group.name = "newmap-markers";

  const beamGeoUnit = new THREE.CylinderGeometry(0.25, 1, 1, 12, 1, true);
  beamGeoUnit.translate(0, 0.5, 0); // 柱脚落在 y=0
  const ringGeo = new THREE.RingGeometry(0.78, 1, 44);
  ringGeo.rotateX(-Math.PI / 2);
  const gemGeo = new THREE.OctahedronGeometry(1, 0);
  const hitGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false);
  hitGeo.translate(0, 0.5, 0);

  const colorBase = new THREE.Color(CFG.palette.marker);
  const colorHot = new THREE.Color(CFG.palette.markerHot);

  const list = [];
  const hitProxies = [];
  const materials = [];

  terrain.districts.forEach((d, index) => {
    const height = THREE.MathUtils.clamp(d.radius * K.heightK, K.heightMin, K.heightMax);
    const g = new THREE.Group();
    g.position.set(d.center[0], 0, d.center[1]);
    g.name = `marker:${d.id}`;

    const beamMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uColor: { value: colorBase.clone() },
      },
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(beamGeoUnit, beamMat);
    beam.scale.set(K.radius, height, K.radius);
    beam.renderOrder = 6;
    g.add(beam);

    const ringMat = new THREE.MeshBasicMaterial({
      color: colorBase.clone(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.03;
    ring.renderOrder = 6;
    g.add(ring);

    const gemMat = new THREE.MeshBasicMaterial({
      color: colorBase.clone(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const gem = new THREE.Mesh(gemGeo, gemMat);
    gem.position.y = height + 0.12;
    gem.scale.setScalar(K.radius * 1.5);
    gem.renderOrder = 7;
    g.add(gem);

    // 拾取代理：比光柱粗一圈，否则细光柱根本点不中
    const hit = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
    hit.scale.set(K.hitRadius, height + 0.3, K.hitRadius);
    hit.userData.pickId = d.id;
    hit.userData.pickKind = "marker";
    hit.visible = false;
    g.add(hit);
    hitProxies.push(hit);

    materials.push(beamMat, ringMat, gemMat);
    group.add(g);

    list.push({
      id: d.id,
      index,
      item: d.item,
      group: g,
      beam,
      ring,
      gem,
      beamMat,
      ringMat,
      gemMat,
      height,
      phase: (index * 0.37) % 1,
      appearAt: 0.42 + d.item.delay * 0.8,
      sVis: createSpring(0, { stiffness: 120, damping: 17 }),
      sHover: createSpring(0, CFG.motion.spring),
      sSel: createSpring(0, CFG.motion.spring),
      vis: 0,
    });
  });

  let visible = true;
  let timer = 0;
  let entering = true;

  return {
    group,
    hitProxies,
    list,

    /** 重新开始入场（换图后调用）：标记等板块先长出来再出现 */
    enter() {
      timer = 0;
      entering = true;
      for (const m of list) m.sVis.snap(0);
    },

    setVisible(on) {
      visible = !!on;
    },

    setHover(id) {
      for (const m of list) m.sHover.target = m.id === id ? 1 : 0;
    },

    setSelected(id) {
      for (const m of list) m.sSel.target = m.id === id ? 1 : 0;
    },

    /** 标记是否已经「立起来」（决定拾取代理要不要参与射线） */
    isPickable() {
      return visible && list.some((m) => m.vis > 0.5);
    },

    update(dt, elapsed) {
      timer += dt;
      for (const m of list) {
        m.sVis.target = visible && (!entering || timer > m.appearAt) ? 1 : 0;
        const v = m.sVis.step(dt);
        const h = m.sHover.step(dt);
        const s = m.sSel.step(dt);
        m.vis = v;

        const hot = Math.max(h, s);
        const scale = Math.max(0.001, v * (1 + 0.2 * h + 0.14 * s));
        m.group.scale.setScalar(scale);
        // 跟着板块一起抬升
        m.group.position.y = m.item.lift;
        // 板块被压暗时标记也跟着退到背景
        const dim = m.item.sDim.x;

        const op = v * (0.6 + 0.4 * hot) * (1 - 0.78 * dim);
        m.beamMat.uniforms.uTime.value = elapsed + m.phase * 3;
        m.beamMat.uniforms.uOpacity.value = op;
        m.beamMat.uniforms.uColor.value.copy(colorBase).lerp(colorHot, hot);
        m.beam.scale.set(K.radius * (1 + 0.25 * hot), m.height * (1 + 0.18 * hot), K.radius * (1 + 0.25 * hot));

        // 底环：像雷达一样一圈圈向外扩
        const ping = (elapsed * 0.55 + m.phase) % 1;
        const rs = K.radius * 3.2 * (1 + ping * (1.2 + hot * 0.8));
        m.ring.scale.set(rs, 1, rs);
        m.ringMat.opacity = (1 - ping) * op * 0.85;
        m.ringMat.color.copy(colorBase).lerp(colorHot, hot);

        m.gem.rotation.y = elapsed * 1.3 + m.phase * 6;
        m.gem.scale.setScalar(K.radius * (1.2 + 0.6 * hot));
        m.gemMat.opacity = op;
        m.gemMat.color.copy(colorBase).lerp(colorHot, hot);
      }
      if (entering && timer > 1.6) entering = false;
    },

    dispose() {
      if (group.parent) group.parent.remove(group);
      for (const m of materials) m.dispose();
      beamGeoUnit.dispose();
      ringGeo.dispose();
      gemGeo.dispose();
      hitGeo.dispose();
      group.clear();
      list.length = 0;
      hitProxies.length = 0;
    },
  };
}
