/**
 * Board advisor for the selected part:
 *   1. candidate measures, each solved with the board model (part margin and board worst margin)
 *   2. best combination, adding the most effective measure at each step
 *   3. allowable power at the current position (bisection)
 *   4. best-spot map: the part's worst margin at each free position of the board
 *
 * Every number comes from solving the model; nothing is a rule of thumb.
 */
(() => {
  const BD = window.BoardDesigner;
  const { BOARD } = window.BoardModel;
  const $ = id => document.getElementById(id);
  const f1 = x => x.toFixed(1);
  const pause = () => new Promise(resolve => setTimeout(resolve, 0));

  const KIND = { layout: 'Layout', mech: 'Mechanical', elec: 'Electrical' };
  const VIA_PITCH = 0.65; // mm, via-in-pad array

  let lastRun = null;   // { version, partId, measures, combo }
  let busy = false;

  // ---------- Helpers ----------
  const partMargin = (sol, id) => {
    const r = sol.results.find(x => x.id === id);
    return Math.min(r.marginSolder, r.marginJunction);
  };

  // Free rectangle test: inside the board and clear of every other part
  function fits(list, part, x, y) {
    const m = 2;
    if (x - part.w / 2 < m || x + part.w / 2 > BOARD.length - m) return false;
    if (y - part.h / 2 < m || y + part.h / 2 > BOARD.height - m) return false;
    return list.every(o => o.id === part.id ||
      Math.abs(o.x - x) > (o.w + part.w) / 2 + 1 ||
      Math.abs(o.y - y) > (o.h + part.h) / 2 + 1);
  }

  // ---------- Candidate measures ----------
  // Each returns { label, kind, layout, opts } or null when it does not apply.
  function candidates(list, opts, part, best, currentMargin) {
    const out = [];
    const edit = (label, kind, change, newOpts = opts) => {
      const layout = BD.clone(list);
      const p = layout.find(c => c.id === part.id);
      change(p, layout);
      out.push({ label, kind, layout, opts: newOpts });
    };

    if (part.mount === 'pad') {
      const maxVias = Math.floor(part.padW / VIA_PITCH) * Math.floor(part.padH / VIA_PITCH);
      if (part.viaDist > 0) {
        edit('Put the vias inside the pad', 'layout', p => { p.viaDist = 0; });
      }
      if (part.vias < maxVias) {
        edit(`Via-in-pad array: ${maxVias} vias at ${VIA_PITCH} mm pitch`, 'layout', p => { p.vias = maxVias; p.viaDist = 0; });
      }
    }
    if (part.mount === 'bga' && !part.gapPad) {
      edit('Gap pad from the lid to the frame', 'mech', p => { p.gapPad = true; });
    }
    if (!part.boss) {
      edit('Frame boss with a gap pad under it', 'mech', p => { p.boss = true; });
    }
    if (!part.screw) {
      edit('Extra screw to the frame beside it', 'mech', p => { p.screw = true; });
    }
    if (opts.kxy < 60) {
      out.push({ label: 'Heavier copper planes on the whole board (2 oz)', kind: 'layout', boardLevel: true, layout: BD.clone(list), opts: Object.assign({}, opts, { kxy: 60 }) });
    }
    if (part.power >= 1 && !part.twinOf && !list.some(c => c.twinOf === part.id)) {
      // Split into two parts of half the power; the second one goes to the free spot that works best
      const spots = [];
      for (const [dx, dy] of [[0, 100 - 2 * part.y], [30, 0], [-30, 0], [30, 100 - 2 * part.y], [-30, 100 - 2 * part.y], [0, 25], [0, -25]]) {
        const x = part.x + dx;
        const y = part.y + dy;
        if (fits(list, part, x, y)) spots.push([x, y]);
      }
      if (spots.length < 3) {
        const grid = [];
        for (let y = part.h / 2 + 3; y <= BOARD.height - part.h / 2 - 3; y += 7.5) {
          for (let x = part.w / 2 + 3; x <= BOARD.length - part.w / 2 - 3; x += 7.5) {
            if (fits(list, part, x, y)) grid.push([x, y]);
          }
        }
        grid.sort((a, b) => Math.hypot(b[0] - part.x, b[1] - part.y) - Math.hypot(a[0] - part.x, a[1] - part.y));
        spots.push(...grid.slice(0, 3 - spots.length));
      }
      if (spots.length) {
        const twinId = BD.nextId(part.type);
        spots.slice(0, 3).forEach(([x, y], k) => {
          edit(`Split into two ${f1(part.power / 2)} W parts (twin at ${Math.round(x)}, ${Math.round(y)} mm)`, 'elec', (p, layout) => {
            p.power /= 2;
            layout.push(Object.assign(structuredClone(p), { id: twinId, x, y, screw: false, boss: false, twinOf: p.id }));
          });
          out[out.length - 1].splitGroup = true;
          out[out.length - 1].rank = k;
        });
      }
    }
    if (best && best.margin > currentMargin + 0.5 && (Math.abs(best.x - part.x) > 4 || Math.abs(best.y - part.y) > 4)) {
      edit(`Move it to the best free spot (${Math.round(best.x)}, ${Math.round(best.y)} mm)`, 'layout', p => { p.x = best.x; p.y = best.y; });
    }
    return out;
  }

  // Keep only the best split option, so the table shows one row for it
  function evaluateAll(list, opts, part, best, warm, currentMargin = -Infinity) {
    const rows = candidates(list, opts, part, best, currentMargin).map(m => {
      const sol = BD.evaluate(m.layout, m.opts, m.layout.length === list.length ? warm : null);
      return Object.assign(m, { partMargin: partMargin(sol, part.id), boardWorst: sol.worstMargin, sol });
    });
    const splits = rows.filter(r => r.splitGroup).sort((a, b) => b.boardWorst - a.boardWorst);
    return rows.filter(r => !r.splitGroup || r === splits[0]);
  }

  // ---------- 3. Allowable power ----------
  function allowablePower(list, opts, part) {
    const at = w => {
      const layout = BD.clone(list);
      layout.find(c => c.id === part.id).power = w;
      return partMargin(BD.evaluate(layout, opts), part.id);
    };
    let lo = 0;
    let hi = Math.max(part.power * 2, 2);
    if (at(hi) >= 0) return { value: hi, capped: true };
    for (let k = 0; k < 14; k++) {
      const mid = (lo + hi) / 2;
      if (at(mid) >= 0) lo = mid;
      else hi = mid;
    }
    return { value: lo, capped: false };
  }

  // ---------- 4. Best-spot map ----------
  let spotMap = null;   // { partId, contextVersion, points: [{x, y, margin}] }
  let mapOn = false;

  async function computeSpotMap(part) {
    const list = BD.components;
    const opts = BD.options;
    const points = [];
    const step = 10;
    const positions = [];
    for (let y = part.h / 2 + 3; y <= BOARD.height - part.h / 2 - 3; y += step) {
      for (let x = part.w / 2 + 3; x <= BOARD.length - part.w / 2 - 3; x += step) {
        if (fits(list, part, x, y)) positions.push([x, y]);
      }
    }
    let warm = null;
    for (let k = 0; k < positions.length; k++) {
      const [x, y] = positions[k];
      const layout = BD.clone(list);
      const p = layout.find(c => c.id === part.id);
      p.x = x;
      p.y = y;
      const sol = BD.evaluate(layout, opts, warm);
      warm = sol;
      points.push({ x, y, margin: partMargin(sol, part.id), boardWorst: sol.worstMargin });
      if (k % 6 === 5) {
        $('advStatus').textContent = `Best-spot map: ${k + 1} of ${positions.length} positions…`;
        await pause();
      }
    }
    return { partId: part.id, contextVersion: BD.contextVersion, points };
  }

  function bestSpot(map) {
    if (!map || !map.points.length) return null;
    return map.points.reduce((a, b) => (Math.min(b.margin, b.boardWorst) > Math.min(a.margin, a.boardWorst) ? b : a));
  }

  function drawSpots(ctx, toPx, view) {
    const part = BD.selected;
    if (!mapOn || !spotMap || !part || spotMap.partId !== part.id) return;
    const r = Math.max(3, view.scale * 1.4);
    for (const pt of spotMap.points) {
      const [px, py] = toPx(pt.x, pt.y);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = pt.margin >= 5 ? 'rgba(61,220,151,0.95)' : pt.margin >= 0 ? 'rgba(255,176,32,0.95)' : 'rgba(255,77,94,0.9)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(10,10,10,0.8)';
      ctx.stroke();
    }
    const best = bestSpot(spotMap);
    if (best) {
      const [px, py] = toPx(best.x, best.y);
      ctx.beginPath();
      ctx.arc(px, py, r + 3, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  BD.setOverlay(drawSpots);

  async function ensureSpotMap(part) {
    if (spotMap && spotMap.partId === part.id && spotMap.contextVersion === BD.contextVersion) return spotMap;
    spotMap = await computeSpotMap(part);
    BD.redraw();
    return spotMap;
  }

  $('bestSpotBtn').addEventListener('click', async () => {
    const part = BD.selected;
    if (!part || busy) return;
    mapOn = !mapOn;
    $('bestSpotBtn').setAttribute('aria-pressed', mapOn);
    if (mapOn) {
      busy = true;
      await ensureSpotMap(part);
      busy = false;
      $('advStatus').textContent = `Best-spot map for ${part.id}: green ≥ 5 K of margin, amber 0–5 K, red over the limit. White ring: best free spot.`;
    }
    BD.redraw();
  });

  // ---------- 1 + 2. Measures and best combination ----------
  async function analyse() {
    const part = BD.selected;
    if (!part || busy) return;
    busy = true;
    const list = BD.clone(BD.components);
    const opts = Object.assign({}, BD.options);
    const startVersion = BD.layoutVersion;
    const base = BD.evaluate(list, opts);
    const baseMargin = partMargin(base, part.id);

    $('advStatus').textContent = 'Scanning the board for the best free spot…';
    await pause();
    const map = await ensureSpotMap(part);
    const best = bestSpot(map);

    $('advStatus').textContent = 'Solving each measure…';
    await pause();
    const measures = evaluateAll(list, opts, part, best, base, baseMargin)
      .sort((a, b) => Math.min(b.partMargin, b.boardWorst) - Math.min(a.partMargin, a.boardWorst));

    // Allowable power at the current position
    $('advStatus').textContent = 'Finding the allowable power…';
    await pause();
    const allow = allowablePower(list, opts, part);
    if (!allow.capped && allow.value < part.power - 0.05) {
      const layout = BD.clone(list);
      layout.find(c => c.id === part.id).power = allow.value;
      const sol = BD.evaluate(layout, opts);
      measures.push({
        label: `Cut its loss to ${f1(allow.value)} W (more efficient part)`,
        kind: 'elec', layout, opts, sol,
        partMargin: partMargin(sol, part.id), boardWorst: sol.worstMargin
      });
    }

    // Greedy combination: at each step try the measures for every part over its
    // limit and keep the one that most reduces the total deficit of the board
    $('advStatus').textContent = 'Building the best combination…';
    await pause();
    const deficit = sol => sol.results.reduce((sum, r) => sum + Math.min(0, r.marginSolder, r.marginJunction), 0);
    const history = [{ layout: list, opts, sol: base, step: null }];
    let current = history[0];
    for (let k = 0; k < 10 && current.sol.worstMargin < 0; k++) {
      const over = current.sol.results.filter(r => Math.min(r.marginSolder, r.marginJunction) < 0);
      let pick = null;
      for (const r of over) {
        const p = current.layout.find(c => c.id === r.id);
        const spot = p.id === part.id ? best : null;
        const found = evaluateAll(current.layout, current.opts, p, spot, current.sol, partMargin(current.sol, p.id));
        for (const o of found) {
          o.score = deficit(o.sol);
          if (p.id !== part.id && !o.boardLevel) o.label = `${p.id}: ${o.label.charAt(0).toLowerCase()}${o.label.slice(1)}`;
          if (!pick || o.score > pick.score + 1e-6 || (Math.abs(o.score - pick.score) < 1e-6 && o.boardWorst > pick.boardWorst)) pick = o;
        }
        await pause();
      }
      const now = deficit(current.sol);
      if (!pick || pick.score <= now + Math.max(1, 0.03 * Math.abs(now))) break;
      current = { layout: pick.layout, opts: pick.opts, sol: pick.sol, step: { label: pick.label, boardWorst: pick.boardWorst } };
      history.push(current);
    }

    // Keep the steps up to the first one that reaches the best worst margin:
    // later steps would only shuffle small deficits without helping the board.
    let bestIndex = 0;
    history.forEach((h, i) => { if (h.sol.worstMargin > history[bestIndex].sol.worstMargin + 0.2) bestIndex = i; });
    current = history[bestIndex];
    const steps = history.slice(1, bestIndex + 1).map(h => h.step);

    // If the board is still over its limits, say how much power the limiting part must lose
    let verdict = null;
    if (current.sol.worstMargin < 0) {
      $('advStatus').textContent = 'Checking how much power the limiting part must lose…';
      await pause();
      const worst = current.sol.results.reduce((a, b) =>
        (Math.min(b.marginSolder, b.marginJunction) < Math.min(a.marginSolder, a.marginJunction) ? b : a));
      const limiting = current.layout.find(c => c.id === worst.id);
      const allowed = allowablePower(current.layout, current.opts, limiting);
      verdict = { id: limiting.id, power: limiting.power, allowed: allowed.value };
    }

    lastRun = { version: startVersion, partId: part.id, measures, combo: current, steps, allow, verdict, baseMargin, baseWorst: base.worstMargin };
    render(part);
    busy = false;
  }

  function render(part) {
    const run = lastRun;
    const status = m => (m < 0 ? 'bad' : m < 5 ? 'warn' : 'ok');

    $('advAllow').innerHTML = run.allow.capped
      ? `Allowable power at this position: more than <b>${f1(run.allow.value)} W</b> (currently ${f1(part.power)} W).`
      : `Allowable power at this position: <b>${f1(run.allow.value)} W</b> for zero margin (currently ${f1(part.power)} W).`;

    $('advTable').hidden = false;
    $('advRows').innerHTML = run.measures.map((m, i) => `
      <tr>
        <td>${m.label}</td>
        <td>${KIND[m.kind]}</td>
        <td class="${status(m.partMargin)}">${f1(m.partMargin)} <small>(${m.partMargin >= run.baseMargin ? '+' : ''}${f1(m.partMargin - run.baseMargin)})</small></td>
        <td class="${status(m.boardWorst)}">${f1(m.boardWorst)}</td>
        <td><button type="button" class="small" data-apply="${i}">Apply</button></td>
      </tr>`).join('');

    const combo = $('advCombo');
    combo.hidden = false;
    if (run.baseWorst >= 0) {
      combo.innerHTML = `<p>The whole board is already within its limits (worst margin ${f1(run.baseWorst)} K).</p>`;
    } else if (!run.steps.length) {
      combo.innerHTML = run.verdict
        ? `<p>No combination of these measures improves the board. ${run.verdict.id} must dissipate at most <b>${f1(run.verdict.allowed)} W</b> (now ${f1(run.verdict.power)} W).</p>`
        : '<p>No combination of these measures improves the board: the part needs less power or another package.</p>';
    } else {
      const ok = run.combo.sol.worstMargin >= 0;
      const verdict = run.verdict
        ? `<p class="adv-verdict">Layout and mechanical measures are not enough: even with them, ${run.verdict.id} must dissipate at most <b>${f1(run.verdict.allowed)} W</b> (now ${f1(run.verdict.power)} W). It needs a more efficient part, its load split across boards, or a different cooling concept.</p>`
        : '';
      combo.innerHTML = `
        <p><b>${ok ? 'Best combination: the whole board within limits' : 'Best combination found, still over the limit'}</b></p>
        <ol>${run.steps.map(s => `<li>${s.label} <span>→ board worst ${f1(s.boardWorst)} K</span></li>`).join('')}</ol>
        ${verdict}
        <button type="button" class="small" id="advApplyCombo">Apply all ${run.steps.length} steps</button>`;
      $('advApplyCombo').addEventListener('click', () => {
        lastRun = null;
        $('advTable').hidden = true;
        $('advCombo').hidden = true;
        $('advAllow').textContent = '';
        BD.apply(run.combo.layout, run.combo.opts);
        $('advStatus').textContent = 'Combination applied. Press the button again to re-check.';
      });
    }

    $('advStatus').textContent = `${part.id}: ${run.measures.length} measures solved. Margins are min(solder, junction) in K; "board worst" covers every part.`;
  }

  $('advRows').addEventListener('click', e => {
    const b = e.target.closest('[data-apply]');
    if (!b || !lastRun) return;
    const m = lastRun.measures[+b.dataset.apply];
    lastRun = null;
    $('advTable').hidden = true;
    $('advCombo').hidden = true;
    $('advAllow').textContent = '';
    BD.apply(m.layout, m.opts);
    $('advStatus').textContent = `Applied: ${m.label}. Press the button again to look for more.`;
  });

  $('advRun').addEventListener('click', analyse);

  // Label the button with the selected part and flag stale results
  BD.onChange(() => {
    const part = BD.selected;
    $('advRun').textContent = part ? `Analyse ${part.id}` : 'Analyse selected part';
    if (lastRun && (lastRun.version !== BD.layoutVersion || !part || lastRun.partId !== part.id)) {
      $('advTable').hidden = true;
      $('advCombo').hidden = true;
      $('advAllow').textContent = '';
      if (!busy) $('advStatus').textContent = 'The board changed: press the button to analyse again.';
      lastRun = null;
    }
    if (mapOn && spotMap && part && (spotMap.partId !== part.id || spotMap.contextVersion !== BD.contextVersion) && !busy) {
      busy = true;
      ensureSpotMap(part).then(() => {
        busy = false;
        $('advStatus').textContent = `Best-spot map updated for ${part.id}.`;
      });
    }
  });
})();
