# Parallax

[Open the scanner](https://kevin-freitas-wwt.github.io/experiments/Parallax/)

Parallax builds a textured 3D surface and color point cloud from overlapping views of a room. The camera, motion processing, photogrammetry, and saved library all run on the device. The initial living room is a synthetic example with known dimensions.

## Capture

1. Find a well-lit corner with still, textured objects at several distances. Keep the same phone orientation and lens throughout the scan. Allow camera and motion access.
2. Tap **Record**, start still, then walk a shallow arc around the scene. Keep the same objects in view. For plain walls, include corners, trim or the line where the floor or ceiling meets the wall in several photos. A pan from a fixed location provides little depth. The mint dots indicate visible detail or live feature tracks. The filmstrip shows the last few accepted views.
3. Return at a different height so the camera sees behind foreground edges. Aim for at least 20 sharp photos. **Build 3D scan** becomes available after six photos. Tap it when you're done. The timer counts up and there is no fixed recording duration or photo count. Keep the tab in the foreground and the phone in the same orientation.
4. Keep the tab in the foreground during processing. Larger scans can take several minutes. Tap the close button during processing to stop. If the source was saved, open its Library entry and choose **Rebuild** to run the reconstruction again.
5. Pan to put a detail at the center of the view. Drag to orbit around that detail. When the center falls in a gap, the viewer estimates depth from nearby geometry. Twist two fingers to roll, pinch to zoom and slide both fingers to pan. On desktop use Shift-drag or Q and E to roll, and the mouse wheel to zoom. Reset restores the original angle. Switch between **Surface**, **Points** and **Photos**. With the ruler enabled, tap two surface locations for their estimated straight-line distance.
6. In **Library**, open the information button for the number of aligned photos, depth maps and landmarks, plus motion tracking counts and **Load recording** for an optional video replay. For an existing multi-photo scan, choose **Rebuild as copy** in its information panel to apply wall recovery and compare the results. The original stays in your library. Delete removes the selected scan.

## Inspect a scan

Choose **Photos** and tap a camera dot, use the arrows or scrub through the saved photos. Tap the thumbnail to see the original. The mint camera outline shows the estimated position and field of view. Its triangle marks the top edge. The dotted path stops at gaps in registration. When a scan has several parts, each part has its own coordinates. The slider spans the whole recording.

**Aligned** means the solver placed the camera. **Motion aligned** means the tracked path supplied its pose. **Depth** marks a view selected for a depth map. **Stereo** means the image was used to estimate depth in other views. Mint shading marks the exact triangles colored by that photo, including any interpolated surfaces that use its texture. This shading does not indicate measurement accuracy.

Older scans show any available alignment and depth records. Use **Library → ⓘ → Rebuild as copy** to calculate camera positions and texture assignments from their saved photos. No camera positions or source imagery are included in diagnostic reports.

## Recording and extending a scan

The grid above the live camera tracks approximate viewing directions. White marks the current view. Mint means three or more saved photos face that way. With no usable motion data, horizontal coverage follows relative image displacement. The map can drift and cannot establish which physical surfaces will reconstruct. The tracking or visual match indicator shows correspondence quality. The photo score also considers exposure, sharpness, detail and overlap. The scanner favors stronger views and prompts you to slow down, return to recognizable features or change height.

Choose **Library → ⓘ → Resume scanning**. Match the original orientation and lens. Start near a previously captured textured area and repeat several views before moving on. Record at least six new photos. This makes an independent copy and needs space to duplicate the original recording. Each session has its own video when available. If the views cannot be matched, inspect separate parts under the scan title.

## Processing options

Both options are off by default. Set them before recording or when rebuilding a copy. They can increase memory use and processing time considerably.

* **High quality** records up to 1,440 pixels on the long edge, uses more camera refinement and stereo iterations, up to 22 depth views per section at up to 512 pixels, a finer volume and a larger texture atlas. Rebuilding cannot increase the original photo resolution.
* **AI depth** loads about 38 MB of model and runtime files from this site. Depth Anything V2 Small predicts relative inverse depth for each selected image. A trimmed fit checks those predictions against stereo measurements. Only empty samples with nearby support can be filled. This option works independently of gap filling and cannot supply physical scale. Failed fits are skipped. If the runtime fails, reconstruction can continue without further AI processing.

## Scene tools

Tap the sliders button beside the ruler.

* **Walkthrough** starts at a reconstructed camera when available. Drag to look around and hold the arrows to move. Use + and − for elevation, or WASD on desktop. There is no collision detection. Reset returns to the start.
* **Confidence** colors vertices by depth evidence. Mint is stereo, amber is interpolation and pink is inferred geometry including estimated walls and AI. Colors indicate the strongest available evidence. They are not calibrated probabilities.
* **Clipping plane** temporarily hides one side of a horizontal or vertical slice. Flip changes which side is visible. Exports keep the full model.
* **Clean up** erases geometry through the entire depth of a dragged rectangle. Toggle Erase off to change the angle. Undo restores the last selection. Save copy keeps the trimmed part as a separate scan. Its source photos and texture atlas still contain the original scene. Rebuilding uses the original photos.
* **Floor plan** projects the scanned mesh from above, with brighter marks where several heights overlap. Approximate dimensions cover the scanned extent, including objects. Unscaled scenes use percentages of the longest side.

In **Photos**, tap the camera button to move to the selected photo's estimated viewpoint. Reset or choose another exposure to return to the camera path. Existing scans can gain confidence and camera data through **Rebuild as copy**.

## Gap filling

Choose a strength before recording, or open **Library → ⓘ → Gap filling → Rebuild as copy** to reprocess a saved photo scan. The original stays in the library.

* **More coverage** is the default. It interpolates larger gaps and estimates plain walls behind foreground objects. A wall may continue behind furniture when multiple cameras see an obstruction, the surrounding wall has a consistent color and no view sees through the proposed surface.
* **Balanced** limits the span of interpolation and skips hidden background layers.
* **Off** keeps the original small-gap cleanup and wall recovery. It skips the additional interpolation.

The scanner interpolates inverse depth between opposing samples in eight directions. It compares those estimates with the other views and closes small cracks in the fused surface. Filled regions are estimates and can bridge real openings. Compare a more conservative rebuild when an opening matters.

## Export

Use **Export** (the download icon beside Library) to save files locally.

* **GLB** embeds a textured mesh in one file. This is the simplest option for a 3D viewer.
* **OBJ** downloads a ZIP. Extract it before opening the model and keep the OBJ, material file and texture together.
* **PLY** contains the colored point cloud in binary little-endian format.
* **Source photos** packages original JPEGs with timestamps in `capture.json` and available motion readings and tracked poses in `motion.jsonl` and `poses.jsonl`. Times are seconds relative to recording start. This option is also available for interrupted photo scans.
* **Video** saves the camera recording separately when the browser recorded one.

Coordinates use meters when scale is available and relative units otherwise. The sample and older models without a texture use vertex colors. Textured models contain a sheet of source views which may show parts of the room outside the visible mesh. Check the contents before sharing. Exports need space on the device. ZIP files must be smaller than 4 GiB with fewer than 65,535 entries.

## Diagnostics

After a scan, tap **Export → Diagnostics · JSON**. Attach `parallax-diagnostics.json` to your message with a short description of what looked wrong, the phone model and roughly when you noticed the problem. For a failed build, open the recording in **Library** and choose **Export recording or diagnostics**. If the camera is unavailable, or after ten seconds with fewer than six accepted photos, the capture screen also offers **Diagnostics**.

The app collects summary statistics locally and never sends a report automatically. The JSON contains the operating system family, browser family and major version, camera settings, relative timing, motion and tracking summaries, photo quality, processing times, matching and depth coverage, and model counts. It excludes scan names, calendar timestamps, device IDs, raw motion vectors, camera paths, images, video and mesh data. The separate source ZIP contains private photos and raw sensor data. A diagnostics report can be shared on its own.

A new scan gives the most detail. Older scans show statistics derived from their saved records. Rebuilding an older scan adds current processing statistics, but missing live capture statistics cannot be recovered. A browser interruption can leave only the last saved checkpoint.

### Reading a report

* `capture.preview` measures the frames the app processed. Compare its `hz` with the camera's reported frame rate. The motion, photo and tracked position streams have separate rates and gap statistics. When a browser delivers multiple motion readings with duplicate timestamps, the tracker uses the sensor interval to estimate their spacing. The original timestamps stay in the recording. The tracking summary counts retimed samples and queued IMU readings. This timing change applies to new recordings. A gap above 100 ms is normal between selected photos.
* `capture.checks` counts preview checks, including why a photo was skipped. `motion.usable` counts events with finite acceleration including gravity and rotation. `poses` describes successful tracking. Motion readings can arrive even if position tracking never starts.
* `build.sections` uses one-based photo numbers. Adjacent sections overlap. Compare attempted pairs, verified pairs and registered photos before looking at depth coverage. The part number identifies each connected model, with part 1 displayed first. The depth counts per photo separate stereo after initial cleanup, wall recovery, additional interpolation, AI fills and remaining missing pixels. Background wall estimates are reported separately.
* `model.beforeComponentFilter`, `model.beforeTexture` and `model.triangles` count triangles before removing disconnected pieces, before applying textures and in the finished model. Scale agreement measures consistency. Physical accuracy requires a separate check.

## How it works

In standard mode the camera stream supplies a series of JPEG photos up to 1,024 pixels on the long edge. Sharpness, visual motion and feature overlap determine when to keep a photo. A separate worker runs visloc-rs on grayscale frames, rotation rates and acceleration including gravity. Camera and motion timestamps share one clock. The tracker uses a phone profile when recognized and generic intrinsics otherwise. Fast turns pause photo selection. The scanner uses the original frame timestamps to match photos with motion tracking and interpolates positions and orientations across short intervals on the same track. Nearby positions and similar viewing directions suggest extra photo matches on a return pass. Those matches must pass visual checks.

During capture, **Motion on** means the browser is delivering acceleration and rotation. **Tracking** means visual and inertial tracking has a recent position. **Camera only** means the app can still use photos but lacks current motion data.

WebSfM detects SIFT features, verifies matches between nearby and returning views, and jointly refines camera positions, scene points and focal length. Up to 14 reference cameras per section run multi-view PatchMatch stereo at up to 384 pixels on the long edge. Each map is checked against other maps. A bounded signed-distance grid merges the results. Surface nets join the cells, small disconnected components are filtered out, and well-supported planes are smoothed. The room pass uses supported horizontal and vertical planes to estimate up and align nearly orthogonal walls and corners. The camera orientation provides a fallback. Texture blending uses a bounded color correction from overlapping projections, baked into the atlas for export. The highlighted photo supplies the main texture. Other views can contribute color corrections.

### Long recordings

Photos, video fragments when available, motion samples and tracked positions are saved in local batches about every four seconds. An interrupted scan can be rebuilt from the last saved batch if it contains at least six photos. Rebuilds and trimmed copies share the original source records until the last copy is deleted. Extensions own independent recordings. Opening a scan loads its model without reading the entire video.

For long recordings the scanner solves sections of up to 34 photos with ten shared views between adjacent sections. The positions and rotations of shared cameras determine how to align each section. When there is a gap, a second photo solve around the break can connect the sections if shared camera positions and orientations agree on both sides. The scanner also compares small appearance signatures from distant parts of the walk. A second solve must verify cross-section feature matches and agree with several poses on each side before a distant join is allowed. Each section is bundle-adjusted locally. A global pose graph aligns the sections, distributes loop closure errors through the connected cameras and averages shared camera poses before fusion. Each connected set of sections contributes depth to its own volume. Intermediate depth maps are stored in the browser during processing and the texture resolution per view decreases as the number of views grows. If sections cannot be connected reliably, the model with the most aligned photos opens first. Use the part selector below the scan name to view separate pieces. Each part has its own scale check. Mesh and point cloud exports use the selected part. For older scans, use **Library → ⓘ → Rebuild as copy** to reprocess the saved photos.

Longer recordings require more storage and processing time. Keep space free for the recording, temporary depth maps, and the finished model. Device memory, browser storage, camera interruptions, tab suspension and screen rotation can still interrupt capture or processing.

### Wall recovery

Before merging depth maps, the scanner identifies large smooth image regions and fits planes across measured 3D samples. It can extend a measured plane across missing paint or infer a perpendicular wall along a straight junction with a measured surface. It tests each estimate against other camera views for consistent color, depth and visibility. It fills gaps only, keeping the original depth samples intact. The mesh and point cloud both use these estimates.

A blank wall viewed in isolation has no reliable position. The scanner needs visible context and overlapping photos from different positions. Unusual wall angles, blank doors, reflective panels or an occluded seam can still cause gaps or incorrect surfaces. Distances across inferred areas are approximate.

The ruler compares distances between multiple camera positions in the visual and visual-inertial reconstructions. It stays unavailable when there are too few tracked positions or the ratios disagree. If the photo solve fails, the app can try the tracked camera poses directly with matched viewing rays. That recovery path has no independent scale check and leaves the ruler disabled.

## Limits

* This captures visible parts of a room. Fully hidden geometry can only be estimated. Blank walls, mirrors, moving objects, fast turns and repeated patterns can cause missing or warped geometry. Only part of a capture may align.
* The scale check detects inconsistent tracking. A consistent camera or sensor bias can still affect the whole model. Verify important dimensions independently.
* Storage is local to the browser and site. The app checkpoints the photos, optional video, poses and motion samples in IndexedDB before reconstruction, then saves the mesh and textures with them. Earlier Parallax scans remain readable. Private browsing, clearing site data, storage pressure, and browser eviction can remove scans.
* Recording needs HTTPS or localhost. The viewer needs WebGL with 32-bit indices. Reconstruction uses module workers, WebAssembly, OffscreenCanvas and IndexedDB. No cloud processing, remote libraries or API keys are required. See [local dependency notes](vendor/README.md).

## Development

Serve the repository root with the following command, then open [Parallax locally](http://127.0.0.1:8341/Parallax/).

```sh
python3 -m http.server 8341 --bind 127.0.0.1
```

Run `node Parallax/tests/reconstruct.mjs` with a current Node.js version. The test renders nine views of a synthetic room, checks camera baselines and three known depth targets, and verifies mesh connectivity indices, texture coordinates and scale rejection. Two additional runs test bare and trimmed walls, including depth accuracy, surface coverage, preservation of observed geometry and rejection of unsupported fills. The test uses ideal position inputs for scale and cannot establish physical phone accuracy.

Run `node Parallax/tests/upgrades.mjs` for loop and fragment checks, plane constraints, AI calibration, quality scoring, color blending, camera views and trimming.

Run `node Parallax/tests/photos.mjs` to check the camera transform, texture assignments, path gaps and older scans.

Run `node Parallax/tests/sections.mjs` to check section coverage, rejection of incorrect joins, similarity transforms, interpolation and photo revisits.

For a browser integration test, open Parallax on localhost and run `await import('./tests/walk.mjs').then(m=>m.walk())` in the console. This builds a 40-photo synthetic room in two sections, checks the merged model and the shared recording used by a copy, and removes its temporary scans.

Run `node Parallax/tests/interpolate.mjs` to check a sloped surface, openings, unobserved regions and small cracks. Run `node Parallax/tests/export.mjs` to check geometry scale, textures, point colors and source records.

Run `node Parallax/tests/diagnostics.mjs` to check report summaries, media exclusion and older scan support.

Run `await import('./tests/walk.mjs').then(m=>m.walk(true))` to simulate an isolated opening fragment followed by three connected sections. This also checks that the separate model can be reopened and removed.
