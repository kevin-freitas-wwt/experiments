# experiments

A small collection of standalone web experiments. Each lives in its own
folder and runs as static HTML/CSS/JS — open the folder's `index.html`
locally, or visit the live site at
**[kevin-freitas-wwt.github.io/experiments](https://kevin-freitas-wwt.github.io/experiments/)**.

## Projects

- **[Parallax](https://kevin-freitas-wwt.github.io/experiments/Parallax/)** — scan a room corner using video and phone motion. Orbit a color mesh or point cloud, estimate distances, and keep recordings in local browser storage.
- **[Rivian R1S Explorer](https://kevin-freitas-wwt.github.io/experiments/Rivian%20R1S%20Explorer/)** — interactive WebGL 2 model of the Gen 2 Quad-Motor R1S with 89 selectable parts, an exploded view, cabin tours and photo mode. Runs offline.
- **[Platemap](https://kevin-freitas-wwt.github.io/experiments/Platemap/)** — 1.45 million US restaurants on one map: counts, heat (rescaled to the screen), per capita by ZIP (restaurants per 10k residents, or a cuisine's share vs. national), food deserts, chains vs. independents, two-cuisine and two-ZIP compare, a radius report for any pin (nearest of every cuisine, what's absent), the words over-represented in local restaurant names, and a PNG share card. Foursquare OS Places + Census ZCTA + CDC PLACES tiled with tippecanoe into static PMTiles. MapLibre, no build step, no API keys
- **[Base36](https://kevin-freitas-wwt.github.io/experiments/Base36/)** — ten digits and twenty-six letters as one number system: two-way converter (BigInt-exact, fractions), a place-value breakdown, length comparison against binary/decimal/hex, and a dependency-free `base36.js` to drop into any page
- **[Lucky](https://kevin-freitas-wwt.github.io/experiments/Lucky/)** — lucky imaging in the browser: step through every frame of a planetary or star-field clip, score each for sharpness (Laplacian variance, Tenengrad, star FWHM and count, signal-only so codec noise doesn't vote), keep the best N% and export them as a PNG zip plus a CSV of scores for your stacker. Nothing is uploaded
- **[Redline](https://kevin-freitas-wwt.github.io/experiments/Redline/)** — edit video by editing its transcript: on-device Whisper (word-timestamped, WebGPU/WASM) with words that follow playback; strike, bleep or drag-to-move any text and the export re-cuts the file with WebCodecs at source resolution, cuts snapped to silence with crossfaded audio. Optional pause tightening, burned-in captions, jump-cut punch-in, filler pass, find-and-strike, SRT/VTT and audio-only export. Nothing is uploaded
- **[Vantage](https://kevin-freitas-wwt.github.io/experiments/Vantage/)** — client telemetry three ways in WebGPU: orbit a 250,000-point request cloud, watch traffic arc between 40 data centers on a globe with true limb occlusion, and read utilization as a 4,096-bar terrain. One synthetic dataset, single instanced draw calls, no build step
- **[Triptych](https://kevin-freitas-wwt.github.io/experiments/Triptych/)** — three WebGPU studies in one canvas: a raymarched Mandelbulb observatory, suminagashi ink marbling on a real Navier–Stokes solver, and a Gray–Scott reaction-diffusion culture. One GPU context, three switchable worlds, each with its own design, no build step
- **[Triangulate](https://kevin-freitas-wwt.github.io/experiments/Triangulate/)** — crowd triangulation: sight a target through your phone's camera and each shot casts a compass-bearing ray on a map; rays from different spots least-squares into a lat/lon/altitude fix with an error radius. Hand-plot mode for desktop, photos stored locally per ray
- **[Ucomms](https://kevin-freitas-wwt.github.io/experiments/Ucomms/)** — text messenger that transmits over sound: audible, near-ultrasonic, or fully silent bands. FSK modem in pure Web Audio with live word-by-word receive, delivery acks with resend, a waterfall spectrogram, and an optional 6-digit cipher; offline-capable PWA
- **[Latch](https://kevin-freitas-wwt.github.io/experiments/Latch/)** — six working UI mechanisms with zero script tags: anchored callouts, `:has()` state, typed properties, scoped styles, discrete transitions, routed panels. Every one verified in headless Firefox *and* Chromium
- **[Panes](https://kevin-freitas-wwt.github.io/experiments/Panes/)** — one aquarium spread across every browser window on your desktop; fish live in real screen coordinates, so dragging a window pushes the water
- **[Roomtone](https://kevin-freitas-wwt.github.io/experiments/Roomtone/)** — a reading surface that reshapes itself to the sound of the room; silence lets it bloom, typing strips it back, a nearby voice blurs anything private
- **[Choreo](https://kevin-freitas-wwt.github.io/experiments/Choreo/)** — Swiss editorial page choreographed entirely in CSS: scroll timelines, anchored footnotes, cross-document view transitions, zero script tags
- **[Airgap](https://kevin-freitas-wwt.github.io/experiments/Airgap/)** — on-device text rewriter using Chrome's built-in Gemini Nano, with a live monitor proving zero network requests
- **[Pop o'Clock](https://kevin-freitas-wwt.github.io/experiments/Pop%20o'Clock/)** — clock with audible pop ticks
- **[Pic Shop](https://kevin-freitas-wwt.github.io/experiments/Pic%20Shop/)** — image editor
- **[Pixel Pics](https://kevin-freitas-wwt.github.io/experiments/Pixel%20Pics/)** — pixel art tool
- **[Vid Stacker Web](https://kevin-freitas-wwt.github.io/experiments/Vid%20Stacker%20Web/)** — web version of the Vid Stacker frame stacker
- **[Innertris](https://kevin-freitas-wwt.github.io/experiments/Innertris/)** — first-person Tetris, fly into the well and bump pieces to move them, fire a laser to spin them
- **[Strata](https://kevin-freitas-wwt.github.io/experiments/Strata/)** — endless voxel landscape generated chunk by chunk in workers as you walk: one seed word, nine biomes, forests and seas, baked vertex AO, walk/swim/fly. Three.js, no build step
- **[Lectern](https://kevin-freitas-wwt.github.io/experiments/Lectern/)** — teleprompter with camera underlay, recording to Photos, edge light, eye-contact mode and cues. One page, works offline
- **[Scatter](https://kevin-freitas-wwt.github.io/experiments/Scatter/)** — storage with no server: files are Reed–Solomon split into one shard per browser in a shared vault, any k of n rebuild them, peers repair each other. WebRTC via Trystero on public Nostr relays (handshake only), BroadcastChannel for local tabs

## Adding a new project

1. Drop a new folder at the repo root containing an `index.html`.
2. Add a link to it in the root `index.html`.
3. Commit and push — GitHub Pages picks it up automatically.
