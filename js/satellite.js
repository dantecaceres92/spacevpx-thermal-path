/**
 * Generic LEO spacecraft built from simple shapes and procedural textures:
 * gold and silver multi-layer insulation, an OSR radiator, deployable solar
 * wings, a high-gain dish, star trackers, thrusters and a launch adapter ring.
 *
 * The avionics chassis sits inside the bus. open(o) lifts the top panel,
 * pushes the walls out and fades the whole spacecraft (o from 0 to 1).
 */
import * as THREE from 'three';

// ---------- Procedural textures ----------
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function seededRandom(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function toTexture(canvas, repeatX = 1, repeatY = 1, colour = true) {
  const t = new THREE.CanvasTexture(canvas);
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 4;
  return t;
}

// Crinkled multi-layer insulation: facets of foil, creases and taped seams
function mliTextures(palette, seed) {
  const size = 512;
  const [colourCanvas, g] = makeCanvas(size, size);
  const [bumpCanvas, b] = makeCanvas(size, size);
  const rnd = seededRandom(seed);

  g.fillStyle = palette[0];
  g.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);

  for (let i = 0; i < 1100; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 8 + rnd() * 46;
    const sides = 3 + Math.floor(rnd() * 3);
    const shade = Math.floor(rnd() * palette.length);
    const level = Math.floor(70 + rnd() * 120);

    g.beginPath();
    b.beginPath();
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2 + rnd() * 0.9;
      const px = x + Math.cos(a) * r * (0.5 + rnd() * 0.6);
      const py = y + Math.sin(a) * r * (0.5 + rnd() * 0.6);
      if (k === 0) { g.moveTo(px, py); b.moveTo(px, py); } else { g.lineTo(px, py); b.lineTo(px, py); }
    }
    g.closePath();
    b.closePath();
    g.globalAlpha = 0.22;
    g.fillStyle = palette[shade];
    g.fill();
    b.globalAlpha = 0.35;
    b.fillStyle = `rgb(${level},${level},${level})`;
    b.fill();
  }

  // Creases
  g.globalAlpha = 0.35;
  b.globalAlpha = 0.6;
  for (let i = 0; i < 160; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const a = rnd() * Math.PI;
    const len = 20 + rnd() * 90;
    const light = rnd() < 0.5;
    g.strokeStyle = light ? 'rgba(255,240,200,0.8)' : 'rgba(40,25,5,0.7)';
    b.strokeStyle = light ? '#d0d0d0' : '#303030';
    g.lineWidth = b.lineWidth = 0.8 + rnd() * 1.2;
    for (const ctx of [g, b]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
    }
  }

  // Taped seams between blankets
  g.globalAlpha = 0.55;
  g.fillStyle = palette[palette.length - 1];
  g.fillRect(0, size / 2 - 5, size, 10);
  g.fillRect(size / 2 - 5, 0, 10, size);
  g.globalAlpha = 1;
  b.globalAlpha = 1;

  return { map: toTexture(colourCanvas), bump: toTexture(bumpCanvas, 1, 1, false) };
}

// Optical solar reflector tiles on the radiator
function radiatorTexture() {
  const size = 512;
  const [canvas, g] = makeCanvas(size, size);
  const rnd = seededRandom(11);
  g.fillStyle = '#6f757c';
  g.fillRect(0, 0, size, size);
  const tile = 32;
  for (let y = 0; y < size; y += tile) {
    for (let x = 0; x < size; x += tile) {
      const v = Math.floor(205 + rnd() * 30);
      g.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
      g.fillRect(x + 1, y + 1, tile - 2, tile - 2);
    }
  }
  return toTexture(canvas, 2, 2);
}

// Solar array panel: cells with busbars and fingers, aluminium frame
function solarCellTexture() {
  const [canvas, g] = makeCanvas(1024, 864);
  g.fillStyle = '#b8bcc2';
  g.fillRect(0, 0, 1024, 864);
  g.fillStyle = '#c9ccd2';
  g.fillRect(14, 14, 996, 836);

  const cols = 8;
  const rowsN = 6;
  const cw = (996 - 6) / cols;
  const ch = (836 - 6) / rowsN;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rowsN; j++) {
      const x = 17 + i * cw;
      const y = 17 + j * ch;
      const grad = g.createLinearGradient(x, y, x + cw, y + ch);
      grad.addColorStop(0, '#1b2c58');
      grad.addColorStop(0.5, '#0f1a38');
      grad.addColorStop(1, '#16244a');
      g.fillStyle = grad;
      g.fillRect(x, y, cw - 6, ch - 6);

      g.fillStyle = 'rgba(190,200,220,0.08)';
      for (let k = 6; k < ch - 6; k += 6) g.fillRect(x, y + k, cw - 6, 1);
      g.fillStyle = 'rgba(210,215,225,0.55)';
      g.fillRect(x + (cw - 6) * 0.33, y, 2, ch - 6);
      g.fillRect(x + (cw - 6) * 0.66, y, 2, ch - 6);
    }
  }
  return toTexture(canvas);
}

function panelBackTexture() {
  const [canvas, g] = makeCanvas(256, 256);
  g.fillStyle = '#2c2f34';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#4a4f56';
  g.lineWidth = 3;
  for (let i = 0; i <= 256; i += 64) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke();
  }
  return toTexture(canvas, 2, 2);
}

// ---------- Spacecraft ----------
export function buildSatellite(scene) {
  const group = new THREE.Group();
  scene.add(group);

  const materials = [];
  const mat = options => {
    const m = new THREE.MeshStandardMaterial(Object.assign({ transparent: true, envMapIntensity: 0.6 }, options));
    materials.push(m);
    return m;
  };

  const gold = mliTextures(['#d39d34', '#efc35a', '#b4822c', '#fadf86', '#c4923a'], 7);
  const silver = mliTextures(['#a9adb3', '#cfd3d8', '#868b92', '#e6e8eb', '#9a9fa6'], 13);

  const M = {
    mliGold: mat({ map: gold.map, bumpMap: gold.bump, bumpScale: 1.0, metalness: 1, roughness: 0.28, envMapIntensity: 1.1 }),
    mliSilver: mat({ map: silver.map, bumpMap: silver.bump, bumpScale: 1.0, metalness: 1, roughness: 0.28, envMapIntensity: 1.1 }),
    radiator: mat({ map: radiatorTexture(), metalness: 0.25, roughness: 0.14 }),
    frame: mat({ color: '#9aa0a8', metalness: 0.9, roughness: 0.35 }),
    dark: mat({ color: '#17191d', metalness: 0.4, roughness: 0.55 }),
    black: mat({ color: '#08090b', metalness: 0.2, roughness: 0.7 }),
    glass: mat({ color: '#0b1a2a', metalness: 1, roughness: 0.05 }),
    white: mat({ color: '#e8e9eb', metalness: 0.05, roughness: 0.55 }),
    whiteBack: mat({ color: '#bfc3c8', metalness: 0.6, roughness: 0.4, side: THREE.BackSide }),
    goldMetal: mat({ color: '#c99a45', metalness: 1, roughness: 0.25 }),
    nozzle: mat({ color: '#6b6e73', metalness: 1, roughness: 0.3, side: THREE.DoubleSide }),
    cells: mat({ map: solarCellTexture(), metalness: 0.35, roughness: 0.2 }),
    panelBack: mat({ map: panelBackTexture(), metalness: 0.3, roughness: 0.6 })
  };

  const add = (geometry, material, x, y, z, parent = group) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const boxG = (w, h, d) => new THREE.BoxGeometry(w, h, d);

  // Bus dimensions (the avionics chassis sits on the floor at y = 0)
  const S = 70;
  const H = 62;
  const y0 = -1.6;
  const yc = y0 + H / 2;

  // Floor panel
  add(boxG(S, 1.2, S), M.dark, 0, -1.0, 0);

  // Walls: gold MLI on three sides, OSR radiator on +x
  const walls = [];
  const wall = (geometry, material, x, z, nx, nz) => {
    const m = add(geometry, material, x, yc, z);
    walls.push({ mesh: m, x, z, nx, nz });
    return m;
  };
  wall(boxG(1, H, S), M.radiator, S / 2, 0, 1, 0);
  wall(boxG(1, H, S), M.mliGold, -S / 2, 0, -1, 0);
  wall(boxG(S, H, 1), M.mliGold, 0, S / 2, 0, 1);
  wall(boxG(S, H, 1), M.mliGold, 0, -S / 2, 0, -1);

  // Corner frame members
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const m = add(boxG(1.8, H + 1, 1.8), M.frame, sx * S / 2, yc, sz * S / 2);
      walls.push({ mesh: m, x: sx * S / 2, z: sz * S / 2, nx: sx * 0.7, nz: sz * 0.7 });
    }
  }

  // Equipment on the side walls: patch antennas and sun sensors
  const sideKit = new THREE.Group();
  group.add(sideKit);
  for (const sz of [-1, 1]) {
    const z = sz * (S / 2 + 1.2);
    add(boxG(6, 6, 0.8), M.white, -18, 46, z, sideKit);
    add(boxG(3, 3, 1.6), M.dark, 20, 12, z, sideKit);
    add(boxG(1.6, 1.6, 0.6), M.glass, 20, 12, z + sz * 1.0, sideKit);
    add(boxG(10, 14, 2.4), M.mliSilver, 4, 26, z + sz * 0.6, sideKit);
  }

  // Thrusters at the lower corners of the radiator side
  for (const sz of [-1, 1]) {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 2.0, 4, 16, 1, true), M.nozzle);
    nozzle.rotation.z = Math.PI / 2;
    nozzle.position.set(S / 2 + 3, 4, sz * 26);
    sideKit.add(nozzle);
    add(boxG(3, 3, 3), M.mliGold, S / 2 + 1.5, 4, sz * 26, sideKit);
  }

  // Launch adapter ring under the bus
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(20, 23, 5, 64, 1, true), M.frame);
  ring.position.set(0, y0 - 2.5, 0);
  sideKit.add(ring);
  const ringLip = new THREE.Mesh(new THREE.TorusGeometry(23, 0.8, 8, 64), M.frame);
  ringLip.rotation.x = Math.PI / 2;
  ringLip.position.set(0, y0 - 5, 0);
  sideKit.add(ringLip);

  // Top panel: radiator, star trackers, GPS patch, magnetometer boom
  const top = new THREE.Group();
  top.position.y = y0 + H;
  group.add(top);
  add(boxG(S + 1.8, 1.2, S + 1.8), M.radiator, 0, 0, 0, top);

  for (const [x, z, tilt] of [[-16, -14, 0.35], [-6, -22, -0.35]]) {
    const tracker = new THREE.Group();
    tracker.position.set(x, 3.5, z);
    tracker.rotation.set(tilt, 0, 0.3);
    top.add(tracker);
    add(new THREE.CylinderGeometry(2.2, 2.2, 5, 24), M.black, 0, 0, 0, tracker);
    add(new THREE.CylinderGeometry(3.4, 2.2, 3.5, 24, 1, true), M.dark, 0, 4.2, 0, tracker);
    add(new THREE.CylinderGeometry(1.6, 1.6, 0.3, 24), M.glass, 0, 2.6, 0, tracker);
    add(boxG(5, 1.2, 5), M.frame, 0, -3, 0, tracker);
  }
  add(boxG(5, 0.8, 5), M.white, 18, 1, 18, top);
  add(boxG(8, 3, 6), M.mliGold, 16, 2, -10, top);

  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 60, 8), M.frame);
  boom.position.set(24, 30, -24);
  top.add(boom);
  add(boxG(2.4, 2.4, 2.4), M.white, 24, 60.5, -24, top);

  // Solar wings on ±z, three panels each, tracking the Sun about the wing axis
  const wings = [];
  for (const sz of [-1, 1]) {
    const yoke = new THREE.Group();
    yoke.position.set(0, 30, sz * (S / 2 + 1));
    group.add(yoke);

    for (const dx of [-6, 6]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 13, 8), M.frame);
      rod.rotation.x = Math.PI / 2;
      rod.position.set(dx, 0, sz * 6.5);
      yoke.add(rod);
    }
    add(boxG(4, 4, 3), M.dark, 0, 0, sz * 1.5, yoke);

    const wing = new THREE.Group();
    wing.position.z = sz * 13;
    yoke.add(wing);
    wings.push(wing);

    for (let i = 0; i < 3; i++) {
      const z = sz * (16 + i * 31.5);
      const panel = new THREE.Mesh(boxG(36, 0.7, 30), [M.frame, M.frame, M.cells, M.panelBack, M.frame, M.frame]);
      panel.position.set(0, 0, z);
      wing.add(panel);
      if (i < 2) {
        for (const hx of [-12, 12]) add(boxG(2, 1.4, 2), M.frame, hx, 0, z + sz * 15.75, wing);
      }
    }
  }

  // High-gain antenna on -x: white dish, gold feed on three struts
  const dish = new THREE.Group();
  dish.position.set(-S / 2 - 16, 30, 6);
  group.add(dish);

  const profile = [];
  for (let i = 0; i <= 32; i++) {
    const r = 24 * i / 32;
    profile.push(new THREE.Vector2(r, r * r / 48));
  }
  const bowlFront = new THREE.Mesh(new THREE.LatheGeometry(profile, 64), M.white);
  const bowlBack = new THREE.Mesh(new THREE.LatheGeometry(profile, 64), M.whiteBack);
  for (const bowl of [bowlFront, bowlBack]) {
    bowl.rotation.z = Math.PI / 2;
    dish.add(bowl);
  }
  const rim = new THREE.Mesh(new THREE.TorusGeometry(24, 0.5, 8, 64), M.frame);
  rim.rotation.y = Math.PI / 2;
  rim.position.x = -12;
  dish.add(rim);

  const arm = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 16, 12), M.frame);
  arm.rotation.z = Math.PI / 2;
  arm.position.x = 8;
  dish.add(arm);
  add(boxG(4, 5, 5), M.dark, 14, 0, 0, dish);

  const focus = new THREE.Vector3(-14, 0, 0);
  for (let k = 0; k < 3; k++) {
    const a = k * 2 * Math.PI / 3;
    const rimPoint = new THREE.Vector3(-12, Math.cos(a) * 23, Math.sin(a) * 23);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, rimPoint.distanceTo(focus), 8), M.frame);
    strut.position.copy(rimPoint).add(focus).multiplyScalar(0.5);
    strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), focus.clone().sub(rimPoint).normalize());
    dish.add(strut);
  }
  const horn = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.6, 5, 20), M.goldMetal);
  horn.rotation.z = Math.PI / 2;
  horn.position.copy(focus);
  dish.add(horn);

  // ---------- Animation hooks ----------
  function open(o) {
    const fade = Math.max(0, 1 - o * 1.6);
    materials.forEach(m => {
      m.opacity = fade;
      m.depthWrite = fade > 0.98;
    });
    group.visible = fade > 0.01;
    top.position.y = y0 + H + o * 70;
    walls.forEach(w => w.mesh.position.set(w.x + w.nx * o * 30, yc, w.z + w.nz * o * 30));
    sideKit.position.y = -o * 20;
  }

  function update(t) {
    wings.forEach((w, i) => { w.rotation.z = 0.45 + 0.06 * Math.sin(t * 0.12 + i); });
    dish.rotation.y = 0.04 * Math.sin(t * 0.08);
  }

  return { group, open, update };
}
