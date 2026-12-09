import * as THREE from './lib/three.module.js';
import { mergeGeometries } from './lib/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const BODY_Y = 0.62;

const LEG = {
  femur: 0.80, tibia: 0.78, tarsus: 0.40,
  hips: [[0.255, -0.015, 0.74], [0.295, -0.035, 0.36], [0.255, -0.055, -0.02]],
  feet: [[0.78, -0.62, 1.28], [0.98, -0.62, 0.34], [0.86, -0.62, -0.62]],
};

export function lumpy(geo, amt = 0.055, seed = 1) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 9.1 + seed) * Math.cos(y * 8.3 - seed * 1.7) * Math.sin(z * 10.7 + seed * 2.3) * 0.6 +
              Math.sin(x * 21.0 - seed) * Math.cos(z * 19.0 + seed) * 0.4;
    const s = 1 + n * amt;
    p.setXYZ(i, x * s, y * s, z * s);
  }
  geo.computeVertexNormals();
  return geo;
}
function cyl(r0, r1, h, seg = 8) {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg, 1, false);
  g.translate(0, h / 2, 0);
  return g;
}
function ellipsoid(r, sx, sy, sz, detail = 20, amt = 0.05, seed = 1) {
  const g = lumpy(new THREE.SphereGeometry(r, detail, Math.round(detail * 0.72)), amt, seed);
  g.scale(sx / r, sy / r, sz / r);
  return g;
}

/* two-bone IK for the rest pose: knee sits up and outward, like a real ant */
function restIK(hip, foot, L1, L2, side) {
  const dRaw = hip.distanceTo(foot);
  const d = Math.min(dRaw, (L1 + L2) * 0.995);
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const dir = foot.clone().sub(hip).normalize();
  const out = V(side * 0.45, 1.0, 0).normalize();
  const perp = out.clone().addScaledVector(dir, -out.dot(dir));
  if (perp.lengthSq() < 1e-6) perp.copy(UP);
  perp.normalize();
  return hip.clone().addScaledVector(dir, a).addScaledVector(perp, h);
}

export function buildAntAsset() {
  const defs = [];
  const add = (name, parent, pos, quat) => {
    defs.push({ name, parent, pos: pos.clone(), quat: (quat || new THREE.Quaternion()).clone() });
    return defs.length - 1;
  };

  const rootI = add('root', -1, V(0, 0, 0));
  const bodyI = add('body', rootI, V(0, BODY_Y, 0));
  const headI = add('head', bodyI, V(0, 0.03, 1.46));
  const gastI = add('gaster', bodyI, V(0, -0.01, -0.78));

  const legs = [];
  for (let pair = 0; pair < 3; pair++) {
    for (const side of [-1, 1]) {
      const hip = V(LEG.hips[pair][0] * side, LEG.hips[pair][1], LEG.hips[pair][2]);
      const foot = V(LEG.feet[pair][0] * side, LEG.feet[pair][1], LEG.feet[pair][2]);
      const knee = restIK(hip, foot, LEG.femur, LEG.tibia, side);
      const tipDir = V(side * 0.10, 0.01, 0.30).normalize();
      const ankle = foot.clone();
      const tip = ankle.clone().addScaledVector(tipDir, LEG.tarsus);
      const femI = add(`femur${pair}${side}`, bodyI, hip,
        new THREE.Quaternion().setFromUnitVectors(UP, knee.clone().sub(hip).normalize()));
      const tibI = add(`tibia${pair}${side}`, femI, V(0, LEG.femur, 0),
        new THREE.Quaternion().setFromUnitVectors(UP, ankle.clone().sub(knee).normalize()));
      const tarI = add(`tarsus${pair}${side}`, tibI, V(0, LEG.tibia, 0),
        new THREE.Quaternion().setFromUnitVectors(UP, tip.clone().sub(ankle).normalize()));
      /* alternating tripod: front-left, mid-right, hind-left step together */
      const tripodA = (pair === 0 && side < 0) || (pair === 1 && side > 0) || (pair === 2 && side < 0);
      legs.push({ pair, side, femI, tibI, tarI, hip, foot, phase: tripodA ? 0 : 0.5 });
    }
  }

  const antennae = [];
  for (const side of [-1, 1]) {
    const base = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.85, 0, side * 0.42));
    const scI = add(`scape${side}`, headI, V(side * 0.155, 0.165, 0.235), base);
    const elb = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.55, 0, side * 0.12));
    const fuI = add(`funic${side}`, scI, V(0, 0.52, 0), elb);
    antennae.push({ side, scI, fuI });
  }

  /* ---- build a throwaway hierarchy so each part can be baked into bind space ---- */
  const boneObjs = defs.map(() => new THREE.Bone());
  defs.forEach((d, i) => {
    boneObjs[i].position.copy(d.pos);
    boneObjs[i].quaternion.copy(d.quat);
    boneObjs[i].name = d.name;
    if (d.parent >= 0) boneObjs[d.parent].add(boneObjs[i]);
  });
  const holder = new THREE.Object3D();
  holder.add(boneObjs[0]);
  holder.updateMatrixWorld(true);

  const parts = [];
  const put = (geo, boneI, color) => {
    geo.applyMatrix4(boneObjs[boneI].matrixWorld);
    const n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = boneI; sw[i * 4] = 1; }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    if (geo.index) parts.push(geo); else parts.push(geo.toNonIndexed());
  };

  const DARK = 0x8a6a52, MID = 0x9a7a60, LEGC = 0x7a5a46;
  /* thorax and the segments that join it */
  put(ellipsoid(1, 0.30, 0.285, 0.62, 22, 0.05, 3).translate(0, 0.01, 0.35), bodyI, MID);
  put(cyl(0.125, 0.105, 0.28, 8).rotateX(0).translate(0, 0.025, 0.88).rotateY(0), bodyI, DARK);
  put(cyl(0.082, 0.070, 0.50, 8), bodyI, DARK);
  put(lumpy(new THREE.SphereGeometry(0.105, 14, 10), 0.07, 11).scale(0.70, 1.15, 0.62).translate(0, 0.005, -0.47), bodyI, MID);
  /* head */
  put(ellipsoid(1, 0.325, 0.285, 0.375, 22, 0.045, 7), headI, MID);
  for (const side of [-1, 1]) {
    put(new THREE.SphereGeometry(0.115, 14, 12).scale(0.85, 1.05, 0.9).translate(side * 0.255, 0.075, 0.06), headI, 0x120c08);
    put(cyl(0.045, 0.012, 0.26, 6).rotateZ(-side * 0.55).rotateX(0.85).translate(side * 0.135, -0.10, 0.28), headI, DARK);
  }
  /* gaster */
  put(ellipsoid(1, 0.40, 0.345, 0.68, 26, 0.04, 17).translate(0, 0, -0.60), gastI, MID);
  for (let i = 1; i <= 4; i++) {
    const tt = i / 5.2;
    const rr = 0.40 * Math.sqrt(Math.max(0.05, 1 - (tt - 0.5) * (tt - 0.5) * 2.4));
    put(new THREE.TorusGeometry(rr, 0.012, 6, 22).rotateY(Math.PI / 2).scale(0.86, 1, 1).translate(0, 0, -0.60 - tt * 0.66), gastI, DARK);
  }
  /* legs */
  for (const l of legs) {
    put(cyl(0.052, 0.040, LEG.femur, 7), l.femI, LEGC);
    put(cyl(0.040, 0.028, LEG.tibia, 7), l.tibI, LEGC);
    put(cyl(0.028, 0.014, LEG.tarsus, 6), l.tarI, LEGC);
    /* coxa bridges hip to thorax so the leg is not stuck on from outside */
    const cg = new THREE.SphereGeometry(0.082, 10, 8);
    cg.translate(l.hip.x, l.hip.y, l.hip.z);
    put(cg, bodyI, DARK);
  }
  /* antennae */
  for (const a of antennae) {
    put(cyl(0.036, 0.030, 0.52, 7), a.scI, LEGC);
    put(cyl(0.030, 0.014, 0.60, 7), a.fuI, LEGC);
    for (let i = 1; i <= 7; i++) {
      put(new THREE.SphereGeometry(0.030 - i * 0.0016, 8, 6).translate(0, 0.60 * (i / 8), 0), a.fuI, LEGC);
    }
  }

  const geometry = mergeGeometries(parts, false);
  geometry.computeVertexNormals();
  return { geometry, defs, legs, antennae };
}

const CYCLE = 0.62, DUTY = 0.62;
const _knee = new THREE.Vector3(), _ankle = new THREE.Vector3(), _tip = new THREE.Vector3();
const _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3(), _d3 = new THREE.Vector3();
const _perp = new THREE.Vector3(), _out = new THREE.Vector3(), _dir = new THREE.Vector3();

export function spawnAnt(asset, material) {
  const bones = asset.defs.map(() => new THREE.Bone());
  asset.defs.forEach((d, i) => {
    bones[i].position.copy(d.pos);
    bones[i].quaternion.copy(d.quat);
    bones[i].name = d.name;
    if (d.parent >= 0) bones[d.parent].add(bones[i]);
  });
  const root = new THREE.Group();
  root.add(bones[0]);
  root.updateMatrixWorld(true);
  const mesh = new THREE.SkinnedMesh(asset.geometry, material);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  root.add(mesh);
  mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld);

  const bodyBone = bones[asset.defs.findIndex(d => d.name === 'body')];
  const headBone = bones[asset.defs.findIndex(d => d.name === 'head')];
  const gastBone = bones[asset.defs.findIndex(d => d.name === 'gaster')];
  const legs = asset.legs.map(l => ({
    ...l,
    fem: bones[l.femI], tib: bones[l.tibI], tar: bones[l.tarI],
  }));
  const ants = asset.antennae.map(a => ({ ...a, sc: bones[a.scI], fu: bones[a.fuI] }));

  let phase = Math.random();

  function update(dt, speed, t) {
    phase = (phase + dt / CYCLE) % 1;
    const S = speed * DUTY * CYCLE;
    const LIFT = 0.135;
    const bob = Math.sin(phase * Math.PI * 4) * 0.011;
    bodyBone.position.y = BODY_Y + bob;
    bodyBone.rotation.z = Math.sin(phase * Math.PI * 2) * 0.022;
    bodyBone.rotation.y = Math.sin(phase * Math.PI * 2 + 1.1) * 0.014;

    for (const leg of legs) {
      const p = (phase + leg.phase) % 1;
      let z, lift;
      if (p < DUTY) {
        const u = p / DUTY;
        z = leg.foot.z + S * 0.5 - S * u;
        lift = 0;
      } else {
        const u = (p - DUTY) / (1 - DUTY);
        const e = u * u * (3 - 2 * u);
        z = leg.foot.z - S * 0.5 + S * e;
        lift = Math.sin(Math.PI * u) * LIFT;
      }
      const fx = leg.foot.x, fy = leg.foot.y - bob + lift;
      /* IK in body space */
      _ankle.set(fx, fy, z);
      const hip = leg.hip;
      const dRaw = Math.hypot(_ankle.x - hip.x, _ankle.y - hip.y, _ankle.z - hip.z);
      const d = Math.min(dRaw, (LEG.femur + LEG.tibia) * 0.995);
      const a = (LEG.femur * LEG.femur - LEG.tibia * LEG.tibia + d * d) / (2 * d);
      const h = Math.sqrt(Math.max(0, LEG.femur * LEG.femur - a * a));
      _dir.set(_ankle.x - hip.x, _ankle.y - hip.y, _ankle.z - hip.z).normalize();
      _out.set(leg.side * 0.45, 1.0, 0).normalize();
      _perp.copy(_out).addScaledVector(_dir, -_out.dot(_dir));
      if (_perp.lengthSq() < 1e-6) _perp.copy(UP);
      _perp.normalize();
      _knee.copy(hip).addScaledVector(_dir, a).addScaledVector(_perp, h);
      leg.fem.quaternion.setFromUnitVectors(UP, _d1.copy(_knee).sub(hip).normalize());
      leg.tib.quaternion.setFromUnitVectors(UP, _d2.copy(_ankle).sub(_knee).normalize());
      _tip.set(fx + leg.side * 0.10, fy + 0.01, z + 0.30);
      leg.tar.quaternion.setFromUnitVectors(UP, _d3.copy(_tip).sub(_ankle).normalize());
    }

    for (const a of ants) {
      a.sc.quaternion.setFromEuler(new THREE.Euler(
        -0.85 + Math.sin(t * 1.7 + a.side) * 0.20 + Math.sin(t * 4.3 + a.side * 2) * 0.06,
        Math.sin(t * 1.13 + a.side * 3) * 0.26, a.side * 0.42));
      a.fu.quaternion.setFromEuler(new THREE.Euler(
        1.55 + Math.sin(t * 2.4 + a.side * 1.7) * 0.30,
        0, a.side * 0.12 + Math.sin(t * 3.1 + a.side) * 0.18));
    }
    gastBone.rotation.x = -0.12 + Math.sin(phase * Math.PI * 2 - 0.9) * 0.05;
    gastBone.rotation.z = Math.sin(phase * Math.PI * 2 - 1.4) * 0.04;
    headBone.rotation.x = Math.sin(phase * Math.PI * 4 + 0.6) * 0.022;
  }

  return { root, mesh, bones, update, bodyBone };
}
