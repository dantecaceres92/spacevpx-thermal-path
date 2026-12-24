/**
 * 3D scene: spacecraft intro, SpaceVPX chassis and the exploded hero module,
 * with a split view (hardware materials | temperature colours).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildSatellite } from './satellite.js';
import { backgroundVertex, backgroundFragment, quadVertex, quadFragment } from './background.js';

const TH = window.TH;
const viewer = document.getElementById('viewer');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 800;

// =========================================================
// Renderer
// =========================================================
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: !mobile, powerPreference: 'high-performance' });
} catch (err) {
  document.getElementById('loading').textContent =
    '3D is blocked by the browser right now (usually after a graphics reset). Close this tab, reopen the page, or restart the browser. The thermal model in the panel still works.';
  throw err;
}

let contextLost = false;
let onScreen = true;

renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.25 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false;

renderer.domElement.setAttribute('role', 'img');
renderer.domElement.setAttribute('aria-label',
  '3D model of a conduction-cooled SpaceVPX chassis, left half in hardware materials and right half coloured by temperature');
viewer.prepend(renderer.domElement);
document.getElementById('loading').remove();

renderer.domElement.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  contextLost = true;
  const box = document.createElement('div');
  box.id = 'lost';
  box.innerHTML = '<p>The 3D view was paused by the browser to protect the GPU.</p><button type="button">Reload 3D</button>';
  box.querySelector('button').addEventListener('click', () => location.reload());
  viewer.append(box);
});

new IntersectionObserver(entries => { onScreen = entries[0].isIntersecting; }).observe(viewer);

// =========================================================
// Background (space and Earth), cached in a reduced-size texture
// =========================================================
const bgCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

const bgScene = new THREE.Scene();
const bgMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) }
  },
  vertexShader: backgroundVertex,
  fragmentShader: backgroundFragment,
  depthWrite: false,
  depthTest: false
});
bgScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMaterial));

const bgTarget = new THREE.WebGLRenderTarget(2, 2);
const quadScene = new THREE.Scene();
const quadMaterial = new THREE.ShaderMaterial({
  uniforms: {
    tMap: { value: bgTarget.texture },
    uDim: { value: 1 }
  },
  vertexShader: quadVertex,
  fragmentShader: quadFragment,
  depthWrite: false,
  depthTest: false
});
quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMaterial));

const BG_SCALE = mobile ? 0.5 : 0.65;   // background resolution relative to the canvas
const BG_EVERY = 8;                     // desktop: refresh every N frames (clouds drift)
let bgDirty = true;
let bgFrame = 0;

// =========================================================
// Scene, camera, lights
// =========================================================
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 3000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.enablePan = false;
controls.minDistance = 12;
controls.maxDistance = 900;

const hemi = new THREE.HemisphereLight('#e6e6e6', '#1a1a22', 0.9);
const sun = new THREE.DirectionalLight('#ffffff', 1.6);
const fill = new THREE.DirectionalLight('#d0d0d0', 0.6);
fill.position.set(-30, 20, -20);
scene.add(hemi, sun, fill);

// =========================================================
// Camera path per step
// =========================================================
const STEPS = [
  { sat: 0, lid: 0, lift: 0, ex: 0, cam: [-262, 128, 288], tgt: [0, 24, 0] },
  { sat: 1, lid: 0, lift: 0, ex: 0, cam: [50, 34, 58], tgt: [0, 6, 0] },
  { sat: 1, lid: 18, lift: 0, ex: 0, cam: [38, 56, 52], tgt: [0, 8, 0] },
  { sat: 1, lid: 60, lift: 15, ex: 0, cam: [40, 40, 54], tgt: [0, 15, 0] },
  { sat: 1, lid: 60, lift: 15, ex: 1, cam: [-34, 34, 42], tgt: [-6, 22, 0] },
  { sat: 1, lid: 60, lift: 15, ex: 1, cam: [-18, 28, 22], tgt: [-5, 23.5, 1.5] }
];

// Lighting in orbit: the Sun at the upper left of the intro shot (matches the
// background), dim bluish earthshine from below. Inside the box: studio light.
const orbitSunDir = (() => {
  const f = new THREE.Vector3(...STEPS[0].tgt).sub(new THREE.Vector3(...STEPS[0].cam)).normalize();
  const right = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, f).normalize();
  return right.multiplyScalar(-0.55).add(up.multiplyScalar(0.45)).add(f.multiplyScalar(-0.70)).normalize();
})();
const orbitSunPos = orbitSunDir.clone().multiplyScalar(300);
const boxSunPos = new THREE.Vector3(30, 50, 25);
const LIGHT = {
  orbit: { sun: 3.2, hemi: 0.28, fill: 0.0, sky: new THREE.Color('#9aa6b8'), ground: new THREE.Color('#2c4f86') },
  box: { sun: 1.6, hemi: 0.9, fill: 0.6, sky: new THREE.Color('#e6e6e6'), ground: new THREE.Color('#1a1a22') }
};

function applyLighting(s) {
  sun.position.lerpVectors(orbitSunPos, boxSunPos, s);
  sun.intensity = THREE.MathUtils.lerp(LIGHT.orbit.sun, LIGHT.box.sun, s);
  hemi.intensity = THREE.MathUtils.lerp(LIGHT.orbit.hemi, LIGHT.box.hemi, s);
  fill.intensity = THREE.MathUtils.lerp(LIGHT.orbit.fill, LIGHT.box.fill, s);
  hemi.color.copy(LIGHT.orbit.sky).lerp(LIGHT.box.sky, s);
  hemi.groundColor.copy(LIGHT.orbit.ground).lerp(LIGHT.box.ground, s);
}

// =========================================================
// Materials and helper for thermally coloured meshes
// =========================================================
const M = {
  alu: new THREE.MeshStandardMaterial({ color: '#aeb4bb', metalness: 0.85, roughness: 0.32 }),
  dark: new THREE.MeshStandardMaterial({ color: '#1d2126', metalness: 0.6, roughness: 0.45 }),
  black: new THREE.MeshStandardMaterial({ color: '#111317', metalness: 0.3, roughness: 0.6 }),
  gold: new THREE.MeshStandardMaterial({ color: '#c99a45', metalness: 1, roughness: 0.28 }),
  pcb: new THREE.MeshStandardMaterial({ color: '#1f6b45', metalness: 0.1, roughness: 0.55 }),
  substrate: new THREE.MeshStandardMaterial({ color: '#3b2f22', metalness: 0.2, roughness: 0.6 }),
  pad: new THREE.MeshStandardMaterial({ color: '#d4688c', metalness: 0, roughness: 0.8 }),
  chip: new THREE.MeshStandardMaterial({ color: '#24272c', metalness: 0.4, roughness: 0.5 })
};
const thermalMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });

// Every mesh made here has a hardware material and a temperature function
// tempAt(localPosition, T) used to paint its thermal colours.
const meshes = [];
function box(w, h, d, material, tempAt, parent, x, y, z, segments = [1, 1, 1]) {
  const geometry = new THREE.BoxGeometry(w, h, d, ...segments);
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.userData = { hw: material, tempAt };
  parent.add(mesh);
  meshes.push(mesh);
  return mesh;
}

const lerp = (a, b, u) => a + (b - a) * u;

// =========================================================
// Spacecraft
// =========================================================
const satellite = buildSatellite(scene);

// =========================================================
// SpaceVPX chassis
// =========================================================
const W = 24;
const H = 14;
const D = 18;

const chassis = new THREE.Group();
scene.add(chassis);

const wallTemp = (v, T) => lerp(T.B, T.Rl, Math.max(0, Math.min(1, (v.y - 1) / 14)));
const frontTemp = (v, T) => wallTemp({ y: v.y + H / 2 + 1 }, T);

// Baseplate and mounting panel
box(W + 2, 1, D + 2, M.alu, (v, T) => T.B, chassis, 0, 0.5, 0);
box(W + 6, 0.4, D + 4, M.dark, (v, T) => T.TRP, chassis, 0, -0.2, 0);

// Side walls with external ribs
for (const sx of [-1, 1]) {
  box(1, H, D, M.alu, wallTemp, chassis, sx * (W / 2 + 0.5), H / 2 + 1, 0, [1, 8, 1]);
  for (let i = 0; i < 6; i++) {
    box(1.4, H - 1, 0.5, M.alu, wallTemp, chassis, sx * (W / 2 + 1.6), H / 2 + 0.5, -D / 2 + 1.5 + i * (D - 3) / 5, [1, 8, 1]);
  }
}

// Front panel with connectors
const front = new THREE.Group();
front.position.set(0, H / 2 + 1, D / 2 + 0.4);
chassis.add(front);
box(W, H, 0.8, M.alu, frontTemp, front, 0, 0, 0, [1, 8, 1]);
for (let s = 0; s < 5; s++) {
  const x = -W / 2 + 2.4 + s * 4.8;
  box(1.2, 3.2, 0.6, M.black, (v, T) => T.Rl, front, x - 0.9, 2, 0.6);
  box(1.2, 2.4, 0.6, M.black, (v, T) => T.Rl, front, x + 0.9, -1.5, 0.6);
  box(0.9, 0.9, 1.0, M.gold, (v, T) => T.Rl, front, x - 0.9, -4.2, 0.7);
}

// Back panel
box(W, H, 0.8, M.alu, wallTemp, chassis, 0, H / 2 + 1, -D / 2 - 0.4, [1, 8, 1]);

// Lid with diagonal ribs
const lid = new THREE.Group();
lid.position.set(0, H + 1.4, 0);
chassis.add(lid);
box(W + 2, 0.8, D + 1.6, M.dark, (v, T) => T.Rl, lid, 0, 0, 0);
for (const sz of [-1, 1]) box(W + 2, 1.2, 0.8, M.dark, (v, T) => T.Rl, lid, 0, 0.9, sz * (D / 2 + 0.4));
for (const sx of [-1, 1]) box(0.8, 1.2, D + 1.6, M.dark, (v, T) => T.Rl, lid, sx * (W / 2 + 0.6), 0.9, 0);
for (let i = 0; i < 3; i++) {
  const zc = -D / 2 + 3 + i * 6;
  for (const sign of [-1, 1]) {
    const rib = box(Math.hypot(W, 6) - 1, 1.0, 0.6, M.dark, (v, T) => T.Rl, lid, 0, 0.9, zc);
    rib.rotation.y = sign * Math.atan2(6, W);
  }
}

// Card guides and the four other modules
const slotX = s => -W / 2 + 2.4 + s * 4.8;

function cardGuides(slot) {
  for (const y of [1.6, H + 0.4]) box(3.4, 0.9, D - 1, M.alu, (v, T) => T.Rl, chassis, slotX(slot), y, -0.2);
}

function otherModule(slot) {
  const g = new THREE.Group();
  g.position.set(slotX(slot), H / 2 + 1, -0.2);
  chassis.add(g);

  const cardTemp = (v, T) => {
    const r = TH.r;
    const q = r.p.qOthers / 4;
    const edge = T.Rl + q * r.R.wedge;
    const centre = edge + q * r.R.frame * 0.5;
    return lerp(centre, edge, (v.y / 5) ** 2);
  };
  const wedgeTemp = (v, T) => T.Rl + TH.r.p.qOthers / 4 * TH.r.R.wedge * 0.5;

  box(0.6, 10.6, D - 1.5, M.alu, cardTemp, g, -0.8, 0, 0, [1, 10, 1]);
  box(0.16, 10, D - 2, M.pcb, cardTemp, g, 0.1, 0, 0, [1, 10, 1]);
  for (const y of [-5.6, 5.6]) box(0.7, 0.6, D - 3, M.gold, wedgeTemp, g, 0.3, y, 0);
  cardGuides(slot);
}

[0, 1, 3, 4].forEach(otherModule);
cardGuides(2);

// =========================================================
// Hero module (slot 2): frame, gap pad, FPGA, PCB, wedge locks
// =========================================================
const hero = new THREE.Group();
hero.position.set(slotX(2), H / 2 + 1, -0.2);
chassis.add(hero);

const fpgaY = 0.5;
const fpgaZ = 1.5;

const frameTemp = (v, T) => {
  const u = 1 - (v.y / 5.3) ** 2;
  const d2 = (v.y - fpgaY) ** 2 + (v.z - fpgaZ) ** 2;
  return T.E + (T.F - T.E) * (0.55 * Math.max(0, u) + 0.45 * Math.exp(-d2 / 6));
};

const pcbTemp = (v, T) => {
  const u = Math.max(0, 1 - (v.y / 5) ** 2);
  const d2 = (v.y - fpgaY) ** 2 + (v.z - fpgaZ) ** 2;
  return T.E + (T.P - T.E) * u + (T.solder - T.P) * Math.exp(-d2 / 3);
};

const parts = {};

parts.frame = new THREE.Group();
hero.add(parts.frame);
box(0.6, 10.6, D - 1.5, M.alu, frameTemp, parts.frame, -0.8, 0, 0, [1, 24, 32]);
box(0.9, 10.6, 0.6, M.alu, frameTemp, parts.frame, -0.35, 0, (D - 1.5) / 2 - 0.3, [1, 12, 1]);
box(0.9, 10.6, 0.6, M.alu, frameTemp, parts.frame, -0.35, 0, -(D - 1.5) / 2 + 0.3, [1, 12, 1]);

parts.pad = new THREE.Group();
hero.add(parts.pad);
box(0.14, 3.5, 3.5, M.pad, (v, T) => (T.C + T.F) / 2, parts.pad, -0.43, fpgaY, fpgaZ);

parts.fpga = new THREE.Group();
hero.add(parts.fpga);
box(0.22, 3.4, 3.4, M.alu, (v, T) => T.C, parts.fpga, -0.25, fpgaY, fpgaZ);
box(0.12, 4.0, 4.0, M.substrate, (v, T) => T.J, parts.fpga, -0.08, fpgaY, fpgaZ);

parts.pcb = new THREE.Group();
hero.add(parts.pcb);
box(0.16, 10, D - 2, M.pcb, pcbTemp, parts.pcb, 0.1, 0, 0, [1, 24, 32]);
[
  [-3, -4.5, 1.4, 1.4],
  [3.2, -4, 1.8, 1.2],
  [-2.6, 5.5, 1.2, 2],
  [3, 5.8, 1, 1],
  [-3.6, 0.5, 0.9, 1.6]
].forEach(([y, z, h, d]) => box(0.25, h, d, M.chip, (v, T) => T.P - 1.5, parts.pcb, -0.1, y, z));
box(0.6, 8, 0.8, M.black, (v, T) => T.E, parts.pcb, 0.2, 0, -(D - 2) / 2 - 0.2);

parts.wedge = [];
for (const sy of [-1, 1]) {
  const g = new THREE.Group();
  hero.add(g);
  parts.wedge.push([g, sy]);
  box(0.7, 0.6, D - 3, M.gold, (v, T) => (T.E + T.Rl) / 2, g, 0.3, sy * 5.6, 0);
}

// Paint the thermal colours of every mesh from the current solution
function paintThermal() {
  const T = TH.r.T;
  const v = new THREE.Vector3();
  for (const mesh of meshes) {
    const pos = mesh.geometry.attributes.position;
    const col = mesh.geometry.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).add(mesh.position);
      const c = TH.colorFor(mesh.userData.tempAt(v, T));
      col.setXYZ(i, (c[0] / 255) ** 2.2, (c[1] / 255) ** 2.2, (c[2] / 255) ** 2.2);
    }
    col.needsUpdate = true;
  }
}

// =========================================================
// Step animation state
// =========================================================
const current = { sat: 0, lid: 0, lift: 0, ex: 0 };
const intro = { t0: performance.now(), duration: 6500, autoAdvance: !reduceMotion };
let cameraMove = null;

for (const type of ['pointerdown', 'keydown']) {
  addEventListener(type, () => { intro.autoAdvance = false; }, true);
}

// On narrow (portrait) screens the camera steps back so the model still fits
function stepCamera(s) {
  const fit = Math.max(1, 1.1 / camera.aspect);
  const target = new THREE.Vector3(...s.tgt);
  const position = new THREE.Vector3(...s.cam).sub(target).multiplyScalar(fit).add(target);
  return { position, target };
}

function goToStep(i) {
  if (i === 0) intro.t0 = performance.now();
  const view = stepCamera(STEPS[i]);
  cameraMove = {
    from: { p: camera.position.clone(), t: controls.target.clone() },
    to: { p: view.position, t: view.target },
    t0: performance.now(),
    duration: reduceMotion ? 0 : 700
  };
}

function applyParts() {
  lid.position.y = H + 1.4 + current.lid;
  lid.visible = current.lid < 45;
  hero.position.y = H / 2 + 1 + current.lift;

  const e = current.ex;
  parts.frame.position.x = -13 * e;
  parts.pad.position.x = -8.5 * e;
  parts.fpga.position.x = -5 * e;
  parts.pcb.position.x = 0;
  for (const [g, sy] of parts.wedge) {
    g.position.y = sy * 2.2 * e;
    g.position.x = 1.4 * e;
  }
}

// Approach in orbit: the spacecraft comes from far away near the left horizon,
// follows a gentle arc, grows and settles in the centre.
const introTarget = new THREE.Vector3(...STEPS[0].tgt);
const tmp = new THREE.Vector3();

function applyIntro(now) {
  let e = 1;
  if (TH.step === 0 && !reduceMotion) {
    const u = Math.min(1, (now - intro.t0) / intro.duration);
    e = 1 - (1 - u) ** 3;
  }
  const r = 1 - e;

  if (e < 1) {
    const sx = -0.92 * r;
    const sy = 0.16 * r + 0.07 * Math.sin(Math.PI * r);
    const dEnd = camera.position.distanceTo(introTarget);
    const dStart = 3200;
    const d = 1 / (1 / dStart + (1 / dEnd - 1 / dStart) * e);
    const ray = tmp.set(sx, sy, 0.5).unproject(camera).sub(camera.position).normalize();
    const pos = camera.position.clone().addScaledVector(ray, d).sub(introTarget);
    satellite.group.position.copy(pos);
    chassis.position.copy(pos);
  } else {
    satellite.group.position.set(0, 0, 0);
    chassis.position.set(0, 0, 0);
  }

  // Attitude: a slow yaw during the approach, then a very gentle drift in orbit
  const t = now / 1000;
  const drift = reduceMotion ? 0 : (1 - current.sat) * 0.04 * Math.sin(t * 0.25);
  const yaw = -r * 0.9 + drift;
  const roll = r * 0.12;
  satellite.group.rotation.set(0, yaw, roll);
  chassis.rotation.set(0, yaw, roll);

  if (intro.autoAdvance && TH.step === 0 && now - intro.t0 > intro.duration + 900) {
    intro.autoAdvance = false;
    TH.setStep(1);
  }
}

// =========================================================
// Labels projected from 3D
// =========================================================
const labelsEl = document.getElementById('labels');
const labels = [
  { text: T => `TRP · baseplate foot <b>${T.TRP.toFixed(0)} °C</b>`, at: () => new THREE.Vector3(W / 2, 1, D / 2), steps: [1, 2] },
  { text: T => `Card guide <b>${T.Rl.toFixed(1)} °C</b>`, at: () => new THREE.Vector3(slotX(0), H + 0.6, D / 2), steps: [2, 3] },
  { text: T => `Wedge lock <b>${((T.E + T.Rl) / 2).toFixed(1)} °C</b>`, at: () => parts.wedge[1][0].localToWorld(new THREE.Vector3(0.3, 5.9, -D / 2 + 2)), steps: [3, 4] },
  { text: T => `Card edge <b>${T.E.toFixed(1)} °C</b>`, at: () => hero.localToWorld(new THREE.Vector3(0, -5.4, D / 2 - 1)), steps: [3] },
  { text: T => `Frame <b>${T.F.toFixed(1)} °C</b>`, at: () => parts.frame.localToWorld(new THREE.Vector3(-0.8, 5.3, -4)), steps: [4] },
  { text: T => `Gap pad <b>${((T.C + T.F) / 2).toFixed(1)} °C</b>`, at: () => parts.pad.localToWorld(new THREE.Vector3(-0.43, fpgaY - 1.9, fpgaZ)), steps: [4] },
  { text: T => `FPGA junction <b>${T.J.toFixed(1)} °C</b>`, at: () => parts.fpga.localToWorld(new THREE.Vector3(-0.1, fpgaY + 2.2, fpgaZ)), steps: [4, 5] },
  { text: T => `Solder joint <b>${T.solder.toFixed(1)} °C</b>`, at: () => parts.pcb.localToWorld(new THREE.Vector3(0, fpgaY - 2.4, fpgaZ + 1)), steps: [5] },
  { text: T => `PCB planes <b>${T.P.toFixed(1)} °C</b>`, at: () => parts.pcb.localToWorld(new THREE.Vector3(0.1, -3.5, -5)), steps: [4, 5] }
];

labels.forEach(l => {
  l.el = document.createElement('div');
  l.el.className = 'lb';
  labelsEl.append(l.el);
});

function refreshLabels() {
  labels.forEach(l => { l.el.innerHTML = l.text(TH.r.T); });
}

const projected = new THREE.Vector3();
function placeLabels(w, h) {
  for (const l of labels) {
    const visible = l.steps.includes(TH.step) && !cameraMove;
    if (!visible) {
      l.el.style.opacity = 0;
      continue;
    }
    projected.copy(l.at()).project(camera);
    const x = (projected.x + 1) / 2 * w;
    const y = (1 - projected.y) / 2 * h;
    const inside = projected.z < 1 && x > 20 && x < w - 20 && y > 30 && y < h - 10;
    l.el.style.left = x + 'px';
    l.el.style.top = y + 'px';
    l.el.style.opacity = inside ? 1 : 0;
  }
}

// =========================================================
// Split view: divider and view buttons
// =========================================================
const divider = document.getElementById('divider');
const viewButtons = document.querySelectorAll('[data-view]');
let split = 0.5;
let shownSplit = 1;
let dragging = false;

function setSplit(x) {
  split = Math.max(0, Math.min(1, x));
  divider.setAttribute('aria-valuenow', Math.round(split * 100));
}

function setMode(mode, keepSplit) {
  viewButtons.forEach(b => b.setAttribute('aria-pressed', b.dataset.view === mode));
  if (!keepSplit) setSplit(mode === 'hw' ? 1 : mode === 'th' ? 0 : 0.5);
  divider.style.display = mode === 'split' ? '' : 'none';
}

divider.addEventListener('pointerdown', e => {
  dragging = true;
  divider.setPointerCapture(e.pointerId);
  e.stopPropagation();
});
divider.addEventListener('pointermove', e => {
  if (!dragging) return;
  const rect = viewer.getBoundingClientRect();
  setSplit((e.clientX - rect.left) / rect.width);
  setMode('split', true);
});
divider.addEventListener('pointerup', () => { dragging = false; });
divider.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft') setSplit(split - 0.05);
  if (e.key === 'ArrowRight') setSplit(split + 0.05);
});
viewButtons.forEach(b => b.addEventListener('click', () => setMode(b.dataset.view)));
setSplit(0.5);

// =========================================================
// Resize, model updates, start
// =========================================================
let lastAspect = 0;
function resize() {
  const w = viewer.clientWidth;
  const h = viewer.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  // Reframe when the shape changes noticeably (rotating a phone, full screen)
  if (lastAspect && Math.abs(camera.aspect - lastAspect) > 0.15) goToStep(TH.step);
  lastAspect = camera.aspect;
}
new ResizeObserver(resize).observe(viewer);
resize();

TH.listeners.push((r, stepChanged) => {
  if (stepChanged) goToStep(TH.step);
  else paintThermal();
  refreshLabels();
});

paintThermal();
refreshLabels();
const startView = stepCamera(STEPS[0]);
camera.position.copy(startView.position);
controls.target.copy(startView.target);
intro.t0 = performance.now();

// =========================================================
// Render loop
// =========================================================
const easeInOut = u => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
let last = performance.now();

function renderBackground(w, h, now) {
  const pr = renderer.getPixelRatio();
  const bw = Math.max(2, Math.round(w * pr * BG_SCALE));
  const bh = Math.max(2, Math.round(h * pr * BG_SCALE));
  if (bgTarget.width !== bw || bgTarget.height !== bh) {
    bgTarget.setSize(bw, bh);
    bgDirty = true;
  }
  if (!reduceMotion && !mobile && ++bgFrame % BG_EVERY === 0) bgDirty = true;
  if (!bgDirty) return;

  bgDirty = false;
  bgMaterial.uniforms.uRes.value.set(bw, bh);
  if (!reduceMotion && !mobile) bgMaterial.uniforms.uTime.value = now / 1000;
  renderer.setScissorTest(false);
  renderer.setRenderTarget(bgTarget);
  renderer.render(bgScene, bgCamera);
  renderer.setRenderTarget(null);
}

function renderPass(x0, x1, h, thermal) {
  renderer.setScissor(x0, 0, x1 - x0, h);
  renderer.clear();
  quadMaterial.uniforms.uDim.value = thermal ? 0.35 : 1;
  renderer.render(quadScene, bgCamera);
  renderer.clearDepth();
  meshes.forEach(m => { m.material = thermal ? thermalMaterial : m.userData.hw; });
  renderer.render(scene, camera);
}

function frame(now) {
  requestAnimationFrame(frame);
  if (contextLost || document.hidden || !onScreen) {
    last = now;
    return;
  }

  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  // Ease every animated quantity towards the current step
  const target = STEPS[TH.step];
  const k = reduceMotion ? 1 : 1 - Math.exp(-dt * 6.4);
  for (const key of ['sat', 'lid', 'lift', 'ex']) current[key] += (target[key] - current[key]) * k;
  applyParts();
  applyLighting(current.sat);

  if (cameraMove) {
    const u = cameraMove.duration ? Math.min(1, (now - cameraMove.t0) / cameraMove.duration) : 1;
    const e = easeInOut(u);
    camera.position.lerpVectors(cameraMove.from.p, cameraMove.to.p, e);
    controls.target.lerpVectors(cameraMove.from.t, cameraMove.to.t, e);
    if (u >= 1) cameraMove = null;
  }
  controls.update();

  const wantSplit = TH.step === 0 ? 1 : split;
  shownSplit = reduceMotion ? wantSplit : shownSplit + (wantSplit - shownSplit) * k;
  divider.style.left = (shownSplit * 100) + '%';

  satellite.open(current.sat);
  if (!reduceMotion) satellite.update(now / 1000);
  applyIntro(now);

  const w = viewer.clientWidth;
  const h = viewer.clientHeight;
  const sx = Math.round(shownSplit * w);

  renderBackground(w, h, now);
  renderer.setScissorTest(true);
  renderer.setViewport(0, 0, w, h);
  if (sx > 0) renderPass(0, sx, h, false);
  if (sx < w) renderPass(sx, w, h, true);

  scene.updateMatrixWorld();
  placeLabels(w, h);
}

requestAnimationFrame(frame);
