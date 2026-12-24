/**
 * Page logic: steps, thermal panel, network diagram, controls and full screen.
 * Shares state with the 3D scene through window.TH.
 */
(() => {
  const $ = id => document.getElementById(id);
  const f1 = x => x.toFixed(1);

  // ---------- Inputs ----------
  const inputs = ['qFpga', 'qRest', 'qOthers', 'gWedge', 'kPad', 'nVias'];
  const units = { qFpga: ' W', qRest: ' W', qOthers: ' W', gWedge: ' W/K', kPad: ' W/m·K', nVias: '' };
  const defaults = { qFpga: 18, qRest: 6, qOthers: 40, gWedge: 3, kPad: 1.5, nVias: 200 };

  // ---------- Story steps ----------
  const steps = [
    {
      title: 'The spacecraft',
      short: 'Satellite',
      rows: [],
      text: r => `A generic LEO spacecraft. Inside the bus, bolted to an internal panel, sits a conduction-cooled SpaceVPX avionics unit dissipating ${f1(r.qTotal)} W. Orbit, attitude and radiators set the panel temperature; the unit only sees its TRP. Let's open the bus.`
    },
    {
      title: 'The unit',
      short: 'Unit',
      rows: ['TRP'],
      text: r => `A conduction-cooled SpaceVPX chassis bolted to the spacecraft panel. There is no air: every one of the ${f1(r.qTotal)} W has to leave by conduction through the baseplate. The TRP sits on the baseplate mounting foot and is held at an assumed hot-case 55 °C; the panel contact is on the spacecraft side of that boundary.`
    },
    {
      title: 'Inside the box',
      short: 'Box',
      rows: ['Rl', 'TRP'],
      text: r => `Five 3U modules. Each card clamps its two long edges to card guides in the chassis with wedge locks, and the walls carry the heat down to the baseplate. The walls alone: ${f1(r.T.Rl - r.T.TRP)} K above the TRP before the heat even reaches a card.`
    },
    {
      title: 'One module',
      short: 'Module',
      rows: ['E', 'Rl'],
      text: r => `This card dissipates ${f1(r.qModule)} W and its only exits are the two clamped edges. That makes the wedge-lock interface a usual bottleneck: ${f1(r.T.E - r.T.Rl)} K across it at ${f1(r.p.gWedge)} W/K per edge. Try the wedge-lock slider.`
    },
    {
      title: 'Exploded module',
      short: 'Exploded',
      rows: ['J', 'C', 'F', 'P', 'E'],
      text: r => `Two parallel paths leave the FPGA. Up through the lid and the gap pad into the aluminium frame: ${Math.round(r.qTop / r.p.qFpga * 100)}%. Down through the package and balls (θjb) and the vias into the PCB copper planes and out at the card edges: ${Math.round(r.qBot / r.p.qFpga * 100)}%. The network sets the split.`
    },
    {
      title: 'Margins',
      short: 'Margins',
      rows: ['solder', 'J'],
      text: r => {
        const limit = r.margin.solder < r.margin.junction ? 'the solder joint' : 'the junction';
        return `The tightest limit here is ${limit}: solder at ${f1(r.T.solder)} °C against 85 °C, junction at ${f1(r.T.J)} °C against a derated 110 °C. The board-level FE result alone would not show this; it takes a component-level check.`;
      }
    }
  ];

  // ---------- Thermal chain rows ----------
  const rows = [
    ['J', 'FPGA junction'],
    ['solder', 'Solder · board'],
    ['P', 'PCB planes'],
    ['C', 'FPGA lid'],
    ['F', 'Frame hot spot'],
    ['E', 'Card edge'],
    ['Rl', 'Card guide'],
    ['TRP', 'Baseplate · TRP']
  ];

  $('chain').innerHTML = rows.map(([key, name]) => `
    <div class="row" id="row_${key}">
      <span class="n">${name}</span>
      <span class="bar"><i id="bar_${key}"></i></span>
      <span class="v" id="val_${key}"></span>
    </div>`).join('');

  $('dots').innerHTML = steps.map((s, i) => `
    <button type="button" data-step="${i}" aria-pressed="${i === 0}">${i + 1} · ${s.short}</button>`).join('');

  // ---------- Equation cards ----------
  const equations = [
    ['Gap pad and solder layers', 'R = t / (k·A)',
      r => `Gap pad: <b>${r.R.pad.toFixed(3)} K/W</b> (0.5 mm, ${f1(r.p.kPad)} W/m·K, 35×35 mm)`],
    ['Thermal vias', 'R_via = L / (k_Cu·π(D² − (D−2t)²)/4)',
      r => `${r.p.nVias} vias × η 0.85 in parallel with FR-4: <b>${r.R.vias.toFixed(3)} K/W</b>`],
    ['Junction to board', 'θjb (JEDEC, datasheet)',
      r => `<b>${r.R.jb.toFixed(2)} K/W</b>, substrate and balls included. Solder joint taken as the board temperature under the package.`],
    ['Frame and PCB to both edges', 'R = L / (4·k·t·w)',
      r => `Frame: <b>${r.R.frame.toFixed(3)} K/W</b> · PCB planes (k_xy 30): <b>${r.R.pcb.toFixed(2)} K/W</b>`],
    ['Wedge locks', 'R = 1 / (2·G_WL)',
      r => `Two card edges in parallel, ${f1(r.p.gWedge)} W/K each: <b>${r.R.wedge.toFixed(3)} K/W</b>. One edge alone would double the jump.`],
    ['Walls to baseplate', 'R = L / (k·A)',
      r => `Two guide walls, 6 mm Al: <b>${r.R.wall.toFixed(3)} K/W</b>`],
    ['Package, two-resistor model', 'θjc,top · θjb',
      r => `<b>${r.R.jcTop.toFixed(2)}</b> to the lid and <b>${r.R.jb.toFixed(2)} K/W</b> to the board: typical lidded FCBGA values, from the datasheet in a real case.`],
    ['Solution', 'G·T = Q, T_TRP fixed',
      r => `Energy check: ${f1((r.T.Rl - r.T.TRP) / r.R.wall)} W into the baseplate for ${f1(r.qTotal)} W in`]
  ];

  $('eqs').innerHTML = equations.map(([title, formula], i) => `
    <div class="eq">
      <h3>${title}</h3>
      <code>${formula}</code>
      <p id="eq${i}"></p>
    </div>`).join('');

  // ---------- Network diagram nodes ----------
  const netNodes = [
    ['J', 60, 130, 'Junction'],
    ['C', 230, 50, 'FPGA lid'],
    ['F', 410, 50, 'Frame'],
    ['S', 230, 200, 'Solder'],
    ['P', 410, 200, 'Planes'],
    ['E', 575, 125, 'Card edge'],
    ['Rl', 740, 125, 'Guide'],
    ['TRP', 910, 125, 'TRP · base']
  ];

  $('netNodes').innerHTML = netNodes.map(([key, x, y, name]) => `
    <g>
      <circle cx="${x}" cy="${y}" r="34" fill="#141414" stroke="${key === 'TRP' ? '#5cc8ff' : '#3d3d3d'}" stroke-width="1.5" id="nc_${key}"/>
      <text x="${x}" y="${y - 4}" text-anchor="middle" font-size="12" fill="#9b9b9b">${name}</text>
      <text x="${x}" y="${y + 14}" text-anchor="middle" font-size="14" font-weight="600" id="nt_${key}"></text>
    </g>`).join('');

  // ---------- Shared state with the 3D scene ----------
  const TH = window.TH = { r: null, step: 0, listeners: [] };

  // Temperature -> RGB, 55 °C (blue) to 95 °C (red)
  const colorStops = [
    [0, [43, 47, 143]],
    [0.17, [63, 125, 240]],
    [0.33, [34, 199, 217]],
    [0.5, [59, 224, 122]],
    [0.67, [216, 226, 58]],
    [0.83, [255, 138, 34]],
    [1, [229, 38, 27]]
  ];

  TH.colorFor = t => {
    const x = Math.max(0, Math.min(1, (t - 55) / 40));
    for (let i = 1; i < colorStops.length; i++) {
      if (x <= colorStops[i][0]) {
        const a = colorStops[i - 1];
        const b = colorStops[i];
        const u = (x - a[0]) / (b[0] - a[0]);
        return a[1].map((c, j) => Math.round(c + (b[1][j] - c) * u));
      }
    }
    return colorStops[colorStops.length - 1][1];
  };

  const marginStatus = m => {
    if (m < 0) return ['var(--bad)', `Exceeded by ${f1(-m)} K`];
    if (m < 10) return ['var(--warn)', `${f1(m)} K margin · watch`];
    return ['var(--ok)', `${f1(m)} K margin`];
  };

  // ---------- Update everything from the inputs ----------
  function update() {
    const values = {};
    inputs.forEach(key => {
      values[key] = +$(key).value;
      const shown = (key === 'gWedge' || key === 'kPad') ? values[key].toFixed(1) : $(key).value;
      $('o_' + key).textContent = shown + units[key];
    });

    const r = solveThermal(values);
    TH.r = r;

    // Chain bars
    const tMax = Math.max(r.T.J, 95);
    rows.forEach(([key]) => {
      const t = r.T[key];
      $('val_' + key).textContent = f1(t) + ' °C';
      $('bar_' + key).style.width = Math.max(2, (t - 55) / (tMax - 55) * 100) + '%';
      $('bar_' + key).style.background = `rgb(${TH.colorFor(t)})`;
    });

    // Margin cards
    [
      ['mSolder', 'mSolderTxt', 'solder', 'solder'],
      ['mJ', 'mJTxt', 'junction', 'J']
    ].forEach(([valueId, textId, marginKey, tempKey]) => {
      const [color, text] = marginStatus(r.margin[marginKey]);
      $(valueId).textContent = f1(r.T[tempKey]) + ' °C';
      $(valueId).style.color = color;
      $(textId).textContent = text;
      $(textId).style.color = color;
    });

    // Heat split
    const pctTop = r.qTop / r.p.qFpga * 100;
    $('sTop').style.width = pctTop + '%';
    $('sBot').style.width = (100 - pctTop) + '%';
    $('sTopT').textContent = `Up · lid → pad → frame ${Math.round(pctTop)}%`;
    $('sBotT').textContent = `Down · balls → PCB ${Math.round(100 - pctTop)}%`;

    // Equations and network
    equations.forEach((e, i) => { $('eq' + i).innerHTML = e[2](r); });
    $('q_J').textContent = `+${r.p.qFpga} W FPGA`;
    $('q_F').textContent = `+${r.p.qRest} W rest of the board`;
    $('q_R').textContent = `+${r.p.qOthers} W other four modules`;
    netNodes.forEach(([key]) => {
      const t = key === 'S' ? r.T.solder : r.T[key];
      $('nt_' + key).textContent = f1(t) + ' °C';
      $('nc_' + key).setAttribute('stroke', `rgb(${TH.colorFor(t)})`);
    });

    renderStep();
    TH.listeners.forEach(fn => fn(r));
  }

  function renderStep() {
    const s = steps[TH.step];
    $('kicker').textContent = `Step ${TH.step + 1} of ${steps.length}`;
    $('stepTitle').textContent = s.title;
    $('cap').textContent = `${TH.step + 1} · ${s.title}`;
    $('viewer').classList.toggle('sat', TH.step === 0);
    $('stepText').textContent = s.text(TH.r);
    rows.forEach(([key]) => $('row_' + key).classList.toggle('on', s.rows.includes(key)));
    document.querySelectorAll('#dots button').forEach((b, i) => b.setAttribute('aria-pressed', i === TH.step));
  }

  TH.setStep = i => {
    TH.step = (i + steps.length) % steps.length;
    renderStep();
    TH.listeners.forEach(fn => fn(TH.r, true));
  };
  TH.nSteps = steps.length;

  // ---------- Step navigation and autoplay ----------
  let timer = null;

  function stopPlay() {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
    $('play').setAttribute('aria-pressed', 'false');
    $('play').textContent = 'Autoplay';
  }

  $('dots').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    stopPlay();
    TH.setStep(+b.dataset.step);
  });

  $('prev').addEventListener('click', () => { stopPlay(); TH.setStep(TH.step - 1); });
  $('next').addEventListener('click', () => { stopPlay(); TH.setStep(TH.step + 1); });

  $('play').addEventListener('click', () => {
    if (timer) return stopPlay();
    $('play').setAttribute('aria-pressed', 'true');
    $('play').textContent = 'Pause';
    TH.setStep(TH.step + 1);
    timer = setInterval(() => TH.setStep(TH.step + 1), 3000);
  });

  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.getAttribute('role') === 'slider') return;
    if (e.key === 'ArrowRight') { stopPlay(); TH.setStep(TH.step + 1); }
    if (e.key === 'ArrowLeft') { stopPlay(); TH.setStep(TH.step - 1); }
  });

  // ---------- Full screen ----------
  // Phones get an in-page full screen: the browser's own full screen shows a
  // system banner at the bottom for several seconds that covers the controls.
  const stage = $('stageL');
  const fsButton = $('fs');
  const touchDevice = matchMedia('(pointer: coarse)').matches;

  const isFull = () => document.fullscreenElement === stage || stage.classList.contains('max');
  const refreshFsLabel = () => {
    fsButton.textContent = isFull() ? '✕ Exit full screen' : '⤢ Full screen';
  };

  function setInPageFull(on) {
    stage.classList.toggle('max', on);
    document.documentElement.classList.toggle('no-scroll', on);
    refreshFsLabel();
  }

  fsButton.addEventListener('click', () => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
      return;
    }
    if (stage.classList.contains('max')) {
      setInPageFull(false);
      return;
    }
    if (touchDevice || !stage.requestFullscreen) {
      setInPageFull(true);
      return;
    }
    stage.requestFullscreen().catch(() => setInPageFull(true));
  });

  document.addEventListener('fullscreenchange', refreshFsLabel);
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && stage.classList.contains('max')) setInPageFull(false);
  });

  // ---------- Controls ----------
  $('ctl').addEventListener('submit', e => e.preventDefault());
  $('ctl').addEventListener('input', update);
  $('reset').addEventListener('click', () => {
    inputs.forEach(key => { $(key).value = defaults[key]; });
    update();
  });

  update();
})();
