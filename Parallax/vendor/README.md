# Local dependencies

* [WebSfM](https://github.com/fdahle/websfm/tree/8318badec6620c9a6dfe1b800829871d4489b05a) v1.2.0, MIT, see LICENSE and third-party.json. The unmodified single-threaded sift, matching and reconstruction WebAssembly binaries are from src/wasm. To regenerate websfm.js, copy websfm-entry.js to the upstream project root, create stub.js containing `export default null`, then run the following from that directory. The aliases drop unused EXIF, coordinate reference and map features. Parallax uses pixel coordinates and supplies camera metadata itself.

```
esbuild websfm-entry.js --bundle --format=esm --minify --define:globalThis.crossOriginIsolated=false --alias:exifr=./stub.js --alias:proj4=./stub.js '--alias:epsg-index/all.json?url=./stub.js' --outfile=websfm.js
```

* [visloc-rs](https://github.com/rsasaki0109/visloc-rs/tree/1f8242c757d6252628ff7db805d839788b4e57e9/bindings/wasm), MIT, see visloc-LICENSE.txt. profiles.js and tracking.worker.js come from bindings/wasm/web (single-threaded module path adjusted). visloc_wasm.js and visloc_wasm_bg.wasm are the project's published single-threaded build from https://rsasaki0109.github.io/visloc-rs/slam/pkg/ retrieved 2026-12-22. No demo, upload, telemetry or external service is used.

* [Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/4472b7362082ad9968fee890ca0f1e5aca36b93d), Apache 2.0. The ONNX Community quantized model at `onnx/model_quantized.onnx` is stored as `depth/depth.onnx`. See `depth/LICENSE-model`. The app uses the supplied image normalization and a smaller inference size for mobile browsers.
* [ONNX Runtime Web 1.22.0](https://github.com/microsoft/onnxruntime/tree/v1.22.0/js/web), MIT. The browser module and SIMD WebAssembly runtime in `depth/` come from the onnxruntime-web npm package's dist directory. See `depth/LICENSE-ORT` and `depth/ThirdPartyNotices.txt`. These files load only when AI depth is selected.
