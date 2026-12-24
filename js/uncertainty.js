/**
 * Uncertainty: one-at-a-time sensitivity (tornado) and a Monte Carlo run of the
 * nodal model with every input drawn inside its tolerance.
 *
 * Tolerances are read as ±2σ of a normal distribution (about 95 % of units
 * inside the band), truncated at ±3σ. The run starts from the current values
 * of the main controls and repeats whenever they change.
 */
(() => {
  const TH = window.TH;
  const $ = id => document.getElementById(id);
  const f1 = x => x.toFixed(1);

  const CASES = 5000;
  const BIN = 0.5; // K, histogram bin width

  // Uncertain inputs: key in solveThermal, label, default tolerance, relative (%) or absolute (K)
  const params = [
    { key: 'gWedge', label: 'Wedge-lock conductance', tol: 30, relative: true },
    { key: 'qFpga', label: 'FPGA power', tol: 15, relative: true },
    { key: 'rJb', label: 'θjb (junction to board)', tol: 20, relative: true },
    { key: 'kPad', label: 'Gap-pad conductivity', tol: 25, relative: true },
    { key: 'viaEff', label: 'Via efficiency', tol: 20, relative: true },
    { key: 'trp', label: 'TRP', tol: 2, relative: false }
  ];

  const metrics = {
    solder: { label: 'Solder joint', limit: 85, read: r => r.T.solder },
    junction: { label: 'FPGA junction', limit: 110, read: r => r.T.J }
  };
  params.forEach(p => { p.defaultTol = p.tol; });
  let metric = 'solder';
  let seed = 1;

  // ---------- Build the tolerance table ----------
  $('tolTable').innerHTML = params.map(p => `
    <div class="tol-row">
      <label for="tol_${p.key}">${p.label}</label>
      <span class="tol-input">
        ±<input id="tol_${p.key}" type="number" inputmode="decimal" min="0" max="${p.relative ? 100 : 20}"
                step="${p.relative ? 1 : 0.5}" value="${p.tol}">
        ${p.relative ? '%' : 'K'}
      </span>
    </div>`).join('');

  // ---------- Helpers ----------
  function mulberry32(a) {
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function gaussian(rand) {
    let u = 0;
    while (u === 0) u = rand();
    const v = rand();
    const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    return Math.max(-3, Math.min(3, z));
  }

  function readTolerances() {
    params.forEach(p => {
      const input = $('tol_' + p.key);
      let v = parseFloat(input.value);
      if (!Number.isFinite(v) || v < 0) v = 0;
      v = Math.min(v, p.relative ? 100 : 20);
      p.tol = v;
    });
  }

  // Value of a parameter shifted by s tolerances (s = -1 low end, +1 high end)
  function shifted(p, base, s) {
    const nominal = base[p.key];
    const value = p.relative ? nominal * (1 + s * p.tol / 100) : nominal + s * p.tol;
    return p.relative ? Math.max(value, nominal * 0.05) : value;
  }

  function quantile(sorted, q) {
    const i = (sorted.length - 1) * q;
    const lo = Math.floor(i);
    const hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  }

  // ---------- Analysis ----------
  function analyse() {
    if (!TH.r) return;
    readTolerances();

    const base = Object.assign({}, TH.r.p);
    const m = metrics[metric];
    const nominal = m.read(solveThermal(base));

    // Sensitivity: each input at its low and high end, the others nominal
    const sens = params.map(p => {
      const low = m.read(solveThermal(Object.assign({}, base, { [p.key]: shifted(p, base, -1) }))) - nominal;
      const high = m.read(solveThermal(Object.assign({}, base, { [p.key]: shifted(p, base, 1) }))) - nominal;
      return { p, low, high, range: Math.abs(high - low) };
    }).sort((a, b) => b.range - a.range);

    // Worst case: every input at the end that heats the metric
    const worstInputs = Object.assign({}, base);
    sens.forEach(s => { worstInputs[s.p.key] = shifted(s.p, base, s.high >= s.low ? 1 : -1); });
    const worst = m.read(solveThermal(worstInputs));

    // Monte Carlo
    const rand = mulberry32(seed);
    const samples = new Float64Array(CASES);
    const inputs = Object.assign({}, base);
    for (let i = 0; i < CASES; i++) {
      params.forEach(p => { inputs[p.key] = shifted(p, base, gaussian(rand) / 2); });
      samples[i] = m.read(solveThermal(inputs));
    }
    const sorted = Array.from(samples).sort((a, b) => a - b);
    const mean = sorted.reduce((a, b) => a + b, 0) / CASES;
    const p95 = quantile(sorted, 0.95);
    const over = sorted.filter(t => t > m.limit).length / CASES;

    drawTornado(sens);
    drawHistogram(sorted, { nominal, worst, limit: m.limit });
    showStats({ nominal, mean, p95, over, worst, limit: m.limit, label: m.label });
  }

  // ---------- Tornado ----------
  function drawTornado(sens) {
    const maxAbs = Math.max(0.1, ...sens.map(s => Math.max(Math.abs(s.low), Math.abs(s.high))));
    $('tornado').innerHTML = sens.map(s => {
      const lo = Math.min(s.low, s.high);
      const hi = Math.max(s.low, s.high);
      const cold = Math.max(0, -lo) / maxAbs * 50;
      const hot = Math.max(0, hi) / maxAbs * 50;
      return `
        <div class="tn-row">
          <span class="tn-name">${s.p.label}</span>
          <span class="tn-track">
            <i class="tn-cold" style="width:${cold}%"></i>
            <i class="tn-hot" style="width:${hot}%"></i>
          </span>
          <span class="tn-val">${hi >= 0 ? '+' : ''}${f1(hi)} / ${f1(lo)} K</span>
        </div>`;
    }).join('');
  }

  // ---------- Histogram (SVG drawn at the element's width) ----------
  const svg = $('hist');
  let lastHistogram = null;

  function drawHistogram(sorted, marks) {
    lastHistogram = { sorted, marks };
    const w = Math.max(280, svg.clientWidth || 520);
    const h = 220;
    const padL = 10;
    const padR = 10;
    const padT = 28;
    const padB = 26;

    const lo = Math.floor(Math.min(sorted[0], marks.nominal) - 0.5);
    const hi = Math.ceil(Math.max(sorted[sorted.length - 1], marks.worst, marks.limit) + 0.5);
    const nBins = Math.max(1, Math.ceil((hi - lo) / BIN));
    const counts = new Array(nBins).fill(0);
    sorted.forEach(t => { counts[Math.min(nBins - 1, Math.floor((t - lo) / BIN))]++; });
    const maxCount = Math.max(...counts);

    const x = t => padL + (t - lo) / (hi - lo) * (w - padL - padR);
    const barW = (w - padL - padR) / nBins;
    const y0 = h - padB;

    let out = '';
    counts.forEach((c, i) => {
      if (!c) return;
      const t = lo + i * BIN;
      const bh = c / maxCount * (y0 - padT);
      const cls = t + BIN > marks.limit ? 'hb-over' : 'hb';
      out += `<rect class="${cls}" x="${x(t) + 0.5}" y="${y0 - bh}" width="${Math.max(1, barW - 1)}" height="${bh}"/>`;
    });

    out += `<line class="h-axis" x1="${padL}" y1="${y0}" x2="${w - padR}" y2="${y0}"/>`;
    const step = (hi - lo) > 16 ? 4 : 2;
    for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) {
      out += `<text class="h-tick" x="${x(t)}" y="${h - 8}">${t}</text>`;
    }

    const mark = (t, cls, label, row) => {
      out += `<line class="${cls}" x1="${x(t)}" y1="${padT - 6}" x2="${x(t)}" y2="${y0}"/>`;
      const px = x(t);
      const anchor = px > w - 80 ? 'end' : px < 80 ? 'start' : 'middle';
      out += `<text class="${cls}-t" x="${px}" y="${12 + row * 12}" style="text-anchor:${anchor}">${label}</text>`;
    };
    mark(marks.limit, 'h-limit', `limit ${marks.limit} °C`, 0);
    mark(marks.worst, 'h-worst', `worst case ${f1(marks.worst)}`, 1);

    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('height', h);
    svg.innerHTML = out;
  }

  new ResizeObserver(() => {
    if (lastHistogram) drawHistogram(lastHistogram.sorted, lastHistogram.marks);
  }).observe(svg);

  // ---------- Statistics ----------
  function showStats(s) {
    $('mcNominal').textContent = f1(s.nominal) + ' °C';
    $('mcMean').textContent = f1(s.mean) + ' °C';
    $('mcP95').textContent = f1(s.p95) + ' °C';
    $('mcOver').textContent = (s.over * 100).toFixed(s.over > 0 && s.over < 0.01 ? 2 : 1) + ' %';
    $('mcOverLabel').textContent = `P(> ${s.limit} °C)`;
    $('mcOverCard').classList.toggle('bad', s.over > 0.01);
    $('mcOverCard').classList.toggle('warn', s.over > 0 && s.over <= 0.01);

    const verdict = s.over === 0
      ? `None of the ${CASES.toLocaleString('en')} cases exceeds ${s.limit} °C.`
      : `${(s.over * CASES).toFixed(0)} of ${CASES.toLocaleString('en')} cases exceed ${s.limit} °C.`;
    $('mcSummary').textContent =
      `${s.label}: ${verdict} Stacking every worst value gives ${f1(s.worst)} °C, while 95 % of the cases stay below ${f1(s.p95)} °C.`;
  }

  // ---------- Events ----------
  let pending = null;
  const schedule = () => {
    clearTimeout(pending);
    pending = setTimeout(analyse, 120);
  };

  document.querySelectorAll('[data-metric]').forEach(b => {
    b.addEventListener('click', () => {
      metric = b.dataset.metric;
      document.querySelectorAll('[data-metric]').forEach(x => x.setAttribute('aria-pressed', x === b));
      analyse();
    });
  });

  $('tolTable').addEventListener('input', schedule);
  // When a field is left, show the value actually used (limits applied)
  $('tolTable').addEventListener('change', () => {
    readTolerances();
    params.forEach(p => { $('tol_' + p.key).value = p.tol; });
  });
  $('mcRun').addEventListener('click', () => {
    seed += 1;
    analyse();
  });
  $('tolReset').addEventListener('click', () => {
    params.forEach(p => { $('tol_' + p.key).value = p.defaultTol; });
    analyse();
  });

  TH.listeners.push((r, stepChanged) => { if (!stepChanged) schedule(); });
  analyse();
})();
