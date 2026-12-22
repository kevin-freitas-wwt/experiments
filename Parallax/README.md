# Parallax

[Open the scanner](https://kevin-freitas-wwt.github.io/experiments/Parallax/)

Parallax builds a textured 3D surface and color point cloud from overlapping views of a room. The camera, motion processing, photogrammetry, and saved library all run on the device. The initial living room is a synthetic example with known dimensions.

## Capture

1. Find a well-lit corner with still, textured objects at several distances. Keep the same phone orientation and lens throughout the scan. Allow camera and motion access.
2. Tap **Record**, start still, then walk a shallow arc around the scene. Keep the same objects in view. For plain walls, include corners, trim or the line where the floor or ceiling meets the wall in several photos. A pan from a fixed location provides little depth. The mint dots indicate visible detail or live feature tracks. The filmstrip shows the last few accepted views.
3. Return at a different height so the camera sees behind foreground edges. Aim for 20–36 sharp photos over 20–60 seconds. **Build 3D scan** becomes available after six photos. Capture ends automatically at 36 photos or 60 seconds.
4. Keep the tab in the foreground during processing. Larger scans can take several minutes. Tap the close button during processing to stop. If the source was saved, open its Library entry and choose **Rebuild** to run the reconstruction again.
5. Drag to rotate. Pinch to zoom and slide two fingers to pan. A desktop mouse wheel also zooms. Switch between **Surface** and **Points**. With the ruler enabled, tap two surface locations for their estimated straight-line distance.
6. In **Library**, open the information button for the number of aligned photos, depth maps and landmarks, plus a video replay when supported. For an existing multi-photo scan, choose **Rebuild as copy** in its information panel to apply wall recovery and compare the results. The original stays in your library. Delete removes the selected scan.

## How it works

The camera stream supplies a series of JPEG photos up to 1,024 pixels on the long edge. Sharpness, visual motion and feature overlap determine when to keep a photo. A separate worker runs visloc-rs on grayscale frames, rotation rates and acceleration including gravity. Camera and motion timestamps share one clock. The tracker uses a phone profile when recognized and generic intrinsics otherwise.

WebSfM detects SIFT features, verifies matches between nearby and returning views, and jointly refines camera positions, scene points and focal length. Up to 14 reference cameras run multi-view PatchMatch stereo at up to 384 pixels on the long edge. Each map is checked against other maps. A bounded signed-distance grid merges the results. Surface nets join the cells, small disconnected components are filtered out, and well-supported planes are smoothed. Triangles sample a texture atlas made from the source photos.

### Wall recovery

Before merging depth maps, the scanner identifies large smooth image regions and fits planes across measured 3D samples. It can extend a measured plane across missing paint or infer a perpendicular wall along a straight junction with a measured surface. It tests each estimate against other camera views for consistent color, depth and visibility. It fills gaps only, keeping the original depth samples intact. The mesh and point cloud both use these estimates.

A blank wall viewed in isolation has no reliable position. The scanner needs visible context and overlapping photos from different positions. Unusual wall angles, blank doors, reflective panels or an occluded seam can still cause gaps or incorrect surfaces. Distances across inferred areas are approximate.

The ruler compares distances between multiple camera positions in the visual and visual-inertial reconstructions. It stays unavailable when there are too few tracked positions or the ratios disagree. If the photo solve fails, the app can try the tracked camera poses directly with matched viewing rays. That recovery path has no independent scale check and leaves the ruler disabled.

## Limits

* This captures visible parts of a room. It cannot recover fully hidden surfaces. Blank walls, mirrors, moving objects, fast turns and repeated patterns can cause missing or warped geometry. Only part of a capture may align.
* The scale check detects inconsistent tracking. A consistent camera or sensor bias can still affect the whole model. Verify important dimensions independently.
* Storage is local to the browser and site. The app checkpoints the photos, optional video, poses and motion samples in IndexedDB before reconstruction, then saves the mesh and textures with them. Earlier Parallax scans remain readable. Private browsing, clearing site data, storage pressure, and browser eviction can remove scans.
* Recording needs HTTPS or localhost. The viewer needs WebGL with 32-bit indices. Reconstruction uses module workers, WebAssembly, OffscreenCanvas and IndexedDB. No cloud processing, remote libraries or API keys are required. See [local dependency notes](vendor/README.md).

## Development

Serve the repository root with the following command, then open [Parallax locally](http://127.0.0.1:8341/Parallax/).

```sh
python3 -m http.server 8341 --bind 127.0.0.1
```

Run `node Parallax/tests/reconstruct.mjs` with a current Node.js version. The test renders nine views of a synthetic room, checks camera baselines and three known depth targets, and verifies mesh connectivity indices, texture coordinates and scale rejection. Two additional runs test bare and trimmed walls, including depth accuracy, surface coverage, preservation of observed geometry and rejection of unsupported fills. The test uses ideal position inputs for scale and cannot establish physical phone accuracy.
