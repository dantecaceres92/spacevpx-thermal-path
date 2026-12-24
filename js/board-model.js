/**
 * 2D steady-state thermal model of a conduction-cooled 3U board.
 *
 * Two conducting layers on the same grid:
 *   - the PCB (effective in-plane conductivity of the copper/FR-4 stack)
 *   - the aluminium heat frame
 * Both long edges are the card edges clamped by the wedge locks, held at T_edge.
 * The layers touch at the standoffs and wherever a component has a gap pad to the frame.
 *
 * Each component is one junction node joined to the cells under its footprint
 * through the resistance of its mounting type:
 *   bga     θjb to the board; optional θjc + gap pad to the frame
 *   pad     exposed-pad parts (QFN, power SMD): θjc to the pad, solder layer,
 *           vias under the pad with an efficiency that drops with distance to the pad
 *   leaded  gull-wing parts (SOIC, QFP): θ junction-to-lead, then the leads in parallel
 *
 * Solved by successive over-relaxation, warm-started from the previous solution.
 */
(function (root) {
  const BOARD = { length: 160, height: 100, cell: 2.5 };   // mm
  const NX = BOARD.length / BOARD.cell;                    // 64
  const NY = BOARD.height / BOARD.cell;                    // 40
  const N = NX * NY;

  const MAT = {
    kxy: 30,          // W/m·K, PCB in-plane effective
    tPcb: 0.0016,     // m
    kz: 0.35,         // W/m·K, FR-4 through the thickness
    kAl: 167,         // W/m·K, frame
    tFrame: 0.003,    // m
    kCu: 390,         // W/m·K, via plating
    kSolder: 50,      // W/m·K
    tSolder: 0.0001,  // m, solder layer under an exposed pad
    rEdge: 0.6,       // K/W, PCB edge to frame rail, per card edge
    gStandoff: 0.5,   // W/K, each screwed standoff PCB <-> frame
    kBossPad: 3,      // W/m·K, gap pad between a frame boss and the back of the PCB
    tBossPad: 0.0005  // m
  };

  // Standoff positions (mm)
  const STANDOFFS = [];
  for (const x of [8, 44, 80, 116, 152]) for (const y of [20, 80]) STANDOFFS.push([x, y]);

  // Resistance of one via through half the board (surface pad to inner planes)
  const VIA_R = 0.0008 / (MAT.kCu * Math.PI / 4 * (0.0003 ** 2 - 0.00025 ** 2));

  // Via efficiency against distance from the pad edge (mm): 1 inside the pad
  const viaEfficiency = d => Math.exp(-Math.max(0, d) / 1.5);

  // Resistance from junction to board for one component, and its parts
  function componentPath(c) {
    const area = c.w * c.h * 1e-6; // footprint, m²
    if (c.mount === 'bga') {
      return { toBoard: c.rjb, solderOffset: 0 };
    }
    if (c.mount === 'pad') {
      const padArea = c.padW * c.padH * 1e-6;
      const rSolder = MAT.tSolder / (MAT.kSolder * padArea);
      const vias = c.vias > 0 ? c.vias * viaEfficiency(c.viaDist) / VIA_R : 0;
      const fr4 = MAT.kz * padArea / 0.0008;
      const rLocal = 1 / (vias + fr4);
      return { toBoard: c.rjc + rSolder + rLocal, solderOffset: rSolder / 2 + rLocal, rSolder, rLocal };
    }
    // leaded: leads in parallel, each a small copper-alloy bar
    const rLead = c.leadLen * 1e-3 / (c.leadK * c.leadW * c.leadT * 1e-6);
    const rLeads = rLead / c.leads;
    return { toBoard: c.rjl + rLeads, solderOffset: 0.5, rLeads, area };
  }

  function cellIndex(ix, iy) { return iy * NX + ix; }

  // An extra screw goes just beside the part, on the side with more room
  function screwPosition(c) {
    const side = c.x < BOARD.length / 2 ? 1 : -1;
    const x = Math.min(BOARD.length - 2, Math.max(2, c.x + side * (c.w / 2 + 3)));
    return [x, c.y];
  }

  function footprintCells(c) {
    const cells = [];
    for (let iy = 0; iy < NY; iy++) {
      const y = (iy + 0.5) * BOARD.cell;
      if (Math.abs(y - c.y) > c.h / 2) continue;
      for (let ix = 0; ix < NX; ix++) {
        const x = (ix + 0.5) * BOARD.cell;
        if (Math.abs(x - c.x) <= c.w / 2) cells.push(cellIndex(ix, iy));
      }
    }
    if (!cells.length) {
      const ix = Math.min(NX - 1, Math.max(0, Math.floor(c.x / BOARD.cell)));
      const iy = Math.min(NY - 1, Math.max(0, Math.floor(c.y / BOARD.cell)));
      cells.push(cellIndex(ix, iy));
    }
    return cells;
  }

  /**
   * components: [{ id, x, y, w, h, power, mount, ... }]
   *   optional per part: boss (frame pedestal under it), screw (extra standoff beside it)
   * tEdge: card-edge temperature (°C)
   * warm: previous result to start from (optional)
   * options: { kxy } board-level overrides (optional)
   */
  function solveBoard(components, tEdge, warm, options = {}) {
    const nC = components.length;
    const total = 2 * N + nC;          // PCB cells, frame cells, junctions
    const FR = N;                      // offset of frame cells
    const JN = 2 * N;                  // offset of junction nodes

    // Adjacency as lists of [neighbour, conductance]
    const adj = Array.from({ length: total }, () => []);
    const diag = new Float64Array(total);
    const rhs = new Float64Array(total);
    const link = (a, b, g) => {
      adj[a].push(b, g);
      adj[b].push(a, g);
      diag[a] += g;
      diag[b] += g;
    };
    const fixed = (a, g, t) => {
      diag[a] += g;
      rhs[a] += g * t;
    };

    const kxy = options.kxy || MAT.kxy;
    const gPcb = kxy * MAT.tPcb;               // square cells: k·t
    const gFrame = MAT.kAl * MAT.tFrame;
    const gEdgePcb = 1 / (MAT.rEdge * NX + 1 / (2 * gPcb));
    const gEdgeFrame = 2 * gFrame;

    for (let iy = 0; iy < NY; iy++) {
      for (let ix = 0; ix < NX; ix++) {
        const i = cellIndex(ix, iy);
        if (ix < NX - 1) {
          link(i, i + 1, gPcb);
          link(FR + i, FR + i + 1, gFrame);
        }
        if (iy < NY - 1) {
          link(i, i + NX, gPcb);
          link(FR + i, FR + i + NX, gFrame);
        }
        if (iy === 0 || iy === NY - 1) {
          fixed(i, gEdgePcb, tEdge);
          fixed(FR + i, gEdgeFrame, tEdge);
        }
      }
    }

    const screws = STANDOFFS.slice();
    components.forEach(c => { if (c.screw) screws.push(screwPosition(c)); });
    for (const [x, y] of screws) {
      const ix = Math.min(NX - 1, Math.max(0, Math.floor(x / BOARD.cell)));
      const iy = Math.min(NY - 1, Math.max(0, Math.floor(y / BOARD.cell)));
      const i = cellIndex(ix, iy);
      link(i, FR + i, MAT.gStandoff);
    }

    const info = components.map((c, k) => {
      const j = JN + k;
      const cells = footprintCells(c);
      const path = componentPath(c);
      const gBoard = 1 / path.toBoard / cells.length;
      cells.forEach(i => link(j, i, gBoard));
      let gFramePath = 0;
      if (c.mount === 'bga' && c.gapPad) {
        const rPad = 0.0005 / (c.kPad * c.w * c.h * 1e-6);
        gFramePath = 1 / (c.rjc + rPad + 0.10) / cells.length;
        cells.forEach(i => link(j, FR + i, gFramePath));
      }
      // Frame boss: a pedestal of the frame under the part, with a gap pad against
      // the back of the PCB over the footprint plus 2 mm all round
      if (c.boss) {
        const bossCells = footprintCells({ x: c.x, y: c.y, w: c.w + 4, h: c.h + 4 });
        const area = (c.w + 4) * (c.h + 4) * 1e-6;
        const gBoss = MAT.kBossPad * area / MAT.tBossPad / bossCells.length;
        bossCells.forEach(i => link(i, FR + i, gBoss));
      }
      rhs[j] += c.power;
      return { j, cells, path, gBoard, gFramePath };
    });

    // Initial guess
    const T = new Float64Array(total);
    if (warm && warm.T && warm.T.length === total) T.set(warm.T);
    else T.fill(tEdge + 5);

    // Successive over-relaxation
    const omega = 1.9;
    let iterations = 0;
    for (; iterations < 4000; iterations++) {
      let maxChange = 0;
      for (let a = 0; a < total; a++) {
        const list = adj[a];
        let s = rhs[a];
        for (let m = 0; m < list.length; m += 2) s += list[m + 1] * T[list[m]];
        const next = T[a] + omega * (s / diag[a] - T[a]);
        const change = Math.abs(next - T[a]);
        if (change > maxChange) maxChange = change;
        T[a] = next;
      }
      if (maxChange < 2e-4) break;
    }

    // Results per component
    const results = components.map((c, k) => {
      const { j, cells, path, gBoard, gFramePath } = info[k];
      const tj = T[j];
      let tBoard = 0;
      let qBoard = 0;
      let qFrame = 0;
      cells.forEach(i => {
        tBoard += T[i];
        qBoard += gBoard * (tj - T[i]);
        if (gFramePath) qFrame += gFramePath * (tj - T[FR + i]);
      });
      tBoard /= cells.length;
      const tSolder = tBoard + qBoard * path.solderOffset;
      return {
        id: c.id,
        tj,
        tBoard,
        tSolder,
        qBoard,
        qFrame,
        marginSolder: c.solderLimit - tSolder,
        marginJunction: c.tjLimit - tj
      };
    });

    let tMax = -Infinity;
    for (let i = 0; i < N; i++) tMax = Math.max(tMax, T[i]);

    let worstMargin = Infinity;
    results.forEach(r => { worstMargin = Math.min(worstMargin, r.marginSolder, r.marginJunction); });

    return { T, pcb: T.subarray(0, N), frame: T.subarray(N, 2 * N), results, iterations, tEdge, tMax, worstMargin };
  }

  const api = { BOARD, NX, NY, MAT, STANDOFFS, solveBoard, viaEfficiency, screwPosition };
  root.BoardModel = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
