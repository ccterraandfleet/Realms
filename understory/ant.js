import * as THREE from './lib/three.module.js';

const UP = new THREE.Vector3(0, 1, 0);
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();

/* Organic irregularity: no insect is a perfect ellipsoid. */
function lumpy(geo, amt = 0.055, seed = 1) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n =
      Math.sin(x * 9.1 + seed) * Math.cos(y * 8.3 - seed * 1.7) * Math.sin(z * 10.7 + seed * 2.3) * 0.6 +
      Math.sin(x * 21.0 - seed) * Math.cos(z * 19.0 + seed) * 0.4;
    const s = 1 + n * amt;
    p.setXYZ(i, x * s, y * s, z * s);
  }
  geo.computeVertexNormals();
  return geo;
}

function seg(len, r0, r1, mat) {
  const g = new THREE.CylinderGeometry(r1, r0, len, 7, 1, false);
  g.translate(0, len / 2, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}

function placeBetween(mesh, a, b) {
  v1.subVectors(b, a);
  const len = v1.length();
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(UP, v2.copy(v1).normalize());
  mesh.scale.set(1, Math.max(0.0001, len) / mesh.userData.baseLen, 1);
  return mesh;
}

function strut(a, b, r0, r1, mat) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, 8, 1, false);
  g.translate(0, len / 2, 0);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(UP, dir.clone().normalize());
  m.castShadow = true;
  return m;
}

export function buildAnt(opts = {}) {
  const mat = opts.material;
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.62;
  root.add(body);

  const parts = [];

  /* ---- mesosoma: elongated, arched thorax ---- */
  const meso = new THREE.Mesh(lumpy(new THREE.SphereGeometry(1, 22, 16), 0.05, 3), mat);
  meso.scale.set(0.30, 0.285, 0.62);
  meso.position.set(0, 0.01, 0.35);
  meso.castShadow = true;
  body.add(meso); parts.push(meso);

  /* ---- head: wedge, flattened, wider at the back ---- */
  const headG = new THREE.Group();
  headG.position.set(0, 0.03, 1.46);
  body.add(headG);
  const head = new THREE.Mesh(lumpy(new THREE.SphereGeometry(1, 22, 16), 0.045, 7), mat);
  head.scale.set(0.325, 0.285, 0.375);
  head.castShadow = true;
  headG.add(head); parts.push(head);

  /* cervix: without this the head floats off the thorax */
  const neck = strut(new THREE.Vector3(0, 0.025, 0.88), new THREE.Vector3(0, 0.03, 1.16), 0.125, 0.105, mat);
  body.add(neck); parts.push(neck);

  /* mandibles */
  const mand = [];
  for (const side of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(side * 0.135, -0.10, 0.28);
    headG.add(g);
    const m = seg(0.26, 0.045, 0.012, mat);
    m.userData.baseLen = 0.26;
    m.rotation.z = -side * 0.55;
    m.rotation.x = 0.85;
    g.add(m);
    mand.push({ g, side });
    parts.push(m);
  }

  /* compound eyes */
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12), opts.eyeMaterial || mat);
    eye.scale.set(0.85, 1.05, 0.9);
    eye.position.set(side * 0.255, 0.075, 0.06);
    headG.add(eye);
  }

  /* elbowed antennae: scape -> funiculus */
  const antennae = [];
  for (const side of [-1, 1]) {
    const base = new THREE.Group();
    base.position.set(side * 0.155, 0.165, 0.235);
    headG.add(base);
    const scape = seg(0.52, 0.036, 0.030, mat);
    scape.userData.baseLen = 0.52;
    base.add(scape);
    const elbow = new THREE.Group();
    elbow.position.set(0, 0.52, 0);
    base.add(elbow);
    const funic = seg(0.60, 0.030, 0.014, mat);
    funic.userData.baseLen = 0.60;
    elbow.add(funic);
    /* funiculus is segmented in life: beads */
    for (let i = 1; i <= 7; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.030 - i * 0.0016, 8, 6), mat);
      b.position.set(0, 0.60 * (i / 8), 0);
      elbow.add(b);
    }
    base.rotation.set(-0.85, 0, side * 0.42);
    elbow.rotation.set(1.55, 0, side * 0.12);
    antennae.push({ base, elbow, side, seed: Math.random() * 6.28 });
    parts.push(scape, funic);
  }

  /* ---- petiole: a narrow waist that actually joins thorax to gaster ---- */
  const waist = strut(new THREE.Vector3(0, 0.005, -0.24), new THREE.Vector3(0, -0.01, -0.74), 0.082, 0.070, mat);
  body.add(waist); parts.push(waist);
  const pet = new THREE.Mesh(lumpy(new THREE.SphereGeometry(0.105, 14, 10), 0.07, 11), mat);
  pet.scale.set(0.70, 1.15, 0.62);
  pet.position.set(0, 0.005, -0.47);
  pet.castShadow = true;
  body.add(pet); parts.push(pet);

  /* ---- gaster: abdomen, segmented ---- */
  const gasterG = new THREE.Group();
  gasterG.position.set(0, -0.01, -0.78);
  body.add(gasterG);
  const gas = new THREE.Mesh(lumpy(new THREE.SphereGeometry(1, 26, 18), 0.04, 17), mat);
  gas.scale.set(0.40, 0.345, 0.68);
  gas.position.set(0, 0, -0.60);
  gas.castShadow = true;
  gasterG.add(gas); parts.push(gas);
  /* segment ridges */
  for (let i = 1; i <= 4; i++) {
    const t = i / 5.2;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.40 * Math.sqrt(1 - (t - 0.5) * (t - 0.5) * 2.4), 0.012, 6, 22), mat);
    ring.position.set(0, 0, -0.60 - t * 0.66);
    ring.rotation.y = Math.PI / 2;
    ring.scale.set(0.86, 1, 1);
    gasterG.add(ring);
  }
  gasterG.rotation.x = -0.12;

  /* ---- legs: 3 pairs, alternating tripod ---- */
  const LEG = {
    femur: 0.80, tibia: 0.78, tarsus: 0.40,
    hips: [
      [0.255, -0.015, 0.74], [0.295, -0.035, 0.36], [0.255, -0.055, -0.02],
    ],
    feet: [
      [0.78, -0.62, 1.28], [0.98, -0.62, 0.34], [0.86, -0.62, -0.62],
    ],
  };
  const legs = [];
  for (let pair = 0; pair < 3; pair++) {
    for (const side of [-1, 1]) {
      const idx = pair * 2 + (side > 0 ? 1 : 0);
      const hip = new THREE.Vector3(LEG.hips[pair][0] * side, LEG.hips[pair][1], LEG.hips[pair][2]);
      const rest = new THREE.Vector3(LEG.feet[pair][0] * side, LEG.feet[pair][1], LEG.feet[pair][2]);
      const coxa = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 8), mat);
      coxa.position.copy(hip);
      coxa.castShadow = true;
      body.add(coxa);
      const f = seg(LEG.femur, 0.052, 0.040, mat); f.userData.baseLen = LEG.femur;
      const t = seg(LEG.tibia, 0.040, 0.028, mat); t.userData.baseLen = LEG.tibia;
      const r = seg(LEG.tarsus, 0.028, 0.014, mat); r.userData.baseLen = LEG.tarsus;
      body.add(f); body.add(t); body.add(r);
      parts.push(f, t, r);
      /* alternating tripod: FL, MR, HL together */
      const tripodA = (pair === 0 && side < 0) || (pair === 1 && side > 0) || (pair === 2 && side < 0);
      legs.push({ hip, rest, femur: f, tibia: t, tarsus: r, L1: LEG.femur, L2: LEG.tibia, L3: LEG.tarsus, phase: tripodA ? 0 : 0.5, side, pair });
    }
  }

  const CYCLE = 0.62, DUTY = 0.62;
  let phase = 0;

  function solveLeg(leg, foot) {
    const H = leg.hip, F = foot;
    const dRaw = H.distanceTo(F);
    const d = Math.min(dRaw, (leg.L1 + leg.L2) * 0.995);
    const a = (leg.L1 * leg.L1 - leg.L2 * leg.L2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, leg.L1 * leg.L1 - a * a));
    const dir = v1.subVectors(F, H).normalize();
    /* knee points up and outward, like a real ant */
    const out = v2.set(leg.side * 0.45, 1.0, 0).normalize();
    const perp = v3.copy(out).addScaledVector(dir, -out.dot(dir));
    if (perp.lengthSq() < 1e-6) perp.copy(UP);
    perp.normalize();
    const knee = new THREE.Vector3().copy(H).addScaledVector(dir, a).addScaledVector(perp, h);
    placeBetween(leg.femur, H, knee);
    placeBetween(leg.tibia, knee, F);
    /* tarsus lies forward along the ground from the ankle */
    const tip = new THREE.Vector3(F.x + leg.side * 0.10, F.y + 0.01, F.z + 0.30);
    placeBetween(leg.tarsus, F, tip);
  }

  const tmpFoot = new THREE.Vector3();

  function update(dt, speed, t) {
    phase = (phase + dt / CYCLE) % 1;
    const S = speed * DUTY * CYCLE;
    const LIFT = 0.135;
    const bob = Math.sin(phase * Math.PI * 4) * 0.011;
    body.position.y = 0.62 + bob;
    body.rotation.z = Math.sin(phase * Math.PI * 2) * 0.022;
    body.rotation.y = Math.sin(phase * Math.PI * 2 + 1.1) * 0.014;

    for (const leg of legs) {
      const p = (phase + leg.phase) % 1;
      let z, lift;
      if (p < DUTY) {
        const u = p / DUTY;
        z = leg.rest.z + S * 0.5 - S * u;
        lift = 0;
      } else {
        const u = (p - DUTY) / (1 - DUTY);
        const e = u * u * (3 - 2 * u);
        z = leg.rest.z - S * 0.5 + S * e;
        lift = Math.sin(Math.PI * u) * LIFT;
      }
      tmpFoot.set(leg.rest.x, leg.rest.y - bob + lift, z);
      solveLeg(leg, tmpFoot);
    }

    /* antennae probe constantly: this is most of what makes an ant look alive */
    for (const a of antennae) {
      a.base.rotation.x = -0.85 + Math.sin(t * 1.7 + a.seed) * 0.20 + Math.sin(t * 4.3 + a.seed * 2) * 0.06;
      a.base.rotation.y = Math.sin(t * 1.13 + a.seed * 3) * 0.26;
      a.elbow.rotation.x = 1.55 + Math.sin(t * 2.4 + a.seed * 1.7) * 0.30;
      a.elbow.rotation.z = a.side * 0.12 + Math.sin(t * 3.1 + a.seed) * 0.18;
    }
    /* mandibles work slowly, with an occasional twitch */
    const tw = Math.max(0, Math.sin(t * 0.7)) * 0.22 + Math.max(0, Math.sin(t * 5.3)) * 0.06;
    for (const m of mand) {
      m.g.rotation.y = -m.side * tw;
      m.g.rotation.z = -m.side * 0.30;
    }
    /* gaster lags the body: real abdomens have inertia */
    gasterG.rotation.x = -0.12 + Math.sin(phase * Math.PI * 2 - 0.9) * 0.05;
    gasterG.rotation.z = Math.sin(phase * Math.PI * 2 - 1.4) * 0.04;
    headG.rotation.x = Math.sin(phase * Math.PI * 4 + 0.6) * 0.022;
  }

  return { root, body, update, legs, gasterG, headG };
}
