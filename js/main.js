// ============================================================
// UKAHT — "The Long Winter" · real-time teaser
// A single continuous descent: sky -> ridge -> Port Lockroy ->
// story gallery -> the Endurance. Everything rendered live.
// Brand: teal #1D3341 · crimson #BD162D · rust #C84F19
// ============================================================
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const BRAND = {
  teal: 0x1D3341, crimson: 0xBD162D, rust: 0xC84F19,
  ice: 0xdcecf2, snow: 0xf4fafc, glacier: 0xbcd8e4, rock: 0x5a6a72,
};

// ---------------- renderer / scene ----------------
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xb9c9d2, 0.0011);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.5, 6500);

// ---------------- noise / terrain math ----------------
const noise = new SimplexNoise();
function fbm(x, y, oct = 5) {
  let a = 0, f = 1, amp = 1, norm = 0;
  for (let i = 0; i < oct; i++) { a += amp * noise.noise(x * f, y * f); norm += amp; amp *= 0.5; f *= 2.1; }
  return a / norm;
}
function ridged(x, y) {
  let a = 0, f = 1, amp = 1, norm = 0;
  for (let i = 0; i < 4; i++) { a += amp * (1 - Math.abs(noise.noise(x * f, y * f))); norm += amp; amp *= 0.5; f *= 2.3; }
  return a / norm;
}

// flight path control points (XZ) — defined BEFORE terrain so we can carve a corridor
const PATH_XZ = [
  [0, -980], [170, -760], [-140, -540], [150, -330], [40, -140],
  [-30, 40], [-170, 230], [60, 430], [-40, 620], [0, 780],
];
const polyline = PATH_XZ.map(p => new THREE.Vector2(p[0], p[1]));
function distToPath(x, y) {
  let best = Infinity;
  const p = new THREE.Vector2(x, y);
  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i], b = polyline[i + 1];
    const ab = b.clone().sub(a);
    const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq()));
    best = Math.min(best, p.distanceTo(a.clone().add(ab.multiplyScalar(t))));
  }
  return best;
}

const COLONY = { x: 95, z: -160, r: 50 };    // Port Lockroy colony disc — 55m east of the path at the colony chapter
const WRECK = { x: 0, z: 760 };               // Endurance mound (path end)

function baseHeight(x, z) {
  const s = 0.0016;
  let h = fbm(x * s, z * s) * 95;             // rolling snow fields
  h += Math.pow(ridged(x * s * 0.55 + 40, z * s * 0.55 - 20), 2.2) * 150; // mountain ridges
  return h;
}
// colony ground height (flat disc) — computed before heightAt uses it
const COLONY_H = (() => {
  const x = COLONY.x, z = COLONY.z;
  let h = baseHeight(x, z);
  const d = distToPath(x, z);
  h -= Math.exp(-(d * d) / (2 * 130 * 130)) * 46;
  return h;
})();
function heightAt(x, z) {
  let h = baseHeight(x, z);
  const d = distToPath(x, z);
  const carve = Math.exp(-(d * d) / (2 * 130 * 130));
  h -= carve * 46;
  const dc = Math.hypot(x - COLONY.x, z - COLONY.z);
  const flat = Math.exp(-(dc * dc) / (2 * (COLONY.r * 0.75) ** 2));
  h = h * (1 - flat * 0.92) + COLONY_H * flat * 0.92;
  const dw = Math.hypot(x - WRECK.x, z - WRECK.z);
  h += Math.exp(-(dw * dw) / (2 * 70 * 70)) * 16;
  return h;
}

// ---------------- flight path (defined before billboards need it) ----------------
const CLEARANCE = [300, 150, 70, 34, 26, 15, 17, 26, 40, 36];
const pathPoints = PATH_XZ.map(([x, z], i) => new THREE.Vector3(x, heightAt(x, z) + CLEARANCE[i], z));
const curve = new THREE.CatmullRomCurve3(pathPoints, false, 'catmullrom', 0.35);
function pathPoint(t) { return curve.getPoint(Math.max(0, Math.min(1, t))); }

// ---------------- sky, sun, stars, aurora ----------------
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: {
    uSunDir: { value: new THREE.Vector3(-0.55, 0.10, -0.83).normalize() },
    uTime: { value: 0 },
    uAurora: { value: 0.5 },
  },
  vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    varying vec3 vDir; uniform vec3 uSunDir; uniform float uTime; uniform float uAurora;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
    float fbm2(vec2 p){ float a=0.0, amp=0.55; for(int i=0;i<4;i++){ a+=amp*n2(p); p*=2.1; amp*=0.5; } return a; }
    void main(){
      float hgt = clamp(vDir.y, -0.2, 1.0);
      vec3 zenith = vec3(0.035, 0.085, 0.135);
      vec3 mid    = vec3(0.09, 0.20, 0.27);
      vec3 horizon= vec3(0.55, 0.42, 0.36);
      vec3 col = mix(mid, zenith, smoothstep(0.12, 0.75, hgt));
      float sunGlow = pow(max(dot(normalize(vDir), uSunDir), 0.0), 6.0);
      col = mix(col, horizon, smoothstep(0.25, -0.05, hgt) * 0.85);
      col += vec3(0.95, 0.55, 0.30) * sunGlow * 0.85;
      // aurora — curtains wrapped around the sky, brand teal -> crimson with height
      float az = atan(vDir.z, vDir.x);
      float band = fbm2(vec2(az * 2.2 + uTime * 0.02, uTime * 0.013));
      float curtain = smoothstep(0.40, 0.85, band);
      float ray = pow(fbm2(vec2(az * 7.0 - uTime * 0.04, 1.7)), 2.0);
      float vertMask = smoothstep(0.01, 0.22, hgt) * smoothstep(0.95, 0.30, hgt);
      float a = curtain * vertMask * (0.35 + ray * 1.3) * uAurora;
      vec3 acol = mix(vec3(0.10, 0.75, 0.62), vec3(0.74, 0.10, 0.20), smoothstep(0.20, 0.65, hgt + band * 0.15));
      acol = mix(acol, vec3(0.35, 0.85, 0.75), ray * 0.4);
      col += acol * a * 1.8;
      gl_FragColor = vec4(col, 1.0);
    }`,
});
scene.add(new THREE.Mesh(new THREE.SphereGeometry(3200, 32, 16), skyMat));

// stars
{
  const n = 1300, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 0.85 + 0.12);
    const r = 3000;
    pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    pos[i * 3 + 1] = r * Math.cos(ph);
    pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfe4ee, size: 2.4, sizeAttenuation: false, transparent: true, opacity: 0.55, fog: false, depthWrite: false })));
}

// (aurora now lives inside the sky shader above — no separate mesh needed)

// sun disc + light
const sunDir = new THREE.Vector3(-0.55, 0.10, -0.83).normalize();
function radialSprite(color1, color2, size) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, color1); grad.addColorStop(0.35, color2); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
  s.scale.setScalar(size);
  return s;
}
const sunDisc = radialSprite('rgba(255,225,190,1)', 'rgba(255,150,90,0.55)', 420);
sunDisc.position.copy(sunDir).multiplyScalar(2900);
scene.add(sunDisc);

const sun = new THREE.DirectionalLight(0xffc49b, 2.0);
sun.position.copy(sunDir).multiplyScalar(900);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -260; sun.shadow.camera.right = 260;
sun.shadow.camera.top = 260; sun.shadow.camera.bottom = -260;
sun.shadow.camera.near = 100; sun.shadow.camera.far = 2200;
sun.shadow.bias = -0.0006;
sun.target.position.set(COLONY.x, 0, COLONY.z);
scene.add(sun, sun.target);

scene.add(new THREE.HemisphereLight(0x9fc4d4, 0xe8f2f5, 0.75));
scene.add(new THREE.AmbientLight(0x3a5260, 0.45));

// ---------------- terrain ----------------
const T_SIZE = 3000, T_SEG = 260;
const terraGeo = new THREE.PlaneGeometry(T_SIZE, T_SIZE, T_SEG, T_SEG);
terraGeo.rotateX(-Math.PI / 2);
{
  const pos = terraGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  }
  terraGeo.computeVertexNormals();
  const nrm = terraGeo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const cSnow = new THREE.Color(BRAND.snow), cIce = new THREE.Color(BRAND.glacier), cRock = new THREE.Color(BRAND.rock);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const slope = 1 - nrm.getY(i);
    const c = new THREE.Color().copy(cSnow);
    if (y < 8) c.lerp(cIce, Math.min(1, (8 - y) / 26) * 0.8);
    if (slope > 0.5) c.lerp(cRock, Math.min(1, (slope - 0.5) / 0.3) * 0.7);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  terraGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}
const terrain = new THREE.Mesh(terraGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.0 }));
terrain.receiveShadow = true;
scene.add(terrain);

// ice shards scattered off-corridor
{
  const shardGeo = new THREE.ConeGeometry(1, 1, 5, 1);
  const shardMat = new THREE.MeshStandardMaterial({ color: 0xcfe6ee, roughness: 0.35, metalness: 0.05 });
  const shards = new THREE.InstancedMesh(shardGeo, shardMat, 90);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  let placed = 0, guard = 0;
  while (placed < 90 && guard++ < 3000) {
    const x = (Math.random() - 0.5) * 2400, z = (Math.random() - 0.5) * 2600;
    if (distToPath(x, z) < 150) continue;
    const s = 6 + Math.random() * 26;
    e.set((Math.random() - 0.5) * 0.35, Math.random() * Math.PI, (Math.random() - 0.5) * 0.35);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(x, heightAt(x, z) + s * 0.35, z), q, new THREE.Vector3(s * 0.4, s, s * 0.4));
    shards.setMatrixAt(placed++, m);
  }
  shards.count = placed;
  shards.castShadow = true;
  scene.add(shards);
}

// ---------------- snow particles ----------------
const SNOW_N = 2600;
const snowPos = new Float32Array(SNOW_N * 3);
const snowVel = new Float32Array(SNOW_N);
for (let i = 0; i < SNOW_N; i++) {
  snowPos[i * 3] = (Math.random() - 0.5) * 420;
  snowPos[i * 3 + 1] = Math.random() * 220;
  snowPos[i * 3 + 2] = (Math.random() - 0.5) * 420;
  snowVel[i] = 5 + Math.random() * 9;
}
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
})();
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ map: snowTex, size: 1.5, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true }));
scene.add(snow);

// ---------------- helpers: labels ----------------
function makeLabel(text, { w = 512, h = 128, color = '#ffffff', worldW = 60 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  let size = 46;
  g.font = `300 ${size}px Helvetica, Arial`;
  while (size > 10 && g.measureText(text).width > w - 20) { size -= 2; g.font = `300 ${size}px Helvetica, Arial`; }
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(worldW, worldW * h / w),
    new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide })
  );
}

// ---------------- Port Lockroy: huts + flag + data plinth ----------------
const hutGroup = new THREE.Group();
function makeHut(w, d, hWall, wallColor) {
  const g = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2b3a42, roughness: 0.6, metalness: 0.25 });
  const walls = new THREE.Mesh(new THREE.BoxGeometry(w, hWall, d), wallMat);
  walls.position.y = hWall / 2;
  walls.castShadow = true; walls.receiveShadow = true;
  g.add(walls);
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 - 0.6, 0); shape.lineTo(w / 2 + 0.6, 0); shape.lineTo(0, w * 0.34); shape.closePath();
  const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: d + 1.2, bevelEnabled: false }), roofMat);
  roof.position.set(0, hWall, -d / 2 - 0.6);
  roof.castShadow = true;
  g.add(roof);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.22, hWall * 0.34),
    new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false }));
  win.position.set(0, hWall * 0.55, d / 2 + 0.06);
  g.add(win);
  return g;
}
{
  const h1 = makeHut(16, 9, 6, 0x8a2f22);
  const h2 = makeHut(11, 7, 5, 0x93382a);
  const h3 = makeHut(8, 6, 4.4, 0x7c2b20);
  h1.position.set(-14, 0, 6); h1.rotation.y = 0.5;
  h2.position.set(10, 0, -10); h2.rotation.y = -0.7;
  h3.position.set(18, 0, 14); h3.rotation.y = 1.9;
  hutGroup.add(h1, h2, h3);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 16, 8), new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.6, roughness: 0.3 }));
  pole.position.set(0, 8, 22); pole.castShadow = true;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(7, 4.2), new THREE.MeshStandardMaterial({ color: BRAND.crimson, side: THREE.DoubleSide, roughness: 0.85 }));
  flag.position.set(3.6, 13.4, 22);
  hutGroup.add(pole, flag);
  const label = makeLabel('BASE A · PORT LOCKROY', { worldW: 74, color: '#ffe3d6' });
  label.position.set(0, 24, 22);
  label.rotation.y = Math.PI; // face the oncoming camera (flight travels +Z)
  hutGroup.add(label);
}
hutGroup.position.set(COLONY.x, COLONY_H, COLONY.z);
scene.add(hutGroup);

// penguin data plinth — a small 3D "data story": gentoo growth at Port Lockroy
{
  const group = new THREE.Group();
  const counts = [1200, 2600, 4100, 6800, 9500, 12800, 15900, 18200, 21500, 24800];
  const barMat = new THREE.MeshStandardMaterial({ color: 0x2fa8c9, emissive: 0x0d5f78, emissiveIntensity: 0.7, roughness: 0.3, transparent: true, opacity: 0.92 });
  counts.forEach((c, i) => {
    const hgt = 2 + (c / 24800) * 16;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.6, hgt, 1.6), barMat);
    bar.position.set(i * 2.4 - 11, hgt / 2, 0);
    bar.castShadow = true;
    group.add(bar);
  });
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(30, 1, 8), new THREE.MeshStandardMaterial({ color: 0xe8f2f6, roughness: 0.7 }));
  plinth.position.y = -0.5; plinth.receiveShadow = true;
  group.add(plinth);
  const lab = makeLabel('30 YEARS OF COUNTING · GENTOOS', { worldW: 34, color: '#bfeef7' });
  lab.position.set(0, 22, 0);
  group.add(lab);
  const px = COLONY.x - 40, pz = COLONY.z + 30;
  group.position.set(px, heightAt(px, pz) + 0.6, pz);
  group.rotation.y = Math.PI + 0.25; // face the approaching camera
  scene.add(group);
}

// ---------------- penguins ----------------
const penguinState = { colony: [], hero: null };
const gltfLoader = new GLTFLoader();

function normalizePenguin(obj, targetH) {
  const box = new THREE.Box3().setFromObject(obj);
  const h = box.max.y - box.min.y;
  obj.scale.setScalar(targetH / h);
  const box2 = new THREE.Box3().setFromObject(obj);
  obj.position.y -= box2.min.y;
}

// ---------------- video + photo billboards ----------------
const billboards = [];
const videoFiles = [
  { src: 'assets/videos/vx1SdBrMBGo.mp4', title: 'Protecting Port Lockroy', pos: [125, -190], w: 92, faceT: 0.44 },
  { src: 'assets/videos/4noCk-hkZFM.mp4', title: 'The year in review', pos: [-140, 80], w: 74, faceT: 0.5625 },
  { src: 'assets/videos/f7MXqKkn_vw.mp4', title: 'The Beastie ionosonde', pos: [0, 300], w: 74, faceT: 0.68 },
  { src: 'assets/videos/fpXgb2fZz2w.mp4', title: 'Amanda Barry · BBC', pos: [-40, 470], w: 62, faceT: 0.75 },
];
const photoFiles = [
  { src: 'assets/images/65-6-pk-taking-gravity-reading-with-borrowed-lacoste-romberg-gravimeter-by-prptector-s-helicopter-1964-65-photo-by-p-kennett.webp', caption: 'Gravity survey · 1964', pos: [30, -450], w: 66, faceT: 0.265 },
  { src: 'assets/images/endurance-aisl-web-banner.webp', caption: 'Endurance · 1915–2022', pos: [90, 690], w: 84, faceT: 0.86 },
];

function makeScreen(w) {
  const h = w * 9 / 16;
  const group = new THREE.Group();
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(w + 3.4, h + 3.4, 1.6),
    new THREE.MeshStandardMaterial({ color: 0x101c24, roughness: 0.4, metalness: 0.5 })
  );
  frame.position.z = -1;
  group.add(frame);
  const edge = new THREE.Mesh(
    new THREE.BoxGeometry(w + 4.4, h + 4.4, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x0a141b, emissive: BRAND.rust, emissiveIntensity: 0.35, roughness: 0.5 })
  );
  edge.position.z = -1.9;
  group.add(edge);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0x060d13 }));
  group.add(screen);
  return { group, h, screen };
}

function addBillboard(group, px, pz, lift, phase, faceT) {
  group.position.set(px, heightAt(px, pz) + lift, pz);
  group.userData = { baseY: group.position.y, phase, faceT };
  // face the camera at the moment this billboard is featured
  const fp = pathPoint(faceT);
  group.lookAt(fp.x, group.position.y, fp.z);
  group.userData.baseQuat = group.quaternion.clone(); // keep the lookAt orientation; wobble via quaternion, never Euler
  scene.add(group);
  billboards.push(group);
}

const assetPromises = [];
videoFiles.forEach((v, i) => {
  const video = document.createElement('video');
  video.src = v.src; video.muted = true; video.loop = true; video.playsInline = true; video.preload = 'auto';
  // attach hidden to the DOM — detached <video> elements are not decoded reliably on every browser (Safari/iPad especially)
  video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.02;pointer-events:none;z-index:-1';
  document.body.appendChild(video);
  const { group, h, screen } = makeScreen(v.w);
  const tex = new THREE.VideoTexture(video);
  tex.colorSpace = THREE.SRGBColorSpace;
  screen.material = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const lab = makeLabel(v.title.toUpperCase(), { worldW: v.w * 0.7, color: '#ffd9ce' });
  lab.position.set(0, -h / 2 - 6, 1);
  group.add(lab);
  addBillboard(group, v.pos[0], v.pos[1], 42 + (i % 2) * 14, i * 2.1, v.faceT);
  assetPromises.push(new Promise(res => {
    video.addEventListener('loadeddata', () => { video.play().catch(() => {}); res(); }, { once: true });
    video.addEventListener('error', res, { once: true });
    setTimeout(res, 10000);
  }));
});

photoFiles.forEach((p, i) => {
  const { group, h, screen } = makeScreen(p.w);
  const lab = makeLabel(p.caption.toUpperCase(), { worldW: p.w * 0.8, color: '#cfe8f0' });
  lab.position.set(0, -h / 2 - 6, 1);
  group.add(lab);
  addBillboard(group, p.pos[0], p.pos[1], 44 + i * 10, 5 + i * 1.7, p.faceT);
  assetPromises.push(new THREE.TextureLoader().loadAsync(p.src).then(tex => {
    tex.colorSpace = THREE.SRGBColorSpace;
    screen.material = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  }).catch(() => {}));
});

// ---------------- the Endurance ----------------
{
  const group = new THREE.Group();
  const s = new THREE.Shape();
  s.moveTo(-30, 2); s.lineTo(22, 3.5); s.quadraticCurveTo(34, 4, 38, 7);
  s.lineTo(30, -3); s.quadraticCurveTo(10, -8, -14, -7.5);
  s.lineTo(-30, -5); s.closePath();
  const hull = new THREE.Mesh(
    new THREE.ExtrudeGeometry(s, { depth: 10, bevelEnabled: true, bevelSize: 1.4, bevelThickness: 1.2, bevelSegments: 2 }),
    new THREE.MeshStandardMaterial({ color: 0x241a14, roughness: 0.92 })
  );
  hull.position.z = -5;
  hull.castShadow = true; hull.receiveShadow = true;
  group.add(hull);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 26, 8), new THREE.MeshStandardMaterial({ color: 0x33261d, roughness: 0.9 }));
  mast.position.set(6, 12, 0); mast.rotation.z = 0.5;
  group.add(mast);
  const mound = new THREE.Mesh(new THREE.SphereGeometry(26, 20, 12), new THREE.MeshStandardMaterial({ color: BRAND.snow, roughness: 0.95 }));
  mound.scale.set(1.2, 0.2, 0.9);
  mound.position.set(26, -8, 0);
  mound.receiveShadow = true;
  group.add(mound);
  const rim = new THREE.PointLight(BRAND.crimson, 900, 220, 1.8);
  rim.position.set(-20, 14, 26);
  group.add(rim);
  const lab = makeLabel('Endurance · lost 1915 · found 2022', { worldW: 80, color: '#ffc9d2' });
  lab.position.set(0, 34, 0);
  group.add(lab);
  const lab2 = makeLabel('3,000 M · WEDDELL SEA', { worldW: 56, color: '#9fd8e8' });
  lab2.position.set(0, 26, 0);
  group.add(lab2);
  group.position.set(WRECK.x + 30, heightAt(WRECK.x + 30, WRECK.z) + 7, WRECK.z);
  group.rotation.set(0.05, Math.PI - 0.55, 0.16); // hull + labels face the approaching camera
  scene.add(group);
}

// ---------------- chapters ----------------
const CHAPTERS = [
  [0.015, 0.13, 'British Antarctic Heritage', 'The Long Winter', 'A journey rendered live in your browser', null],
  [0.17, 0.30, 'Seven bases · One ship', 'A century of hut preservation', 'From the Peninsula to the Weddell Sea', '7 historic sites · protected since 1992'],
  [0.34, 0.52, 'Base A · Port Lockroy', 'The Penguin Post Office', 'The world’s southernmost post office', '30 years of penguin counting'],
  [0.56, 0.72, 'Stories in the ice', 'Film · sound · memory', 'Their archive, floating above the snow', '88,000 people reached in 2024/25'],
  [0.76, 0.90, 'Imperial Trans-Antarctic Expedition · 1914', 'Lost. Then found.', 'Crushed in the Weddell Sea, restored by sonar', '3,000 m deep · 107 years · found 2022'],
];

// ---------------- post-processing ----------------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.55, 0.65, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ---------------- wind audio (synthesised, no assets) ----------------
let audioCtx = null, windGain = null, soundOn = false;
function initAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const len = audioCtx.sampleRate * 4;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; data[i] = last * 3.5; }
  const src = audioCtx.createBufferSource();
  src.buffer = buf; src.loop = true;
  const filt = audioCtx.createBiquadFilter();
  filt.type = 'lowpass'; filt.frequency.value = 420; filt.Q.value = 0.7;
  windGain = audioCtx.createGain(); windGain.gain.value = 0;
  const lfo = audioCtx.createOscillator(); lfo.frequency.value = 0.07;
  const lfoGain = audioCtx.createGain(); lfoGain.gain.value = 180;
  lfo.connect(lfoGain); lfoGain.connect(filt.frequency);
  src.connect(filt); filt.connect(windGain); windGain.connect(audioCtx.destination);
  src.start(); lfo.start();
}
function setSound(on) {
  soundOn = on;
  document.getElementById('btn-sound').classList.toggle('off', !on);
  if (on) { initAudio(); audioCtx.resume(); windGain.gain.linearRampToValueAtTime(0.16, audioCtx.currentTime + 2); }
  else if (windGain) { windGain.gain.linearRampToValueAtTime(0, audioCtx.currentTime + 1); }
}

// ---------------- flight state / input ----------------
// Scroll model: user input moves `targetProgress`; the rendered `progress`
// eases toward it exponentially each frame — inertia with smooth ease-in/out,
// so wheel ticks and trackpad flicks glide instead of stepping.
let progress = 0.001;         // rendered position (eased)
let targetProgress = 0.001;   // where scroll / keys / auto-flight point
let auto = true;
const JOURNEY_SECONDS = 195;
const SCROLL_EASE = 3.4;      // exponential approach rate (higher = snappier)

const clampT = (t) => Math.max(0.0005, Math.min(0.9995, t));

// snap=true for programmatic jumps (tests); normal user input only moves the target
function setProgress(t, user = false, snap = false) {
  targetProgress = clampT(t);
  if (snap) progress = targetProgress;
  if (user) { auto = false; document.getElementById('btn-auto').classList.add('off'); document.body.classList.add('flew'); }
}
const scrollTo = (t) => setProgress(t, true);

window.__ukaht = {
  setProgress: (t) => setProgress(t, false, true),
  get progress() { return progress; },
  get target() { return targetProgress; },
  set auto(v) { auto = v; if (v) targetProgress = progress; document.getElementById('btn-auto').classList.toggle('off', !v); },
  get auto() { return auto; },
  pathPoint, scene, camera, billboards, THREE,
};

window.addEventListener('wheel', (e) => scrollTo(targetProgress + e.deltaY * 0.00028), { passive: true });
let touchY = null;
window.addEventListener('touchstart', (e) => { touchY = e.touches[0].clientY; }, { passive: true });
window.addEventListener('touchmove', (e) => {
  if (touchY === null) return;
  const dy = touchY - e.touches[0].clientY; touchY = e.touches[0].clientY;
  scrollTo(targetProgress + dy * 0.0009);
}, { passive: true });
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') scrollTo(targetProgress + 0.012);
  if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') scrollTo(targetProgress - 0.012);
  if (e.key === ' ') { auto = !auto; if (auto) targetProgress = progress; document.getElementById('btn-auto').classList.toggle('off', !auto); }
});
document.getElementById('btn-auto').addEventListener('click', () => {
  auto = !auto;
  if (auto) targetProgress = progress; // resume auto-flight from where the user scrolled to
  document.getElementById('btn-auto').classList.toggle('off', !auto);
});
document.getElementById('btn-sound').addEventListener('click', () => setSound(!soundOn));
document.getElementById('btn-sound').classList.add('off');

// ---------------- HUD ----------------
const chapterEl = document.getElementById('chapter');
const kickerEl = document.getElementById('chapter-kicker');
const titleEl = document.getElementById('chapter-title');
const subEl = document.getElementById('chapter-sub');
const chipEl = document.getElementById('chapter-chip');
const endcardEl = document.getElementById('endcard');
const progressFill = document.getElementById('progress-fill');
let currentChapter = -1, chapterTimer = null;

function updateHUD() {
  progressFill.style.width = (progress * 100).toFixed(2) + '%';
  let idx = -1;
  for (let i = 0; i < CHAPTERS.length; i++) {
    if (progress >= CHAPTERS[i][0] && progress <= CHAPTERS[i][1]) { idx = i; break; }
  }
  if (idx !== currentChapter) {
    currentChapter = idx;
    clearTimeout(chapterTimer);
    chapterEl.classList.remove('show'); chipEl.classList.remove('show');
    if (idx >= 0) {
      chapterTimer = setTimeout(() => {
        const [, , kicker, title, sub, chip] = CHAPTERS[idx];
        kickerEl.textContent = kicker; titleEl.textContent = title; subEl.textContent = sub;
        if (chip) { chipEl.textContent = chip; chipEl.classList.add('show'); }
        chapterEl.classList.add('show');
      }, 450);
    }
  }
  endcardEl.classList.toggle('show', progress > 0.935);
}

// ---------------- POI look-at bias ----------------
const POIS = [
  { t: 0.43, pos: new THREE.Vector3(COLONY.x, COLONY_H + 8, COLONY.z), w: 0.6 },
  { t: 0.63, pos: new THREE.Vector3(-40, heightAt(-40, 430) + 50, 430), w: 0.3 },
  { t: 0.85, pos: new THREE.Vector3(WRECK.x + 30, heightAt(WRECK.x + 30, WRECK.z) + 10, WRECK.z), w: 0.75 },
];
// every story screen gets its own gaze moment: as the flight reaches a billboard's
// faceT the camera operator pans to look AT it — the screens are the show, not scenery
for (const b of billboards) {
  // gaze 10m below screen centre lifts the featured screen into the upper frame,
  // clear of the bottom chapter-title band — no more text-on-video collisions
  POIS.push({ t: b.userData.faceT, pos: b.position.clone().add(new THREE.Vector3(0, -10, 0)), w: 0.8 });
}
const _look = new THREE.Vector3(), _fwd = new THREE.Vector3();
function cameraTarget(t) {
  _fwd.copy(pathPoint(Math.min(0.999, t + 0.028)));
  _look.copy(_fwd);
  for (const poi of POIS) {
    const d = Math.abs(t - poi.t);
    const w = poi.w * Math.exp(-(d * d) / (2 * 0.055 * 0.055));
    if (w > 0.02) _look.lerp(poi.pos, Math.min(0.8, w));
  }
  return _look;
}

// ---------------- penguin loading (after path exists) ----------------
gltfLoader.load('assets/models/penguin-animated.glb', (gltf) => {
  const template = gltf.scene;
  template.traverse(o => { if (o.isMesh) o.castShadow = true; });
  const N = 26;
  for (let i = 0; i < N; i++) {
    const p = template.clone(true);
    normalizePenguin(p, 1.7 + Math.random() * 0.5); // stylised-large so they read from the flight path
    const ang = Math.random() * Math.PI * 2;
    const rad = Math.random() * (COLONY.r - 18);
    const hx = COLONY.x + Math.cos(ang) * rad, hz = COLONY.z + Math.sin(ang) * rad;
    p.userData = {
      tx: hx, tz: hz, speed: 0.9 + Math.random() * 0.9,
      phase: Math.random() * 10, wait: Math.random() * 4, walking: false,
    };
    p.position.set(hx, heightAt(hx, hz), hz);
    scene.add(p);
    penguinState.colony.push(p);
  }
}, undefined, (e) => console.warn('colony penguins failed', e));

gltfLoader.load('assets/models/penguin.glb', (gltf) => {
  const hero = gltf.scene;
  hero.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  normalizePenguin(hero, 2.6);
  const hx = COLONY.x - 52, hz = COLONY.z - 30;
  hero.position.set(hx, heightAt(hx, hz), hz);
  hero.rotation.y = Math.PI * 0.8;
  hero.userData.phase = Math.random() * 6;
  scene.add(hero);
  penguinState.hero = hero;
}, undefined, (e) => console.warn('hero penguin failed', e));

// ---------------- animation loop ----------------
const clock = new THREE.Clock();
let elapsed = 0;
const shakeSeed = Math.random() * 100;
const fogDay = new THREE.Color(0xb9c9d2), fogNight = new THREE.Color(0x16242e);

function animate() {
  requestAnimationFrame(animate);
  if (document.hidden) return;
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  if (auto) {
    targetProgress += dt / JOURNEY_SECONDS;
    if (targetProgress >= 0.999) { targetProgress = 0.001; progress = 0.001; } // loop: snap both, no fast rewind
  }
  // inertia: rendered progress eases toward the scroll target (exponential, frame-rate independent)
  progress += (targetProgress - progress) * (1 - Math.exp(-dt * SCROLL_EASE));

  const p = pathPoint(progress);
  const sh = 0.9;
  camera.position.set(
    p.x + Math.sin(elapsed * 0.31 + shakeSeed) * sh,
    p.y + Math.sin(elapsed * 0.23 + shakeSeed * 2) * sh * 0.6,
    p.z + Math.cos(elapsed * 0.27 + shakeSeed * 3) * sh
  );
  camera.lookAt(cameraTarget(progress));
  camera.rotation.z += Math.sin(elapsed * 0.17) * 0.006;

  // atmosphere: fog thickens + darkens toward the wreck (descent into history)
  const dusk = THREE.MathUtils.smoothstep(progress, 0.7, 0.95);
  scene.fog.density = 0.0011 + dusk * 0.0026;
  scene.fog.color.copy(fogDay).lerp(fogNight, dusk);
  renderer.toneMappingExposure = 1.05 - dusk * 0.25;
  sun.intensity = 2.4 - dusk * 1.6;

  skyMat.uniforms.uTime.value = elapsed;
  skyMat.uniforms.uAurora.value = 0.35 + dusk * 1.15; // faint by day, brilliant at dusk

  // snow falls around camera, wraps in a box
  const cp = camera.position;
  const posAttr = snowGeo.attributes.position;
  for (let i = 0; i < SNOW_N; i++) {
    let y = posAttr.getY(i) - snowVel[i] * dt;
    let x = posAttr.getX(i) + Math.sin(elapsed * 0.8 + i) * dt * 2.2;
    if (y < cp.y - 110) {
      y = cp.y + 110;
      x = cp.x + (Math.random() - 0.5) * 420;
      posAttr.setZ(i, cp.z + (Math.random() - 0.5) * 420);
    }
    if (x - cp.x > 210) x -= 420; else if (x - cp.x < -210) x += 420;
    let z = posAttr.getZ(i);
    if (z - cp.z > 210) z -= 420; else if (z - cp.z < -210) z += 420;
    posAttr.setX(i, x); posAttr.setY(i, y); posAttr.setZ(i, z);
  }
  posAttr.needsUpdate = true;

  const _rollQ = new THREE.Quaternion(), _rollAxis = new THREE.Vector3(0, 0, 1);
  for (const b of billboards) {
    b.position.y = b.userData.baseY + Math.sin(elapsed * 0.5 + b.userData.phase) * 1.6;
    _rollQ.setFromAxisAngle(_rollAxis, Math.sin(elapsed * 0.3 + b.userData.phase) * 0.012);
    b.quaternion.copy(b.userData.baseQuat).multiply(_rollQ); // local-space roll around its own facing axis
  }

  // penguin colony: wander + waddle
  for (const pg of penguinState.colony) {
    const u = pg.userData;
    u.phase += dt;
    if (!u.walking) {
      u.wait -= dt;
      if (u.wait <= 0) {
        const ang = Math.random() * Math.PI * 2, rad = Math.random() * (COLONY.r - 14);
        u.tx = COLONY.x + Math.cos(ang) * rad;
        u.tz = COLONY.z + Math.sin(ang) * rad;
        u.walking = true;
      }
    } else {
      const dx = u.tx - pg.position.x, dz = u.tz - pg.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 1.2) { u.walking = false; u.wait = 1.5 + Math.random() * 5; }
      else {
        const vx = dx / d * u.speed, vz = dz / d * u.speed;
        pg.position.x += vx * dt; pg.position.z += vz * dt;
        const targetYaw = Math.atan2(vx, vz);
        let dyaw = targetYaw - pg.rotation.y;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        pg.rotation.y += dyaw * Math.min(1, dt * 4);
        pg.rotation.z = Math.sin(u.phase * 7.5) * 0.13;
        pg.position.y = heightAt(pg.position.x, pg.position.z) + Math.abs(Math.sin(u.phase * 7.5)) * 0.09;
      }
    }
    if (!u.walking) {
      pg.rotation.z = Math.sin(u.phase * 1.4) * 0.03;
      pg.position.y = heightAt(pg.position.x, pg.position.z);
    }
  }
  if (penguinState.hero) {
    const h = penguinState.hero;
    h.rotation.z = Math.sin(elapsed * 1.1 + h.userData.phase) * 0.05;
    h.position.y = heightAt(h.position.x, h.position.z) + Math.abs(Math.sin(elapsed * 1.1 + h.userData.phase)) * 0.03;
  }

  updateHUD();
  composer.render();
}

// ---------------- loading gate ----------------
const loaderFill = document.getElementById('loader-fill');
const loaderPct = document.getElementById('loader-pct');
function wrapGlb(url) {
  return new Promise(res => gltfLoader.load(url, () => res(), undefined, () => res()));
}
const glbPromises = [
  wrapGlb('assets/models/penguin-animated.glb'),
  wrapGlb('assets/models/penguin.glb'),
];
const ALL = Promise.allSettled([...assetPromises, ...glbPromises]);
let fakeProgress = 0;
const fakeTimer = setInterval(() => {
  fakeProgress = Math.min(0.9, fakeProgress + 0.04);
  loaderFill.style.width = (fakeProgress * 100).toFixed(0) + '%';
  loaderPct.textContent = (fakeProgress * 100).toFixed(0) + '%';
}, 300);
ALL.then(() => {
  clearInterval(fakeTimer);
  loaderFill.style.width = '100%';
  loaderPct.textContent = '100%';
  setTimeout(() => {
    document.getElementById('loader').classList.add('done');
    document.body.classList.add('ready');
  }, 500);
});

// ---------------- resize ----------------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

animate();