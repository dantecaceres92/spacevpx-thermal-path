// Steady-state nodal thermal network of a conduction-cooled 3U SpaceVPX module.
// Solves G·T = Q with the TRP as a fixed-temperature boundary.
// All inputs are illustrative, generic values from public literature.
function solveThermal(inp) {
  const p = Object.assign({
    trp: 55,          // °C, TRP boundary
    qFpga: 18,        // W, FPGA dissipation
    qRest: 6,         // W, rest of the hero module (distributed on the frame)
    qOthers: 40,      // W, the other four modules in the chassis
    gWedge: 3,        // W/K, wedge lock conductance per card edge
    kPad: 1.5,        // W/m·K, gap pad between FPGA lid and frame
    nVias: 200,       // thermal vias under the BGA
    viaEff: 0.85,     // via efficiency (vias in/near pads)
  }, inp || {});

  const kAl = 167, kCu = 390, kFr4z = 0.35, kSolder = 50;
  const R = {};
  // Chassis
  R.base = 1 / (1500 * 0.20 * 0.15);                 // baseplate to TRP: h·A, bolted with filler
  R.wall = 0.06 / (kAl * 2 * 0.006 * 0.20);          // card-guide walls down to baseplate, L/(kA)
  R.wedge = 1 / (2 * p.gWedge);                      // two card edges in parallel
  // Hero module, top path (FPGA lid -> gap pad -> frame -> edges)
  const aFpga = 0.035 * 0.035;
  R.jcTop = 0.30;                                    // junction to lid, datasheet-type value
  R.pad = 0.0005 / (p.kPad * aFpga);                 // t/(kA)
  R.spreadF = 0.10;                                  // spreading into frame (Song–Yovanovich type)
  R.frame = 0.10 / (4 * kAl * 0.003 * 0.16);         // centre to both edges, L/(4kA)
  // Bottom path (junction -> balls -> vias -> PCB planes -> card edge)
  R.jBall = 1.2;                                     // junction to balls (package substrate)
  const nBalls = 1156, dBall = 0.0005, hBall = 0.0004;
  R.balls = hBall / (kSolder * nBalls * Math.PI * dBall * dBall / 4);
  const aVia = Math.PI / 4 * (0.0003 ** 2 - 0.00025 ** 2);
  const rVia = 0.0008 / (kCu * aVia);                // half board thickness to inner planes
  const rViaArr = p.nVias > 0 ? rVia / (p.nVias * p.viaEff) : Infinity;
  const rFr4 = 0.0008 / (kFr4z * aFpga);
  R.vias = 1 / (1 / rViaArr + 1 / rFr4);
  const kxy = 30;                                    // in-plane effective k of the multilayer
  R.pcb = 0.10 / (4 * kxy * 0.0016 * 0.16);          // planes to both card edges
  R.edge = 0.30;                                     // PCB edge clamped to frame rail

  // Unknown nodes
  const N = ['J', 'C', 'F', 'S', 'P', 'E', 'Rl', 'B'];
  const idx = Object.fromEntries(N.map((n, i) => [n, i]));
  const n = N.length;
  const G = Array.from({ length: n }, () => new Array(n).fill(0));
  const Q = new Array(n).fill(0);
  const link = (a, b, r) => {
    const g = 1 / r;
    if (a === 'TRP') { G[idx[b]][idx[b]] += g; Q[idx[b]] += g * p.trp; return; }
    const i = idx[a], j = idx[b];
    G[i][i] += g; G[j][j] += g; G[i][j] -= g; G[j][i] -= g;
  };
  link('J', 'C', R.jcTop);
  link('C', 'F', R.pad + R.spreadF);
  link('F', 'E', R.frame);
  link('J', 'S', R.jBall);
  link('S', 'P', R.balls + R.vias);
  link('P', 'E', R.pcb + R.edge);
  link('E', 'Rl', R.wedge);
  link('Rl', 'B', R.wall);
  link('TRP', 'B', R.base);
  Q[idx.J] += p.qFpga;
  Q[idx.F] += p.qRest;
  Q[idx.Rl] += p.qOthers;

  // Gaussian elimination
  const A = G.map((r, i) => r.concat([Q[i]]));
  for (let c = 0; c < n; c++) {
    let m = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r;
    [A[c], A[m]] = [A[m], A[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  const T = {};
  N.forEach((k, i) => { T[k] = A[i][n] / A[i][i]; });
  T.TRP = p.trp;
  const qTop = (T.J - T.C) / R.jcTop;
  const qBot = (T.J - T.S) / R.jBall;
  // Solder joint: the ball layer sits between S (top of balls) and P; report the hotter side
  T.solder = T.S - qBot * R.balls / 2;
  const limits = { solder: 85, junction: 110 };
  return {
    p, R, T, qTop, qBot,
    qModule: p.qFpga + p.qRest,
    qTotal: p.qFpga + p.qRest + p.qOthers,
    margin: { solder: limits.solder - T.solder, junction: limits.junction - T.J },
    limits,
  };
}
if (typeof module !== 'undefined') module.exports = { solveThermal };
