# Parallax

Parallax is a static, browser-only scanner for one view of a room. It has no build step, backend, analytics, or third-party requests. It starts with a synthetic living room so the viewer and ruler work before camera access.

## Run

Serve this folder on a trusted HTTPS site for recording in iPhone Safari or Android Chrome. A local desktop preview also works at [the local preview](http://127.0.0.1:8341/Parallax/) when running the following command from the experiments repository root.

```sh
python3 -m http.server 8341 --bind 127.0.0.1
```

The localhost address is specific to the device running the server. A plain HTTP link to a laptop's LAN address is unsuitable for phone capture. The app uses ES modules, a module worker, IndexedDB and WebGL.

## Capture a room corner

1. Choose a well-lit area with still, textured objects. Avoid mirrors, blank walls and repeating patterns.
2. Tap **Record scan**. Allow camera and motion access. Check for **Motion on** before recording if you want a scale estimate.
3. Tap **Record** and hold still. Slide smoothly 30–50 cm to the right during the arrow cue. Keep the same orientation, with the lens pointing straight ahead. Hold still again until recording ends. The entire sequence takes 4.8 seconds.
4. Drag to rotate. Pinch to zoom and slide with two fingers to pan. On a desktop, use the wheel or the zoom buttons. The framing button resets the view.
5. Switch between **Surface** and **Points**. Tap the ruler and select two visible locations for the straight-line distance. A third tap starts a new measurement. The sample uses its known dimensions. Recorded distances are rough estimates.
6. Open **Library** to revisit a scan, see its recording details, replay the clip if available, or delete it.

## How to interpret scans

The worker chooses two sharp, steady frames from the stationary parts of the clip. It estimates vertical alignment from patch matches, then uses census descriptors, windowed stereo costs and a reverse match check to estimate disparity. It interpolates uncertain areas, unprojects the color samples into 3D and joins neighboring samples except across large depth changes. A single scan represents visible surfaces from one perspective. It cannot reconstruct hidden sides or a full walk-around room.

The app integrates horizontal linear acceleration with bias and end-velocity correction to estimate the distance between the two camera positions. It checks motion consistency, turning and stereo coverage before enabling the ruler. It assumes an approximately 67° field of view along the long image edge. Motion drift, camera stabilization, lens differences, rotations and inferred depths can cause large errors even when the checks pass. Verify important measurements with a physical tool. When scale is unavailable, the model remains viewable in relative units.

## Data and testing

IndexedDB stores the local recording when MediaRecorder is available, sampled frames, motion readings, thumbnail and reconstructed geometry. Recordings with unsuccessful reconstructions remain in Library. Canceling an in-progress recording discards it. Changing browser, device, port or site changes the storage origin. Browser eviction, private sessions and clearing site data can remove scans.

Run `node tests/reconstruct.mjs` with a recent Node.js version for synthetic two-depth, motion, no-motion and no-parallax checks. Synthetic tests check the calculation under controlled conditions. Physical accuracy on mobile hardware remains unverified.
