# Following the heat out of a SpaceVPX module

Interactive 3D exploded view of a conduction-cooled 3U SpaceVPX module with a split hardware / thermal view.
A steady-state nodal network (8 nodes, TRP fixed at 55 °C) is solved live in the browser: FPGA junction,
two parallel paths (lid → gap pad → frame, and balls → vias → PCB planes), wedge locks, chassis walls and baseplate.

- `index.html` — the whole site (Three.js from jsDelivr, no build step)
- `model.js` — the same thermal solver, runnable in Node for checks: `node -e "console.log(require('./model.js').solveThermal({}).T)"`

Inputs are generic values from public literature; geometry is generic, not a real product.

## Run locally

    npm install
    npm start          # http://localhost:3000

## Deploy

Railway: connect this repo; it runs `npm start` and serves on `$PORT`.

Author: Dante Cáceres · satellite thermal engineering · CFD
