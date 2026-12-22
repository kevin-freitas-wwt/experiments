# Local dependencies

* [WebSfM](https://github.com/fdahle/websfm/tree/8318badec6620c9a6dfe1b800829871d4489b05a) v1.2.0, MIT, see LICENSE and third-party.json. The unmodified single-threaded sift, matching and reconstruction WebAssembly binaries are from src/wasm. To regenerate websfm.js, copy websfm-entry.js to the upstream project root, create stub.js containing `export default null`, then run the following from that directory. The aliases drop unused EXIF, coordinate reference and map features. Parallax uses pixel coordinates and supplies camera metadata itself.

```
esbuild websfm-entry.js --bundle --format=esm --minify --define:globalThis.crossOriginIsolated=false --alias:exifr=./stub.js --alias:proj4=./stub.js '--alias:epsg-index/all.json?url=./stub.js' --outfile=websfm.js
```

* [visloc-rs](https://github.com/rsasaki0109/visloc-rs/tree/1f8242c757d6252628ff7db805d839788b4e57e9/bindings/wasm), MIT, see visloc-LICENSE.txt. profiles.js and tracking.worker.js come from bindings/wasm/web (single-threaded module path adjusted). visloc_wasm.js and visloc_wasm_bg.wasm are the project's published single-threaded build from https://rsasaki0109.github.io/visloc-rs/slam/pkg/ retrieved 2026-12-22. No demo, upload, telemetry or external service is used.
