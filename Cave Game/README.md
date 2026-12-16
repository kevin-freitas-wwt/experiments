# Cave Game

A first-person survey expedition and a modular cave kit. Levels are JSON (JavaScript Object Notation) grids; every section is carved inside the same bounding cube with fixed mouth shapes, so any two sections that both open onto a shared face line up automatically.

Not listed on the experiments index.

## Running

```bash
python3 "Cave Game/serve.py" 8765     # from the experiments folder
```

Open http://localhost:8765/Cave%20Game/ (ES modules need `http://`, not `file://`). Three.js loads from jsDelivr via an importmap; there is no build step. `serve.py` is a plain static server that sends `Cache-Control: no-store`; with `python3 -m http.server` Chrome will happily keep stale modules across reloads and you end up hard-refreshing after every edit.

Descent is the default expedition. Recover three field logs at the amber beacons, then use the OUT beacon at the entrance to extract. Red flares mark places to investigate. Blue supply cases refill the five-flare pack once per case. Each recovered log sets a checkpoint, as does the CP relay near the lava. The pause menu lets you reread recovered logs or return to your checkpoint. Reloading or changing levels starts a new run.

Training (`?level=sample`) has one log across a lava pool and a shorter route home. Gallery (`?level=gallery`) displays the kit, with unlimited flare throws and no extraction objective. Append `&pose=x,y,z,yaw,pitch` to a level URL to preview a still without the interface.

## Controls

Click the entry button to capture the mouse. Use Controls to choose a movement preset, set sound volume or reduce motion. The browser remembers these preferences when storage is available.

| Input | Action |
| --- | --- |
| ESDF (default), WASD (alternate) or arrows | Move |
| Mouse, Shift | Look, run |
| Space, or A in ESDF mode | Hold to lift, release to sink |
| X, C | Toggle hover while airborne, descend |
| R | Use a beacon, collect a supply case or extract |
| Hold left click or Z | Cut through an amber-veined cave-in with the helmet laser |
| T | Toss a TNT stick |
| Q, B | Throw a flare, place a numbered marker on dry ground |
| G | Sweep the rock and get a straight-line bearing to a log or the exit |
| L, V | Toggle headlamp, change focus |
| M, [ and ] | Pause on the survey map, browse elevation layers |
| I, Esc | Toggle cell information, pause and release the mouse |

Three cave-ins obstruct Descent, and one blocks the first passage in Training. An amber reticle marks a breakable pile. Laser progress stays on the pile if you look away. TNT becomes available again three seconds after each throw. Cleared passages stay open for the rest of the run, including after checkpoint recovery. An × on the map marks an uncleared pile in a visited cell.

Hover over the lip of a shaft before moving sideways. On the map, north is up. Orange passages contain liquid, diamonds indicate beacons and the green triangle shows your heading. The map shows the last 24 markers. Thrown flares last 75 seconds, with up to five lit at once.

## The cube

`CELL = 6` units: floor at local `y = 0`, ceiling at `y = 6`, walls at `±3`. Every section is carved out of that cube and all its rock faces inward, so from outside a cell you look straight through into it, which is what makes the gallery readable without a cutaway mode.

## Section kit (`src/sections.js`)

| Type | Openings (rot 0) | Notes |
| --- | --- | --- |
| `corridor` | n s | straight pass-through |
| `corner` | n e | 90° turn |
| `tee` | n s e | one side opens off |
| `cross` | n e s w | both sides open off |
| `end` | n | dead end |
| `chimney` | s up | dead end under a ceiling hole; hold Space to rise through it |
| `shaft` | up down | vertical pass-through |
| `pit` | n down | dead end over a drop |
| `well` | n s down | passage with a floor hole |
| `cap` | n s up | passage with a ceiling hole |
| `pool` | n s | wide low chamber of liquid, held in by a rock sill just inside each mouth |
| `channel` | n s | liquid runs face to face; chain channels to make a river, and cap the ends with pools |

`n` is `-z`, `e` is `+x`. `rot` is quarter turns clockwise seen from above (0 to 3); wall openings rotate, `up`/`down` do not. `rotatedOpenings( type, rot )` gives the world-facing set.

A section is carved, not assembled: `src/caves.js` writes a signed distance field (negative is air) made of an elliptical tube from every wall opening to the centre, a fluted shaft from every floor or ceiling opening, a sphere chamber wherever three or more meet, three octaves of value noise that pinch and swell the passage, and small spheres and capsules added back as rubble and stalactites. Marching cubes (Three.js's `MarchingCubes` addon, 30³ samples per cell) turns the field into one inward-facing mesh, shaded smoothly with the field gradient as its normals. The rock texture is triplanar: colour and bump are projected along each world axis (one tile per 3 units) and blended by the surface normal, so walls, floor and ceiling all read at the same density with no stretching.

Two rules keep sections connectable. Noise fades to zero within `1.3` units of any open face, so a tube mouth at the cell boundary is always the same fixed ellipse (`3.2` wide, floor to `3.4`) or fourfold shaft profile (nominal radius `1.3`) and lines up with the neighbour's. A `0.15` shell of rock is forced along every closed face, pierced only by the exact mouth shape, so air never leaks out of the cube.

## Level JSON (`levels/*.json`)

```json
{
    "name": "sample",
    "blurb": "Shown on the entry sheet.",
    "ground": false,
    "labels": false,
    "fog": 0.05,
    "spawn": { "x": 0, "y": 0, "z": 0, "yaw": 3.14159 },
    "cells": [
        { "x": 0, "y": 0, "z": 0, "type": "end", "rot": 2 },
        { "x": 0, "y": 0, "z": 1, "type": "corridor", "rot": 0, "label": false }
    ]
}
```

Cells are in grid units (world position is `cell * CELL`). `spawn` may be fractional; `yaw` is radians, `0` faces north. `ground` adds a flat plane at `y = 0`; `labels` hangs a type/blurb sprite in front of each cell unless that cell sets `label: false`. `ambient` scales the hemisphere fill light (default 0.6, cave-dark; the gallery uses 9 so every exhibit is lit). `view` is the draw distance in cells (default 5): cells further than that from the player are hidden, and unless `fog` is given the fog density is set so the cut-off is already invisible.

`pool` and `channel` cells are filled with a glowing liquid at `y = 0.45`: lava (`#ff5a1a`) by default, or any CSS colour given as `"liquid": "#28d7ff"` on the cell. The surface is a flat mesh trimmed to the carved air so it never shows through rock, shaded by a small unlit shader: three layers of tileable noise scroll and warp one another so dark crust drifts over molten colour, with a slow pulse. One point light of the same colour floods the cell and breathes with it (sine plus noise), and a wide soft halo sprite hangs over the surface. The player gets an early temperature warning near liquid. Heat accumulates only on contact, measured by casting down onto the actual liquid mesh. Two seconds of sustained contact nearly fills the gauge. At full heat the player returns to the last checkpoint with logs intact. Fly across using Space and X. Step onto dry rock to cool off.

Set `"blocked": true` on a dry corridor to add a cave-in aligned to its rotation.

Set `station` to `supply`, `checkpoint` or a log title defined in `src/gear.js` on a dry cell with a solid floor. The entrance is added automatically in expedition levels. Use `lamp: true` for a hanging lamp and `flare: true` for a smoking road flare. Lamp intensity occasionally dips unless reduced motion is enabled.

On load, every opening is checked against its neighbour. A face that opens into a closed face logs a `console.warn` naming both cells.

## Implementation

| File | Purpose |
| --- | --- |
| `src/main.js` | Rendering, input, pause menu, preferences and HUD |
| `src/player.js` | Movement, collision, head motion, heat and recovery |
| `src/gear.js` | Beacons, objectives, throwable flares, markers and sonar |
| `src/rocks.js`, `src/clearing.js` | Stone shapes and placement, cave-ins, laser, TNT and debris |
| `src/map.js` | Explored passages and elevation layers |
| `src/sound.js` | Locally synthesized audio, directional effects and reverb |
| `src/effects.js` | Headlamp, water, dust and embers |
| `src/sections.js`, `src/level.js` | Section definitions, level loading, placement and connectivity |
| `src/caves.js`, `src/materials.js`, `src/noise.js` | Carving, occlusion, procedural rock, survey sweep and lava |
| `src/flare.js`, `src/lamp.js`, `src/glow.js` | Light fixtures, smoke and halos |

Player collision checks nearby meshes at three heights. A downward ray finds the floor and a headroom check limits ascent. Rock faces point inward, so walking in from outside the gallery still works. Falling below y = −40 triggers recovery.

## Route checks

The browser game needs no build step. For the optional Node test, run these commands from the Cave Game directory. This copies the code to a temporary directory so the test dependency stays outside the project.

```sh
test_dir=$(mktemp -d)
cp -R src levels tests "$test_dir/"
npm install --prefix "$test_dir" --ignore-scripts three@0.186.1
node "$test_dir/tests/routes.mjs"
node "$test_dir/tests/routes.mjs" 30
```

The test generates the real cave geometry, walks both missions to extraction, checks cave-in collision, both clearing tools, checkpoint recovery and supply pickup, and loads Gallery. It stubs texture drawing and audio. Use a WebGL browser to check the rendered scene, pointer lock, map, controls and sound.
