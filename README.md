# Following the heat out of a SpaceVPX module

Interactive 3D story of a conduction-cooled 3U SpaceVPX module, from a spacecraft in low orbit down to the
FPGA solder joint, with a split hardware / thermal view and a steady-state nodal thermal model solved live
in the browser (7 nodes, TRP fixed at 55 °C on the baseplate).

## Files

    index.html             page structure
    css/style.css          styles
    js/thermal-model.js    nodal solver (G·T = Q), also runs in Node
    js/ui.js               steps, thermal panel, network diagram, controls, full screen
    js/uncertainty.js      sensitivity (tornado) and Monte Carlo of the solder and junction margins
    js/board-model.js      2D board model: PCB and frame on a 2.5 mm grid, component mounting paths
    js/board.js            board designer: drag components, live temperature map and margin table
    js/board-advisor.js    suggested fixes, best combination, allowable power and best-spot map
    js/scene.js            3D scene: chassis, exploded module, split view, camera path
    js/satellite.js        spacecraft model with procedural textures
    js/background.js       space and Earth background shader

Three.js is loaded from jsDelivr; there is no build step.

Check the solver from the command line:

    node -e "console.log(require('./js/thermal-model.js').solveThermal({}).T)"

## Run locally

    npm install
    npm start          # http://localhost:3000

## Deploy

Railway: connect this repo; it runs `npm start` and serves on `$PORT`.

Inputs are generic values from public literature; geometry is generic, not a real product.

Author: Dante Cáceres · satellite thermal engineering · CFD
