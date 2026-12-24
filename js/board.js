/**
 * Board designer: drag components on a 3U board and watch the PCB temperature
 * map and every component's solder-joint and junction margins update live.
 *
 * The card-edge temperature comes from the box model (TRP, walls, wedge locks)
 * using this board's total power, so both models stay linked.
 */
(() => {
  const TH = window.TH;
  const { BOARD, NX, NY, STANDOFFS, solveBoard, viaEfficiency, screwPosition } = window.BoardModel;
  const $ = id => document.getElementById(id);
  const f1 = x => x.toFixed(1);

  // ---------- Component library ----------
  const LIBRARY = {
    fpga: { name: 'FPGA', label: 'FCBGA 35 mm', w: 35, h: 35, power: 18, mount: 'bga', rjb: 1.25, rjc: 0.30, gapPad: true, kPad: 1.5, tjLimit: 110 },
    ddr: { name: 'DDR', label: 'BGA 10×13 mm', w: 10, h: 13, power: 1.0, mount: 'bga', rjb: 8, rjc: 3, gapPad: false, kPad: 1.5, tjLimit: 105 },
    pol: { name: 'POL', label: 'QFN 6×6, exposed pad', w: 6, h: 6, power: 1.0, mount: 'pad', rjc: 2.0, padW: 4.5, padH: 4.5, vias: 25, viaDist: 0, tjLimit: 110 },
    ldo: { name: 'LDO', label: 'SOT-223, soldered tab', w: 6.5, h: 7, power: 0.5, mount: 'pad', rjc: 5, padW: 3, padH: 6.5, vias: 9, viaDist: 0, tjLimit: 110 },
    drv: { name: 'DRV', label: 'SOIC-8, gull-wing', w: 5, h: 6, power: 0.4, mount: 'leaded', rjl: 35, leads: 8, leadLen: 1.0, leadW: 0.4, leadT: 0.2, leadK: 260, tjLimit: 110 }
  };

  const MOUNT_NAMES = { bga: 'BGA', pad: 'Exposed pad', leaded: 'Leaded' };
  const LIMITS = { power: 200, vias: 100 };

  const DEFAULT_LAYOUT = [
    ['fpga', 'FPGA', 70, 50],
    ['ddr', 'DDR1', 108, 36],
    ['ddr', 'DDR2', 108, 64],
    ['pol', 'POL1', 28, 12],
    ['pol', 'POL2', 28, 88],
    ['ldo', 'LDO', 135, 20],
    ['drv', 'DRV', 140, 75]
  ];

  let components = [];
  let selectedId = null;
  let solution = null;
  let layer = 'pcb';
  let dirty = true;
  let options = { kxy: 30 };    // board-level settings (copper planes)

  // Versions let the advisor know when its results are out of date:
  // layoutVersion changes with anything, contextVersion with anything except
  // moving the selected part.
  let layoutVersion = 0;
  let contextVersion = 0;
  const changed = (contextToo = true) => {
    dirty = true;
    layoutVersion++;
    if (contextToo) contextVersion++;
  };

  function makeComponent(type, id, x, y) {
    return Object.assign({ type, id, x, y, solderLimit: 85 }, structuredClone(LIBRARY[type]));
  }

  function resetLayout() {
    components = DEFAULT_LAYOUT.map(([type, id, x, y]) => makeComponent(type, id, x, y));
    selectedId = 'POL1';
    options = { kxy: 30 };
    $('boardCopper').value = '30';
    solution = null;
    changed();
    renderDetails();
  }

  function nextId(type) {
    const base = LIBRARY[type].name;
    let n = 1;
    while (components.some(c => c.id === base + n)) n++;
    return base + n;
  }

  // Keep a component inside the board, clear of the wedge-lock edges
  function clampPosition(c) {
    const m = 2;
    c.x = Math.min(BOARD.length - c.w / 2 - m, Math.max(c.w / 2 + m, c.x));
    c.y = Math.min(BOARD.height - c.h / 2 - m, Math.max(c.h / 2 + m, c.y));
  }

  // ---------- Card-edge temperature from the box model ----------
  function boardPower(list = components) {
    return list.reduce((sum, c) => sum + c.power, 0);
  }

  function edgeTemperature(list = components) {
    const r = TH.r;
    const q = boardPower(list);
    const tGuide = r.p.trp + (q + r.p.qOthers) * r.R.wall;
    return tGuide + q * r.R.wedge;
  }

  // ---------- Solve ----------
  function solve() {
    if (!TH.r) return;
    solution = solveBoard(components, edgeTemperature(), solution, options);
    dirty = false;
  }

  // ---------- Canvas drawing ----------
  const canvas = $('boardCanvas');
  const ctx = canvas.getContext('2d');
  const heat = document.createElement('canvas');
  heat.width = NX;
  heat.height = NY;
  const heatCtx = heat.getContext('2d');
  const heatImage = heatCtx.createImageData(NX, NY);

  const EDGE = 16; // px reserved for each wedge-lock strip
  let view = { w: 0, h: 0, scale: 1, ox: 0, oy: 0 };

  function sizeCanvas() {
    const w = canvas.parentElement.clientWidth;
    const boardH = w * BOARD.height / BOARD.length;
    const h = boardH + 2 * EDGE;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    view = { w, h, scale: w / BOARD.length, ox: 0, oy: EDGE };
  }

  const toPx = (x, y) => [view.ox + x * view.scale, view.oy + y * view.scale];
  const toMm = (px, py) => [(px - view.ox) / view.scale, (py - view.oy) / view.scale];

  function draw() {
    if (!solution) return;
    const field = layer === 'pcb' ? solution.pcb : solution.frame;

    for (let i = 0; i < NX * NY; i++) {
      const c = TH.colorFor(field[i]);
      heatImage.data[i * 4] = c[0];
      heatImage.data[i * 4 + 1] = c[1];
      heatImage.data[i * 4 + 2] = c[2];
      heatImage.data[i * 4 + 3] = 255;
    }
    heatCtx.putImageData(heatImage, 0, 0);

    ctx.clearRect(0, 0, view.w, view.h);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(heat, view.ox, view.oy, BOARD.length * view.scale, BOARD.height * view.scale);

    // Wedge-lock edges
    ctx.fillStyle = '#c99a45';
    ctx.fillRect(0, 0, view.w, EDGE - 4);
    ctx.fillRect(0, view.h - EDGE + 4, view.w, EDGE - 4);
    ctx.fillStyle = '#0a0a0a';
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const edgeText = `Wedge-lock edge · ${f1(solution.tEdge)} °C`;
    ctx.fillText(edgeText, view.w / 2, (EDGE - 4) / 2);
    ctx.fillText(edgeText, view.w / 2, view.h - (EDGE - 4) / 2);

    // Standoffs (extra screws filled)
    ctx.lineWidth = 1;
    const screws = STANDOFFS.map(p => [p, false]).concat(components.filter(c => c.screw).map(c => [screwPosition(c), true]));
    for (const [[x, y], extra] of screws) {
      const [px, py] = toPx(x, y);
      ctx.beginPath();
      ctx.arc(px, py, extra ? 3.5 : 3, 0, Math.PI * 2);
      ctx.strokeStyle = extra ? '#ffffff' : 'rgba(255,255,255,0.55)';
      ctx.stroke();
      if (extra) {
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    }

    // Frame bosses (dashed outline around the part)
    ctx.strokeStyle = 'rgba(92,200,255,0.9)';
    ctx.setLineDash([3, 3]);
    for (const c of components.filter(x => x.boss)) {
      const [px, py] = toPx(c.x - c.w / 2 - 2, c.y - c.h / 2 - 2);
      ctx.strokeRect(px, py, (c.w + 4) * view.scale, (c.h + 4) * view.scale);
    }
    ctx.setLineDash([]);

    if (overlay) overlay(ctx, toPx, view);

    // Components
    const results = Object.fromEntries(solution.results.map(r => [r.id, r]));
    for (const c of components) {
      const [px, py] = toPx(c.x - c.w / 2, c.y - c.h / 2);
      const w = c.w * view.scale;
      const h = c.h * view.scale;
      const r = results[c.id];
      const worst = r ? Math.min(r.marginSolder, r.marginJunction) : 10;
      const selected = c.id === selectedId;

      ctx.fillStyle = 'rgba(15,15,15,0.88)';
      ctx.fillRect(px, py, w, h);
      ctx.lineWidth = selected ? 2.5 : 1.2;
      ctx.strokeStyle = worst < 0 ? '#ff4d5e' : worst < 5 ? '#ffb020' : 'rgba(255,255,255,0.75)';
      if (selected) ctx.setLineDash([5, 3]);
      ctx.strokeRect(px, py, w, h);
      ctx.setLineDash([]);

      ctx.fillStyle = '#ffffff';
      ctx.font = `${c.w > 20 ? 13 : 11}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (w > 34) {
        ctx.fillText(c.id, px + w / 2, py + h / 2 - (c.w > 20 ? 8 : 0));
        if (c.w > 20 && r) ctx.fillText(`${f1(r.tj)} °C`, px + w / 2, py + h / 2 + 9);
      } else {
        ctx.fillText(c.id, px + w / 2, py - 8);
      }
    }
  }

  // ---------- Table and summary ----------
  const status = m => (m < 0 ? 'bad' : m < 5 ? 'warn' : 'ok');

  function renderTable() {
    if (!solution) return;
    const byId = Object.fromEntries(components.map(c => [c.id, c]));
    const rows = solution.results
      .slice()
      .sort((a, b) => Math.min(a.marginSolder, a.marginJunction) - Math.min(b.marginSolder, b.marginJunction));

    $('boardRows').innerHTML = rows.map(r => {
      const c = byId[r.id];
      return `
        <tr data-id="${c.id}" class="${c.id === selectedId ? 'sel' : ''}" tabindex="0">
          <td>${c.id}</td>
          <td>${MOUNT_NAMES[c.mount]}</td>
          <td>${f1(c.power)}</td>
          <td>${f1(r.tSolder)}</td>
          <td class="${status(r.marginSolder)}">${f1(r.marginSolder)}</td>
          <td>${f1(r.tj)}</td>
          <td class="${status(r.marginJunction)}">${f1(r.marginJunction)}</td>
        </tr>`;
    }).join('');

    const worst = rows[0];
    const worstMargin = Math.min(worst.marginSolder, worst.marginJunction);
    const limiting = worst.marginSolder <= worst.marginJunction ? 'solder joint' : 'junction';
    $('boardSummary').textContent =
      `Board total ${f1(boardPower())} W · card edge ${f1(solution.tEdge)} °C (box model) · PCB maximum ${f1(solution.tMax)} °C. ` +
      (worstMargin < 0
        ? `${worst.id} exceeds its ${limiting} limit by ${f1(-worstMargin)} K.`
        : `Tightest: ${worst.id} ${limiting}, ${f1(worstMargin)} K of margin.`);
  }

  // ---------- Details of the selected component ----------
  function renderDetails() {
    const c = components.find(x => x.id === selectedId);
    const box = $('boardDetails');
    if (!c) {
      box.innerHTML = '<p class="note">Select a component on the board or in the table.</p>';
      return;
    }

    let extra = '';
    if (c.mount === 'pad') {
      const eta = Math.round(viaEfficiency(c.viaDist) * 100);
      extra = `
        <div class="bd-field">
          <label for="bdVias">Thermal vias under the pad</label>
          <input id="bdVias" type="number" min="0" max="${LIMITS.vias}" step="1" value="${c.vias}">
          <span class="bd-error" id="bdViasError" aria-live="polite"></span>
        </div>
        <div class="bd-field">
          <label for="bdViaDist">Via distance from the pad edge (mm) · efficiency <output id="bdEta">${eta}</output>%</label>
          <input id="bdViaDist" type="range" min="0" max="5" step="0.25" value="${c.viaDist}">
        </div>`;
    } else if (c.mount === 'bga') {
      extra = `
        <label class="bd-check">
          <input id="bdGap" type="checkbox" ${c.gapPad ? 'checked' : ''}>
          Lid tied to the frame with a gap pad
        </label>`;
    } else {
      extra = `<p class="note">${c.leads} leads in parallel carry the heat to the board.</p>`;
    }

    extra += `
      <label class="bd-check">
        <input id="bdBoss" type="checkbox" ${c.boss ? 'checked' : ''}>
        Frame boss with a gap pad under it
      </label>
      <label class="bd-check">
        <input id="bdScrew" type="checkbox" ${c.screw ? 'checked' : ''}>
        Extra screw to the frame beside it
      </label>`;

    box.innerHTML = `
      <div class="bd-head">
        <div>
          <b>${c.id}</b>
          <span>${c.label}</span>
        </div>
        <button type="button" class="small" id="bdDelete">Remove</button>
      </div>
      <div class="bd-field">
        <label for="bdPower">Power (W)</label>
        <input id="bdPower" type="number" min="0" max="${LIMITS.power}" step="0.1" value="${c.power}">
        <span class="bd-error" id="bdPowerError" aria-live="polite"></span>
      </div>
      ${extra}`;

    // Numeric fields: the value used is always the value shown. Out-of-range
    // entries are flagged and, when the field is left, set back to the limit.
    const numberInput = (id, key, max, unit) => {
      const el = $(id);
      const err = $(id + 'Error');
      if (!el) return;
      el.addEventListener('input', () => {
        const v = parseFloat(el.value);
        if (!Number.isFinite(v) || v < 0) {
          err.textContent = 'Enter a number of 0 or more';
          return;
        }
        if (v > max) {
          err.textContent = `Maximum ${max} ${unit}; using ${max} ${unit}`;
          c[key] = max;
        } else {
          err.textContent = '';
          c[key] = key === 'vias' ? Math.round(v) : v;
        }
        changed();
      });
      el.addEventListener('change', () => {
        el.value = c[key];
        err.textContent = '';
      });
    };
    numberInput('bdPower', 'power', LIMITS.power, 'W');
    numberInput('bdVias', 'vias', LIMITS.vias, 'vias');

    const dist = $('bdViaDist');
    if (dist) {
      dist.addEventListener('input', () => {
        c.viaDist = parseFloat(dist.value);
        $('bdEta').textContent = Math.round(viaEfficiency(c.viaDist) * 100);
        changed();
      });
    }
    const toggle = (id, key) => {
      const el = $(id);
      if (el) el.addEventListener('change', () => { c[key] = el.checked; changed(); });
    };
    toggle('bdGap', 'gapPad');
    toggle('bdBoss', 'boss');
    toggle('bdScrew', 'screw');

    $('bdDelete').addEventListener('click', () => {
      components = components.filter(x => x.id !== c.id);
      selectedId = components.length ? components[0].id : null;
      solution = null;
      changed();
      renderDetails();
    });
  }

  function select(id) {
    selectedId = id;
    contextVersion++;
    layoutVersion++;
    renderDetails();
    draw();
    renderTable();
    notify();
  }

  // ---------- Pointer interaction ----------
  let drag = null;

  function hit(px, py) {
    const [x, y] = toMm(px, py);
    for (let i = components.length - 1; i >= 0; i--) {
      const c = components[i];
      if (Math.abs(x - c.x) <= c.w / 2 + 1 && Math.abs(y - c.y) <= c.h / 2 + 1) return c;
    }
    return null;
  }

  function localPoint(e) {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  canvas.addEventListener('pointerdown', e => {
    const [px, py] = localPoint(e);
    const c = hit(px, py);
    if (!c) return;
    const [x, y] = toMm(px, py);
    drag = { c, dx: x - c.x, dy: y - c.y };
    canvas.setPointerCapture(e.pointerId);
    if (selectedId !== c.id) select(c.id);
    e.preventDefault();
  });

  canvas.addEventListener('pointermove', e => {
    const [px, py] = localPoint(e);
    if (!drag) {
      const over = hit(px, py);
      canvas.style.cursor = over ? 'grab' : 'default';
      showTip(over, px, py);
      return;
    }
    const [x, y] = toMm(px, py);
    drag.c.x = Math.round((x - drag.dx) * 2) / 2;
    drag.c.y = Math.round((y - drag.dy) * 2) / 2;
    clampPosition(drag.c);
    canvas.style.cursor = 'grabbing';
    showTip(drag.c, px, py);
    changed(false);
  });

  const endDrag = () => { drag = null; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => { if (!drag) showTip(null); });

  // Keyboard: arrows move the selected part, Delete removes it
  canvas.addEventListener('keydown', e => {
    const c = components.find(x => x.id === selectedId);
    if (!c) return;
    const step = e.shiftKey ? 5 : 1;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      c.x += moves[e.key][0];
      c.y += moves[e.key][1];
      clampPosition(c);
      changed(false);
      e.preventDefault();
    }
  });

  // Tooltip
  const tip = $('boardTip');
  function showTip(c, px, py) {
    if (!c || !solution) {
      tip.hidden = true;
      return;
    }
    const r = solution.results.find(x => x.id === c.id);
    if (!r) return;
    tip.hidden = false;
    tip.innerHTML = `
      <b>${c.id}</b> · ${MOUNT_NAMES[c.mount]} · ${f1(c.power)} W<br>
      Board under it ${f1(r.tBoard)} °C<br>
      Solder ${f1(r.tSolder)} °C · junction ${f1(r.tj)} °C` +
      (r.qFrame > 0.01 ? `<br>${Math.round(r.qFrame / c.power * 100)} % of its heat to the frame` : '');
    const x = Math.min(px + 14, view.w - 220);
    tip.style.left = Math.max(0, x) + 'px';
    tip.style.top = Math.max(0, py - 70) + 'px';
  }

  // ---------- Toolbar ----------
  document.querySelectorAll('[data-add]').forEach(b => {
    b.addEventListener('click', () => {
      const type = b.dataset.add;
      const c = makeComponent(type, nextId(type), 40 + Math.random() * 80, 30 + Math.random() * 40);
      clampPosition(c);
      components.push(c);
      solution = null;
      changed();
      select(c.id);
    });
  });

  document.querySelectorAll('[data-layer]').forEach(b => {
    b.addEventListener('click', () => {
      layer = b.dataset.layer;
      document.querySelectorAll('[data-layer]').forEach(x => x.setAttribute('aria-pressed', x === b));
      draw();
    });
  });

  $('boardReset').addEventListener('click', resetLayout);

  $('boardRows').addEventListener('click', e => {
    const tr = e.target.closest('tr');
    if (tr) select(tr.dataset.id);
  });
  $('boardRows').addEventListener('keydown', e => {
    const tr = e.target.closest('tr');
    if (tr && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      select(tr.dataset.id);
    }
  });

  // CSV export
  function csv() {
    const head = 'Part,Mount,Power W,Board °C,Solder °C,Solder margin K,Junction °C,Junction limit °C,Junction margin K';
    const lines = solution.results.map(r => {
      const c = components.find(x => x.id === r.id);
      return [c.id, MOUNT_NAMES[c.mount], c.power, r.tBoard, r.tSolder, r.marginSolder, r.tj, c.tjLimit, r.marginJunction]
        .map(v => (typeof v === 'number' ? v.toFixed(2) : v)).join(',');
    });
    return [head, ...lines].join('\n');
  }

  $('boardCopy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(csv());
      $('boardCopy').textContent = 'Copied ✓';
    } catch {
      $('boardCopy').textContent = 'Copy not allowed here';
    }
    setTimeout(() => { $('boardCopy').textContent = 'Copy CSV'; }, 1800);
  });

  $('boardDownload').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([csv()], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'board-thermal-margins.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  // ---------- Loop: solve and redraw only when something changed ----------
  function tick() {
    if (dirty) {
      solve();
      draw();
      renderTable();
      notify();
    }
    requestAnimationFrame(tick);
  }

  new ResizeObserver(() => { sizeCanvas(); draw(); }).observe(canvas.parentElement);
  TH.listeners.push((r, stepChanged) => { if (!stepChanged) changed(); });

  $('boardCopper').addEventListener('change', e => {
    options.kxy = +e.target.value;
    changed();
  });

  // ---------- API for the advisor ----------
  let overlay = null;
  const listeners = [];
  function notify() { listeners.forEach(fn => fn()); }

  const clone = list => list.map(c => structuredClone(c));

  window.BoardDesigner = {
    get components() { return components; },
    get selected() { return components.find(c => c.id === selectedId) || null; },
    get solution() { return solution; },
    get options() { return options; },
    get layoutVersion() { return layoutVersion; },
    get contextVersion() { return contextVersion; },
    clone,
    // Solve a candidate layout without touching the board on screen
    evaluate(list, opts = options, warm = null) {
      return solveBoard(list, edgeTemperature(list), warm, opts);
    },
    // Replace the board with a candidate layout
    apply(list, opts = options) {
      components = clone(list);
      options = Object.assign({}, opts);
      $('boardCopper').value = String(options.kxy);
      if (!components.some(c => c.id === selectedId)) selectedId = components[0] ? components[0].id : null;
      solution = null;
      changed();
      renderDetails();
    },
    nextId,
    clampPosition,
    select,
    redraw: () => draw(),
    setOverlay(fn) { overlay = fn; draw(); },
    onChange(fn) { listeners.push(fn); }
  };

  sizeCanvas();
  resetLayout();
  requestAnimationFrame(tick);
})();
