import * as THREE from './lib/three.module.js';
import { buildAntAsset, spawnAnt, lumpy } from './ant.js';

const QP = new URLSearchParams(location.search);
const NO_SHADOW = QP.get('shadow') === '0';
const SILHOUETTE = QP.get('silhouette') === '1';
const TIERS = {
  high: { pr: 1.0, shadow: 1024, samples: 14, maxBlur: 13, bloom: 0.24 },
  low:  { pr: 0.85, shadow: 768, samples: 10, maxBlur: 9, bloom: 0.20 },
};
let quality = TIERS[QP.get('q')] ? QP.get('q')
  : ((navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4) ? 'low' : 'high';
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, TIERS[quality].pr));
renderer.shadowMap.enabled = !NO_SHADOW;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 3, 160);

/* ---------------------------------------------------------------- environment */
function envTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0.00, '#5c7f92');
  grd.addColorStop(0.42, '#9fae9a');
  grd.addColorStop(0.55, '#e8c68b');
  grd.addColorStop(0.62, '#8a6a44');
  grd.addColorStop(1.00, '#241a12');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 128);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const pmrem = new THREE.PMREMGenerator(renderer);
const envRT = pmrem.fromEquirectangular(envTexture());
scene.environment = envRT.texture;
pmrem.dispose();

/* ---------------------------------------------------------------------- light */
const key = new THREE.DirectionalLight(0xffd6a2, 5.4);
key.position.set(-9, 7.5, -13);
key.castShadow = true;
key.shadow.mapSize.set(TIERS[quality].shadow, TIERS[quality].shadow);
key.shadow.camera.left = -16; key.shadow.camera.right = 16;
key.shadow.camera.top = 16; key.shadow.camera.bottom = -16;
key.shadow.camera.near = 1; key.shadow.camera.far = 70;
key.shadow.bias = -0.0006;
key.shadow.radius = 3;
scene.add(key, key.target);

const fill = new THREE.DirectionalLight(0xa8c2d8, 0.085);
scene.add(fill, fill.target);

const hemi = new THREE.HemisphereLight(0xb8cfe0, 0x241a10, 0.022);
scene.add(hemi);

/* ------------------------------------------------------------------- textures */
const loader = new THREE.TextureLoader();
const load = (u, srgb) => new Promise((res, rej) => loader.load(u, t => {
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  res(t);
}, undefined, rej));

const [albedo, normal, rough, ao] = await Promise.all([
  load('textures/soil_albedo.jpg', true),
  load('textures/soil_normal.jpg', false),
  load('textures/soil_rough.jpg', false),
  load('textures/soil_ao.jpg', false),
]);
for (const t of [albedo, normal, rough, ao]) t.repeat.set(9, 9);

/* -------------------------------------------------------------------- ground */
const groundGeo = new THREE.PlaneGeometry(240, 240, 1, 1);
const groundMat = new THREE.MeshStandardMaterial({
  map: albedo, normalMap: normal, roughnessMap: rough, aoMap: ao,
  normalScale: new THREE.Vector2(1.35, 1.35),
  roughness: 0.72, metalness: 0.0, envMapIntensity: 0.30,
});
groundGeo.setAttribute('uv2', groundGeo.attributes.uv);
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

/* --------------------------------------------------------------------- rocks */
function rockGeo(seed) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 4.1 + seed) * Math.cos(y * 3.7 - seed) * Math.sin(z * 4.9 + seed * 2);
    const s = 1 + n * 0.26;
    p.setXYZ(i, x * s, y * s, z * s);
  }
  g.computeVertexNormals();
  return g;
}
const pebbleMat = new THREE.MeshStandardMaterial({ roughness: 0.30, metalness: 0.0, envMapIntensity: 0.55, vertexColors: false });
const PEBBLES = 220;
const pebbleMesh = new THREE.InstancedMesh(rockGeo(1.7), pebbleMat, PEBBLES);
pebbleMesh.castShadow = true; pebbleMesh.receiveShadow = true;
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eul = new THREE.Euler(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
const col = new THREE.Color();
for (let i = 0; i < PEBBLES; i++) {
  const r = Math.pow(Math.random(), 2.1);
  const rad = 0.05 + r * 0.55;
  const a = Math.random() * Math.PI * 2;
  const dist = 1.6 + Math.pow(Math.random(), 0.62) * 34;
  pos.set(Math.cos(a) * dist, rad * 0.55, Math.sin(a) * dist);
  eul.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
  q.setFromEuler(eul);
  sc.set(rad * (0.75 + Math.random() * 0.6), rad * (0.5 + Math.random() * 0.42), rad * (0.75 + Math.random() * 0.6));
  m4.compose(pos, q, sc);
  pebbleMesh.setMatrixAt(i, m4);
  const t = 0.55 + Math.random() * 0.45;
  col.setRGB(0.42 * t, 0.34 * t, 0.27 * t);
  pebbleMesh.setColorAt(i, col);
}
pebbleMesh.instanceMatrix.needsUpdate = true;
scene.add(pebbleMesh);

/* ------------------------------------------------------------------ foliage */
/* Grass blades and stems in the middle distance, out of focus. */
const stemMat = new THREE.MeshStandardMaterial({ color: 0x4a5a2c, roughness: 0.86, metalness: 0, envMapIntensity: 0.30 });
function blade(x, z, h, tilt, phase) {
  const g = new THREE.CylinderGeometry(0.012, 0.055, h, 5, 6);
  g.translate(0, h / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) + Math.sin(y / h * 2.2 + phase) * tilt * (y / h) * (y / h));
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, stemMat);
  m.position.set(x, 0, z);
  m.rotation.y = Math.random() * 6.28;
  m.castShadow = true;
  return m;
}
for (let i = 0; i < 16; i++) {
  const a = -1.9 + Math.random() * 3.6;
  const d = 11 + Math.random() * 22;
  scene.add(blade(Math.cos(a) * d, -Math.abs(Math.sin(a)) * d - 4, 9 + Math.random() * 18, 0.9 + Math.random() * 1.6, Math.random() * 6));
}

/* ---------------------------------------------------------- far luminous backdrop */
function backdropTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  const base = g.createLinearGradient(0, 0, 0, 256);
  base.addColorStop(0.00, '#14240f');
  base.addColorStop(0.24, '#2f4d1c');
  base.addColorStop(0.44, '#3f7024');
  base.addColorStop(0.58, '#5a9a34');
  base.addColorStop(0.72, '#86c04c');
  base.addColorStop(0.86, '#b4dc7a');
  base.addColorStop(1.00, '#33461c');
  g.fillStyle = base; g.fillRect(0, 0, 512, 256);
  const blobs = [[0.18,0.34,180,'#d8ec8a'],[0.44,0.24,220,'#f2ffc0'],[0.70,0.40,190,'#a8c460'],
                 [0.88,0.28,160,'#e8f6a0'],[0.30,0.66,150,'#4a6428'],[0.60,0.74,160,'#6a8434'],
                 [0.10,0.70,140,'#3d5622'],[0.95,0.68,150,'#57712a'],[0.52,0.52,130,'#c2d878']];
  for (const [x,y,r,col] of blobs) {
    const grd = g.createRadialGradient(x*512, y*256, 0, x*512, y*256, r);
    grd.addColorStop(0, col); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 0.85; g.fillStyle = grd; g.fillRect(0, 0, 512, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const bgTex = backdropTex();
bgTex.mapping = THREE.UVMapping;
scene.background = bgTex;

/* --------------------------------------------------------------- background bokeh */
/* Bright out-of-focus specks: light through leaves. These become the bokeh discs. */
const bok = new THREE.Group();
for (let i = 0; i < 26; i++) {
  const g = new THREE.SphereGeometry(0.35 + Math.random() * 1.1, 8, 6);
  const warm = Math.random();
  /* mostly sunlit foliage, a few warm glints: the bokeh in a real macro shot */
  const green = Math.random() > 0.28;
  const m = new THREE.MeshBasicMaterial({
    color: green
      ? new THREE.Color().setHSL(0.20 + warm * 0.10, 0.42 + Math.random() * 0.22, 0.30 + Math.random() * 0.38)
      : new THREE.Color().setHSL(0.10 + warm * 0.06, 0.55, 0.55 + Math.random() * 0.30),
  });
  const s = new THREE.Mesh(g, m);
  s.position.set((Math.random() - 0.5) * 62, 2 + Math.random() * 26, -26 - Math.random() * 46);
  bok.add(s);
}
scene.add(bok);

/* ---------------------------------------------------------------- moss on the soil */
const mossMat = new THREE.MeshStandardMaterial({ color: 0x557a2e, roughness: 0.95, metalness: 0 });
for (let i = 0; i < 26; i++) {
  const r = 1.2 + Math.random() * 4.5;
  const g = new THREE.CircleGeometry(r, 14);
  const m = new THREE.Mesh(g, mossMat);
  m.rotation.x = -Math.PI / 2;
  m.rotation.z = Math.random() * 6.28;
  const a = Math.random() * 6.28, d = 3 + Math.random() * 26;
  m.position.set(Math.cos(a) * d, 0.012, Math.sin(a) * d);
  m.scale.set(1, 0.55 + Math.random() * 0.7, 1);
  m.receiveShadow = true;
  scene.add(m);
}

/* ------------------------------------------- out-of-focus foliage behind the trail */
const foliage = new THREE.Group();
const leafMat = new THREE.MeshStandardMaterial({ color: 0x8fbf4e, roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
const leafMat2 = new THREE.MeshStandardMaterial({ color: 0xc2e07c, roughness: 0.72, metalness: 0, side: THREE.DoubleSide });
for (let i = 0; i < 22; i++) {
  const w = 10 + Math.random() * 26, h = 8 + Math.random() * 22;
  const g = new THREE.PlaneGeometry(w, h, 1, 1);
  const m = new THREE.Mesh(g, Math.random() > 0.5 ? leafMat : leafMat2);
  m.position.set((Math.random() - 0.5) * 110, 1 + Math.random() * 30, 10 + Math.random() * 55);
  m.rotation.set((Math.random() - 0.5) * 1.4, Math.random() * 6.28, (Math.random() - 0.5) * 1.0);
  foliage.add(m);
}
scene.add(foliage);

/* ------------------------------------------------------------------ dew drop */
const dropG = new THREE.Group();
dropG.position.set(-1.5, 0.26, -3.2);
const dropOuter = new THREE.Mesh(
  new THREE.SphereGeometry(0.42, 26, 20),
  new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.42,
    clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.4, ior: 1.33,
  })
);
dropOuter.scale.set(1, 0.86, 1);
const dropInner = new THREE.Mesh(
  new THREE.SphereGeometry(0.235, 20, 14),
  new THREE.MeshBasicMaterial({ color: 0x2a2418, transparent: true, opacity: 0.30 })
);
dropInner.scale.set(1, 0.7, 1);
dropInner.position.y = -0.03;
dropG.add(dropOuter, dropInner);
dropOuter.castShadow = true;
scene.add(dropG);

/* ------------------------------------------------------------------ chitin */
const chitin = new THREE.MeshPhysicalMaterial({
  color: 0x2c1a12, roughness: 0.42, metalness: 0.0,
  clearcoat: 0.85, clearcoatRoughness: 0.22,
  sheen: 0.15, sheenRoughness: 0.65, sheenColor: new THREE.Color(0x5a3420),
  envMapIntensity: 0.30, vertexColors: false,
});
chitin.onBeforeCompile = (sh) => {
  sh.uniforms.uRim = { value: new THREE.Color(0xffb271) };
  sh.uniforms.uRimStrength = { value: 0.50 };
  sh.uniforms.uRimPower = { value: 2.1 };
  sh.fragmentShader = sh.fragmentShader
    .replace('void main() {', 'uniform vec3 uRim;\nuniform float uRimStrength;\nuniform float uRimPower;\nvoid main() {')
    .replace('#include <opaque_fragment>', `
      {
        vec3 vd = normalize(vViewPosition);
        float fres = pow(1.0 - clamp(dot(normalize(normal), vd), 0.0, 1.0), uRimPower);
        outgoingLight += uRim * fres * uRimStrength;
      }
      #include <opaque_fragment>`);
};
const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x0a0705, roughness: 0.22, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 1.8 });

/* --------------------------------------------------------------------- ants */
const asset = buildAntAsset();
const ants = [];
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const TRAIL = new THREE.CatmullRomCurve3([
  V3(-9, 0, -58), V3(-3.5, 0, -30), V3(-0.5, 0, -10), V3(0.5, 0, 1),
  V3(0, 0, 12), V3(-2, 0, 26), V3(-6, 0, 44), V3(-11, 0, 64),
]);
const TRAIL_LEN = TRAIL.getLength();
const NT = 500, trailPts = [], trailTan = [];
for (let i = 0; i <= NT; i++) {
  trailPts.push(TRAIL.getPointAt(i / NT));
  trailTan.push(TRAIL.getTangentAt(i / NT));
}
function sampleTrail(s) {
  const u = (((s % TRAIL_LEN) + TRAIL_LEN) % TRAIL_LEN) / TRAIL_LEN;
  const i = Math.min(NT - 1, Math.floor(u * NT));
  const f = u * NT - i;
  return {
    p: trailPts[i].clone().lerp(trailPts[i + 1], f),
    t: trailTan[i].clone().lerp(trailTan[i + 1], f).normalize(),
  };
}

const N_ANTS = 45;
for (let i = 0; i < N_ANTS; i++) {
  const a = spawnAnt(asset, chitin);
  scene.add(a.root);
  ants.push({
    a,
    s: (i / N_ANTS) * TRAIL_LEN + (Math.random() - 0.5) * 1.0,
    lane: (Math.random() - 0.5) * 0.55,
    dir: i % 2 === 0 ? 1 : -1,
    speed: 1.10 + Math.random() * 0.45,
    wob: Math.random() * 6.28,
    carry: 0,
  });
}

/* food crumbs: one instanced mesh for every ant that is carrying */
const crumbGeo = lumpy(new THREE.IcosahedronGeometry(0.20, 1), 0.22, 5);
const crumbMat = new THREE.MeshStandardMaterial({ color: 0xc9b077, roughness: 0.85, metalness: 0 });
const crumbs = new THREE.InstancedMesh(crumbGeo, crumbMat, N_ANTS);
crumbs.castShadow = true;
crumbs.frustumCulled = false;
scene.add(crumbs);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _sc = new THREE.Vector3(), _pp = new THREE.Vector3();

/* -------------------------------------------------------------------- post fx */
const quadGeo = new THREE.PlaneGeometry(2, 2);
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quad = new THREE.Mesh(quadGeo, null);
const quadScene = new THREE.Scene();
quadScene.add(quad);
const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.0,1.0); }`;

let rtScene, rtDof, rtBright, rtBlurA, rtBlurB, rtDepth;
/* Depth is rendered as packed RGBA rather than read from a depth texture:
   float depth textures are unreliable on software and some mobile drivers. */
/* Exact view-space distance written straight into a float target.
   No depth texture, no packing, no driver-dependent behaviour. */
const distanceMat = new THREE.MeshBasicMaterial();
distanceMat.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying float vDist;')
    .replace('#include <project_vertex>', '#include <project_vertex>\n\tvDist = -mvPosition.z;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vDist;')
    .replace('#include <dithering_fragment>', 'gl_FragColor = vec4(vDist, 0.0, 0.0, 1.0);');
};

const dofMat = new THREE.ShaderMaterial({
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null },
    near: { value: camera.near }, far: { value: camera.far },
    focus: { value: 12 }, strength: { value: 3.0 }, maxBlur: { value: TIERS[quality].maxBlur },
    samples: { value: TIERS[quality].samples },
    res: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: VS,
  fragmentShader: `
  precision highp float;
  uniform sampler2D tDiffuse; uniform sampler2D tDepth;
  uniform float near, far, focus, strength, maxBlur, samples;
  uniform vec2 res;
  varying vec2 vUv;
  float coc(float d){ return clamp(abs(d - focus) / max(d, 0.001) * strength, 0.0, maxBlur); }
  void main(){
    vec2 uv = vUv;
    float d0 = texture2D(tDepth, uv).r;
    float c0 = coc(d0);
    vec3 acc = texture2D(tDiffuse, uv).rgb;
    float wsum = 1.0;
    if(c0 < 0.6){ gl_FragColor = vec4(acc, 1.0); return; }
    if(c0 > 0.6){
      const int N = 40;
      for(int i=0;i<N;i++){
        if(float(i) >= samples) break;
        float fi = float(i) + 0.5;
        float rr = sqrt(fi / samples) * c0;
        float ang = fi * 2.39996323;
        vec2 suv = uv + vec2(cos(ang), sin(ang)) * rr / res;
        vec3 sc = texture2D(tDiffuse, suv).rgb;
        float scoc = coc(texture2D(tDepth, suv).r);
        float w = smoothstep(rr - 1.0, rr + 1.0, scoc);
        acc += sc * w;
        wsum += w;
      }
    }
    gl_FragColor = vec4(acc / max(wsum, 1.0), 1.0);
  }`,
});

const brightMat = new THREE.ShaderMaterial({
  uniforms: { tDiffuse: { value: null }, threshold: { value: 0.75 } },
  vertexShader: VS,
  fragmentShader: `
  uniform sampler2D tDiffuse; uniform float threshold; varying vec2 vUv;
  void main(){
    vec3 c = texture2D(tDiffuse, vUv).rgb;
    float l = max(c.r, max(c.g, c.b));
    float k = clamp((l - threshold) / max(1.0 - threshold, 0.001), 0.0, 1.0);
    gl_FragColor = vec4(c * k * k, 1.0);
  }`,
});

const blurMat = new THREE.ShaderMaterial({
  uniforms: { tDiffuse: { value: null }, dir: { value: new THREE.Vector2(1, 0) }, res: { value: new THREE.Vector2(1, 1) } },
  vertexShader: VS,
  fragmentShader: `
  uniform sampler2D tDiffuse; uniform vec2 dir, res; varying vec2 vUv;
  void main(){
    vec3 s = texture2D(tDiffuse, vUv).rgb * 0.227;
    vec2 o = dir / res;
    s += texture2D(tDiffuse, vUv + o * 1.385).rgb * 0.316;
    s += texture2D(tDiffuse, vUv - o * 1.385).rgb * 0.316;
    s += texture2D(tDiffuse, vUv + o * 3.231).rgb * 0.070;
    s += texture2D(tDiffuse, vUv - o * 3.231).rgb * 0.070;
    gl_FragColor = vec4(s, 1.0);
  }`,
});

const finalMat = new THREE.ShaderMaterial({
  uniforms: {
    tScene: { value: null }, tDof: { value: null }, tBloom: { value: null },
    tDepth: { value: null },
    near: { value: camera.near }, far: { value: camera.far },
    focus: { value: 12 }, strength: { value: 3.0 },
    bloom: { value: TIERS[quality].bloom }, ca: { value: 0.0016 }, grain: { value: 0.055 }, exposure: { value: 1.00 },
    dofOn: { value: new URLSearchParams(location.search).get('dof') === '0' ? 0 : 1 },
    time: { value: 0 }, res: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: VS,
  fragmentShader: `
  precision highp float;
  uniform sampler2D tScene, tDof, tBloom, tDepth;
  uniform float near, far, focus, strength, bloom, ca, grain, time, exposure, dofOn;
  uniform vec2 res;
  varying vec2 vUv;
  float coc(float d){ return abs(d - focus) / max(d, 0.001) * strength; }
  vec3 aces(vec3 x){
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    vec2 uv = vUv;
    vec2 dir = uv - 0.5;
    float r2 = dot(dir, dir);

    /* chromatic aberration: real lenses fringe toward the edges */
    vec2 off = dir * ca * (0.35 + r2 * 2.2);
    vec3 sharp;
    sharp.r = texture2D(tScene, uv + off).r;
    sharp.g = texture2D(tScene, uv).g;
    sharp.b = texture2D(tScene, uv - off).b;

    float c = coc(texture2D(tDepth, uv).r);
    float t = dofOn > 0.5 ? smoothstep(0.9, 3.2, c) : 0.0;
    vec3 blur = texture2D(tDof, uv).rgb;
    vec3 col = mix(sharp, blur, t);

    col += texture2D(tBloom, uv).rgb * bloom;

    /* lens vignette */
    float vig = smoothstep(0.95, 0.18, r2 * 1.45);
    col *= mix(0.42, 1.0, vig);

    col = aces(col * exposure);
    /* real photographs are far less saturated than a raw render */
    float lg = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(lg), col, 0.50);
    /* lift contrast so both ends of the histogram are populated */
    col = mix(col, smoothstep(0.0, 1.0, col), 0.34);

    /* film grain, strongest in the shadows like real sensor noise */
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    float g = hash(uv * res + fract(time) * 91.7) - 0.5;
    col += g * grain * (0.45 + (1.0 - lum) * 0.9);

    col = pow(col, vec3(1.0 / 2.2));
    /* slight warm lift in the blacks, cool in the highlights */
    col = mix(col, col * vec3(1.06, 1.0, 0.93), 1.0 - lum);
    gl_FragColor = vec4(col, 1.0);
  }`,
});

function fsPass(mat, target) {
  quad.material = mat;
  renderer.setRenderTarget(target || null);
  renderer.render(quadScene, quadCam);
}

function resize() {
  const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
  const pr = Math.min(devicePixelRatio, 1.5);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  const W = Math.floor(w * pr * renderScale), H = Math.floor(h * pr * renderScale);
  camera.aspect = w / h;
  /* portrait screens have a very narrow horizontal field; widen the vertical
     so a column running away from the lens still fits in frame */
  camera.fov = camera.aspect < 1 ? 46 : 30;
  camera.updateProjectionMatrix();

  if (rtScene) rtScene.dispose();
  rtScene = new THREE.WebGLRenderTarget(W, H, {
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    type: THREE.HalfFloatType, depthBuffer: true,
    samples: quality === 'high' ? 2 : 0,
  });
  if (rtDepth) rtDepth.dispose();
  rtDepth = new THREE.WebGLRenderTarget(Math.max(1, W >> 1), Math.max(1, H >> 1), {
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    type: THREE.HalfFloatType, depthBuffer: true,
  });
  const dofDiv = 1;
  const hw = Math.max(1, Math.floor(W / dofDiv)), hh = Math.max(1, Math.floor(H / dofDiv));
  if (rtDof) rtDof.dispose();
  rtDof = new THREE.WebGLRenderTarget(hw, hh, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType });
  const qw = Math.max(1, Math.floor(W / 4)), qh = Math.max(1, Math.floor(H / 4));
  if (rtBright) rtBright.dispose(); if (rtBlurA) rtBlurA.dispose(); if (rtBlurB) rtBlurB.dispose();
  rtBright = new THREE.WebGLRenderTarget(qw, qh, { type: THREE.HalfFloatType });
  rtBlurA = new THREE.WebGLRenderTarget(qw, qh, { type: THREE.HalfFloatType });
  rtBlurB = new THREE.WebGLRenderTarget(qw, qh, { type: THREE.HalfFloatType });

  dofMat.uniforms.res.value.set(hw, hh);
  blurMat.uniforms.res.value.set(qw, qh);
  finalMat.uniforms.res.value.set(W, H);
}
addEventListener('resize', resize);

function applyQuality(name) {
  quality = name;
  const t = TIERS[name];
  key.shadow.mapSize.set(t.shadow, t.shadow);
  if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; }
  dofMat.uniforms.maxBlur.value = t.maxBlur;
  dofMat.uniforms.samples.value = t.samples;
  finalMat.uniforms.strength.value = dofMat.uniforms.strength.value;
  finalMat.uniforms.bloom.value = t.bloom;
  resize();
}

/* ------------------------------------------------------------------- camera */
const camTarget = new THREE.Vector3(0, 0.62, 0.2);
const camPos = new THREE.Vector3();
let camOrbit = 0.55;

/* --------------------------------------------------------------------- loop */
let last = performance.now(), t = 0, tGlobal = 0, ready = false;
let renderScale = 1.0;
let fpsAcc = 0, fpsN = 0, fpsTick = 0, fpsFrames = 0, adaptAcc = 0, adaptN = 0, qualityLocked = !!QP.get("q");

const silCam = new THREE.OrthographicCamera(-2.7, 2.7, 1.7, -1.7, 0.1, 60);
const silMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
function setupSilhouette() {
  scene.background = new THREE.Color(0x000000);
  scene.environment = null;
  const keep = ants[0].a.root;
  for (const c of [...scene.children]) if (c !== keep) scene.remove(c);
  keep.traverse(o => { if (o.isMesh) o.material = silMat; });
  keep.position.set(0, 0, 0);
  keep.rotation.y = 0;
  renderer.shadowMap.enabled = false;
}

function frame(now) {
  requestAnimationFrame(frame);
  const frozen = window.__us && window.__us.freeze;
  const rawDt = frozen ? 0 : (now - last) / 1000;
  const dt = Math.min(0.05, rawDt);
  last = now;
  t += dt; tGlobal += dt;

  /* the column flows along the trail; ants jostle for lane space */
  for (const e of ants) {
    e.s += e.dir * e.speed * dt;
    e.wob += dt * 1.3;
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < ants.length; i++) {
      for (let j = i + 1; j < ants.length; j++) {
        const A = ants[i], B = ants[j];
        if (Math.abs(A.s - B.s) > 0.9) continue;
        const dl = A.lane - B.lane;
        const want = 0.42;
        if (Math.abs(dl) < want) {
          const push = (want - Math.abs(dl)) * (dl >= 0 ? 1 : -1) * 0.5;
          A.lane = Math.max(-0.95, Math.min(0.95, A.lane + push * 0.5));
          B.lane = Math.max(-0.95, Math.min(0.95, B.lane - push * 0.5));
        }
      }
    }
  }
  for (let i = 0; i < ants.length; i++) {
    const e = ants[i];
    const { p, t } = sampleTrail(e.s);
    const nx = -t.z, nz = t.x;
    const lane = e.lane + Math.sin(e.wob) * 0.06;
    e.a.root.position.set(p.x + nx * lane, 0, p.z + nz * lane);
    e.a.root.rotation.y = Math.atan2(t.x * e.dir, t.z * e.dir);
    e.a.update(dt, e.speed, tGlobal + e.wob);
    e.carry = e.dir > 0 ? 1 : 0;
    if (e.carry) {
      _pp.set(e.a.root.position.x, 0.62, e.a.root.position.z);
      _q.setFromEuler(new THREE.Euler(0, e.a.root.rotation.y, 0));
      _pp.x += Math.sin(e.a.root.rotation.y) * 1.85;
      _pp.z += Math.cos(e.a.root.rotation.y) * 1.85;
      _sc.setScalar(0.75 + (i % 3) * 0.16);
      _m.compose(_pp, _q, _sc);
    } else {
      _m.makeScale(0, 0, 0);
    }
    crumbs.setMatrixAt(i, _m);
  }
  crumbs.instanceMatrix.needsUpdate = true;

  /* The lens stands low and CLOSE beside the trail and looks along it. Ants
     stream past a few millimetres away, filling the frame like gate one, and
     the rest of the column falls away into warm blur behind them. */
  camOrbit += Math.sin(t * 0.07) * 0.0009;
  camPos.set(
    1.9 + Math.sin(camOrbit) * 0.10 + Math.sin(t * 0.29) * 0.010,
    1.10 + Math.sin(t * 0.37) * 0.005,
    -10.5 + Math.sin(t * 0.21) * 0.025
  );
  camera.position.copy(camPos);
  camTarget.set(0.15 + Math.sin(t * 0.31) * 0.008, 0.52, 14);
  camera.lookAt(camTarget);

  /* focus on the nearest ant actually in front of the lens, so the foreground
     rank is sharp and the rest of the trail falls away behind it */
  const dists = [];
  for (const e of ants) {
    const v = e.a.root.position.clone(); v.y += 0.6; v.project(camera);
    if (Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.15 && v.z < 1) dists.push(camera.position.distanceTo(e.a.root.position));
  }
  dists.sort((p, q) => p - q);
  const focusDist = dists.length ? dists[Math.floor(dists.length * 0.18)] : 10;
  dofMat.uniforms.focus.value = focusDist;
  finalMat.uniforms.focus.value = focusDist;
  finalMat.uniforms.strength.value = dofMat.uniforms.strength.value;
  finalMat.uniforms.focus.value = focusDist;
  finalMat.uniforms.time.value = t;

  if (SILHOUETTE) {
    ants[0].a.root.position.set(0, 0, 0);
    camTarget.set(0, 0.60, 0);
    camera.position.set(1.9, 1.05, -10.6);
    camera.lookAt(0, 0.62, 0);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(scene, camera);
    return;
  }

  renderer.setRenderTarget(rtScene);
  renderer.clear();
  renderer.render(scene, camera);

  scene.overrideMaterial = distanceMat;
  renderer.setRenderTarget(rtDepth);
  renderer.clear();
  renderer.render(scene, camera);
  scene.overrideMaterial = null;

  dofMat.uniforms.tDiffuse.value = rtScene.texture;
  dofMat.uniforms.tDepth.value = rtDepth.texture;
  fsPass(dofMat, rtDof);

  brightMat.uniforms.tDiffuse.value = rtDof.texture;
  fsPass(brightMat, rtBright);
  blurMat.uniforms.tDiffuse.value = rtBright.texture;
  blurMat.uniforms.dir.value.set(1, 0);
  fsPass(blurMat, rtBlurA);
  blurMat.uniforms.tDiffuse.value = rtBlurA.texture;
  blurMat.uniforms.dir.value.set(0, 1);
  fsPass(blurMat, rtBlurB);

  if (window.__us.debug === 'raw') {
    quad.material = new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: rtDepth.texture } }, vertexShader: VS,
      fragmentShader: `uniform sampler2D tDepth; varying vec2 vUv;
        void main(){ float d = texture2D(tDepth, vUv).r; gl_FragColor = vec4(vec3(clamp(d/40.0,0.0,1.0)), 1.0); }`,
    });
    fsPass(quad.material, null); return;
  }
  if (window.__us.debug === 'depth') {
    quad.material = new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: rtDepth.texture }, near: { value: camera.near }, far: { value: camera.far } },
      vertexShader: VS,
      fragmentShader: `uniform sampler2D tDepth; uniform float near, far; varying vec2 vUv;
        void main(){ float d = texture2D(tDepth, vUv).r;
        float v = clamp((d - near) / (40.0 - near), 0.0, 1.0);
        gl_FragColor = vec4(vec3(v), 1.0); }`,
    });
    fsPass(quad.material, null);
    return;
  }
  finalMat.uniforms.tScene.value = rtScene.texture;
  finalMat.uniforms.tDof.value = rtDof.texture;
  finalMat.uniforms.tBloom.value = rtBlurB.texture;
  finalMat.uniforms.tDepth.value = rtDepth.texture;
  fsPass(finalMat, null);

  if (!ready) {
    ready = true;
    document.body.classList.add('live');
  }
  /* frame budget watch: drop a tier rather than crawl */
  /* hold a smooth frame rate by scaling render resolution, not by softening the
     image: motion reads as blur when frames are late, so late frames are the thing
     to remove. */
  if (!qualityLocked) {
    fpsAcc += rawDt; fpsN++;
    if (fpsN === 10) {
      const avg = fpsAcc / fpsN;
      if (avg > 1 / 24 && quality === 'high') { applyQuality('low'); }
      qualityLocked = true;
    }
  }
  adaptAcc += rawDt; adaptN++;
  if (adaptAcc >= 0.4) {
    const avg = adaptAcc / adaptN;
    if (avg > 1 / 46 && renderScale > 0.7) {
      renderScale = Math.max(0.7, renderScale - 0.1); resize();
    } else if (avg < 1 / 62 && renderScale < 1.0) {
      renderScale = Math.min(1.0, renderScale + 0.05); resize();
    }
    adaptAcc = 0; adaptN = 0;
  }
  fpsTick += rawDt; fpsFrames++;
  if (fpsTick >= 0.5) {
    const el = document.getElementById('fps');
    if (el) el.textContent = Math.round(fpsFrames / fpsTick) + ' fps · ' + quality;
    fpsTick = 0; fpsFrames = 0;
  }
}

resize();
if (SILHOUETTE) setupSilhouette();
window.__us = {
  get depth(){ return [rtDepth.texture.image?.width, rtDepth.texture.image?.height]; },
  get renderScale(){ return renderScale; }, get adaptAcc(){ return adaptAcc; },
  camera, scene, renderer, dofMat, finalMat, ants,
  get rtDepth(){ return rtDepth; }, get rtScene(){ return rtScene; },
  debug: new URLSearchParams(location.search).get('debug') || '',
};
requestAnimationFrame(frame);
