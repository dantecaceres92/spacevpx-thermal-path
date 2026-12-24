/**
 * Steady-state nodal thermal network of a conduction-cooled 3U SpaceVPX module.
 *
 * Solves G·T = Q with the TRP (on the baseplate) as a fixed-temperature boundary.
 * All inputs are illustrative, generic values from public literature.
 *
 * Nodes:
 *   J   FPGA junction
 *   C   FPGA lid (case top)
 *   F   frame hot spot under the FPGA
 *   S   board under the FPGA (solder joint)
 *   P   PCB copper planes
 *   E   card edge (frame rail)
 *   Rl  card guide (chassis wall)
 *   TRP baseplate, fixed
 */
function solveThermal(input) {
  const p = Object.assign({
    trp: 55,       // °C, TRP boundary
    qFpga: 18,     // W, FPGA dissipation
    qRest: 6,      // W, rest of this module (distributed on the frame)
    qOthers: 40,   // W, the other four modules in the chassis
    gWedge: 3,     // W/K, wedge-lock conductance per card edge
    kPad: 1.5,     // W/m·K, gap pad between FPGA lid and frame
    nVias: 200,    // thermal vias under the BGA
    viaEff: 0.85,  // via efficiency (vias in or near the pads)
    rJcTop: 0.30,  // K/W, θjc to the lid (datasheet type value)
    rJb: 1.25      // K/W, θjb to the board (datasheet type value)
  }, input || {});

  const kAl = 167;     // W/m·K, aluminium 6061
  const kCu = 390;     // W/m·K, copper plating
  const kFr4z = 0.35;  // W/m·K, FR-4 through the thickness

  // ----- Thermal resistances, K/W -----
  const R = {};

  // Chassis
  R.wall = 0.06 / (kAl * 2 * 0.006 * 0.20);   // two guide walls down to the baseplate, L/(kA)
  R.wedge = 1 / (2 * p.gWedge);               // two card edges in parallel

  // FPGA package: two-resistor model (datasheet type values)
  const aFpga = 0.035 * 0.035;
  R.jcTop = p.rJcTop;                         // θjc to the lid
  R.jb = p.rJb;                               // θjb to the board, substrate and balls included

  // Top path: lid -> gap pad -> frame -> both edges
  R.pad = 0.0005 / (p.kPad * aFpga);          // t/(kA)
  R.spreadF = 0.10;                           // spreading into the frame
  R.frame = 0.10 / (4 * kAl * 0.003 * 0.16);  // centre to both edges, L/(4kA)

  // Bottom path: board -> vias -> copper planes -> both edges
  const aVia = Math.PI / 4 * (0.0003 ** 2 - 0.00025 ** 2);
  const rVia = 0.0008 / (kCu * aVia);         // half the board thickness, to the inner planes
  const rViaArray = p.nVias > 0 ? rVia / (p.nVias * p.viaEff) : Infinity;
  const rFr4 = 0.0008 / (kFr4z * aFpga);
  R.vias = 1 / (1 / rViaArray + 1 / rFr4);

  const kxy = 30;                             // in-plane effective k of the multilayer
  R.pcb = 0.10 / (4 * kxy * 0.0016 * 0.16);   // planes to both card edges
  R.edge = 0.30;                              // PCB edge to frame rail

  // ----- Assemble the conductance matrix -----
  const names = ['J', 'C', 'F', 'S', 'P', 'E', 'Rl'];
  const idx = Object.fromEntries(names.map((n, i) => [n, i]));
  const n = names.length;
  const G = Array.from({ length: n }, () => new Array(n).fill(0));
  const Q = new Array(n).fill(0);

  const link = (a, b, r) => {
    const g = 1 / r;
    if (a === 'TRP') {
      G[idx[b]][idx[b]] += g;
      Q[idx[b]] += g * p.trp;
      return;
    }
    const i = idx[a];
    const j = idx[b];
    G[i][i] += g;
    G[j][j] += g;
    G[i][j] -= g;
    G[j][i] -= g;
  };

  link('J', 'C', R.jcTop);
  link('C', 'F', R.pad + R.spreadF);
  link('F', 'E', R.frame);
  link('J', 'S', R.jb);
  link('S', 'P', R.vias);
  link('P', 'E', R.pcb + R.edge);
  link('E', 'Rl', R.wedge);
  link('TRP', 'Rl', R.wall);

  Q[idx.J] += p.qFpga;
  Q[idx.F] += p.qRest;
  Q[idx.Rl] += p.qOthers;

  // ----- Gaussian elimination with partial pivoting -----
  const A = G.map((row, i) => row.concat([Q[i]]));
  for (let c = 0; c < n; c++) {
    let m = c;
    for (let r = c + 1; r < n; r++) {
      if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r;
    }
    [A[c], A[m]] = [A[m], A[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }

  const T = {};
  names.forEach((k, i) => { T[k] = A[i][n] / A[i][i]; });
  T.TRP = p.trp;
  T.B = p.trp;
  T.solder = T.S;

  const qTop = (T.J - T.C) / R.jcTop;
  const qBot = (T.J - T.S) / R.jb;
  const limits = { solder: 85, junction: 110 };

  return {
    p,
    R,
    T,
    qTop,
    qBot,
    qModule: p.qFpga + p.qRest,
    qTotal: p.qFpga + p.qRest + p.qOthers,
    margin: {
      solder: limits.solder - T.solder,
      junction: limits.junction - T.J
    },
    limits
  };
}

// Allows running the same solver in Node: require('./js/thermal-model.js').solveThermal()
if (typeof module !== 'undefined') module.exports = { solveThermal };
