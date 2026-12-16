# R1S Explorer

Open **index.html** directly in a browser with WebGL 2 enabled. Keep the CSS and JS files beside it. No installation, web server, external assets, network connection, or build step is required.

## Exploring the model

- Drag to orbit. Scroll, pinch, or use + and − to zoom. Shift-drag, right-drag, or use two fingers to pan.
- Use the camera menu for a fixed angle, the underside, or the driver’s seat. Home restores the default angle and zoom. The arrow keys rotate the view.
- Choose Exterior, Interior, Chassis, or Powertrain to see a section separately. Overview restores the complete model.
- Drag **Exploded view** to change the separation. Click the stacked layers next to the slider for full separation or reassembly.
- Click a visible surface or a white marker for part information. Choose **Isolate part** to view that assembly alone. Escape steps back.
- **Parts index** includes hidden components. For example, searching for “motor” finds four individual units.
- The marker button toggles the white markers. The color menu changes the exterior finish.

## Explore

Choose **Explore** at the top right. Each tab also offers the white showroom, New York studio and outdoor environment. The scene changes both the background and the light reflected by vehicle surfaces.

- **Inspect** makes the body translucent with an adjustable X-ray slider. Click through the shell to select the interior or mechanical assemblies. Choose a horizontal, crosswise or lengthwise cut, drag the cutaway slider and use Reverse cut to view the other half. Choose Off to restore both sides. Gold edges mark the section plane. X-ray works in Overview. Cutaways also work in individual sections.
- **Open** controls four doors, hood, upper liftgate, lower tailgate, charge door and folding seat rows. Opening the lower gate also raises the upper gate. Try Open all, then orbit above the roof. Close all also returns the seats upright.
- **Lights** toggles headlights, independent turn signals, hazards, brakes and a simulated charging cycle. Try Studio and switch between Front and Rear. The animated signals and charging segments repeat until switched off.
- **Cabin** has five positions from the front seats through the cargo area. Drag to look around and use the bottom arrows to change positions. Entering a folded row raises it. From the cargo area, open Explore again to fold both rear rows.
- **Reset vehicle** clears the inspection settings, lights, moving parts and explosion and returns to the showroom. It keeps your paint choice.

For a nested exploded view, use a shortcut in Inspect or choose a wheel, motor, dashboard, steering wheel or seat assembly. Select **Explode part**, then drag the separate assembly slider. Click a piece or its name for more information. Leaving the isolated assembly restores the main slider.

## Photo mode

Choose **Photo** in the header. On narrow screens look for the camera icon. The first shot uses the current inspection, including a cutaway, explosion or isolated part. Choose a thumbnail for an assembled vehicle shot. Exit returns to the previous inspection and paint. Photo mode freezes moving panels and animated lighting while you compose.

| Suggested shot | Lens | Aperture | Starting composition |
| --- | ---: | ---: | --- |
| Studio cover | 49 mm | ƒ/4 | Front three-quarter with window reflections |
| Alpine road | 42 mm | ƒ/5.6 | Front three-quarter with space for the landscape |
| Profile | 42 mm | ƒ/8 | Side elevation against the gallery wall |
| Rear angle | 54 mm | ƒ/4 | Outdoor view with the rear light bar in frame |
| Wheel detail | 62 mm | ƒ/2.8 | Low view of the left front wheel |
| Driver’s seat | 21 mm | ƒ/4 | Steering wheel and displays |

- Drag to orbit, Shift-drag or right-drag to pan, and scroll or pinch to move. In a cabin shot, drag to look around and scroll to change focal length. Click a part to focus at its center. **Camera** also provides manual focus, aperture and exposure.
- **Light** controls warmth and contrast. Outdoor adds a sun azimuth control that rotates the panorama, environment lighting and vehicle shadow together. Local textures retain baked shading. Depth of field uses the visible surface depth and estimated background distance.
- **Finish** controls the metallic flakes, clearcoat gloss and orange peel. Each paint starts with its own illustrative values. Zoom in to see the fine surface texture.
- **Save** stores camera settings, framing, scene and paint in browser storage when available. It does not store an exploded assembly or hinge pose. Saved shots based on Current view use the inspection active when you enter Photo mode.
- **Grid** adds a composition guide. **Preview** hides the controls. Tap the image or press Escape to return.
- Choose the aspect ratio and resolution, then **Export PNG**. The long edge is 1,920, 3,840 or 7,680 pixels. Large images are rendered in overlapping tiles. The browser must have enough memory for the final image. The grid and controls are always excluded.
- **Record turntable** captures up to one 14-second orbit at 1,280 pixels on the long edge. Stop early with the same button. Video format and frame rate depend on browser support and GPU speed. Recording is available for exterior cameras in browsers with compatible canvas recording support.

## Rendering optimizations

Repeated tread, spoke, fastener, winding and battery geometry is instanced in the vehicle, depth and Studio mirror passes. This model stores 611,892 vehicle vertices, down from 772,108 before instancing. Each instance retains its assembly's selection ID.

The renderer rejects bounds outside the camera or cut plane and skips enclosed battery cells and motor windings in the assembled overview. Depth queries allow it to skip fully occluded mechanical nodes on repeat views. Camera and pose changes invalidate those results. Shadow casters remain independent of the camera frustum.

A ground-facing depth map measures clearance for contact shadows. The last directional shadow map is retained per environment, with a shared contact map for the current pose. Studio reuses the floor reflection when camera, pose, scene textures and paint match.

## Lighting and edge smoothing

Studio and Outdoor each capture the surrounding scene at the vehicle’s center, 1.1 m above ground. The renderer looks in six directions from this point, much like sampling a mirrored ball. It caches a 512 × 512 image of each direction. Clearcoat and glass use detailed reflections. Brushed metal and trim use progressively softer reflections. A cosine-weighted average of incoming light gives diffuse surfaces the color of their surroundings. The renderer corrects reflection directions for the nearby studio walls, ceiling and floor and the outdoor ground.

Studio uses simulated relative brightness for the daylight, track lights and hanging ring. Outdoor uses a logarithmically encoded copy of the original [Alps Field HDR panorama](https://polyhaven.com/a/alps_field) alongside the actual terrain. A separate direct light follows the sun in that panorama and casts the vehicle shadow. Exposure and finish response are tuned for viewing. These fixed light probes exclude the vehicle, so they do not reproduce reflections of moving parts in one another.

The viewer renders extra samples and combines them with a directional edge filter before displaying the image. The internal resolution adapts to screen size and movement, with a 6.3 megapixel limit when stationary and 2.1 megapixels during interaction. Component selection uses the original unfiltered IDs.

## Scope and sources

This illustration represents the Gen 2 R1S Quad-Motor AWD with seven seats and 22-inch Super Sport wheels. The index contains 89 selectable assemblies, including repeated left and right components. Fourteen of them have a further level of detail. The vehicle geometry, materials and display graphics are generated locally.

| Measurement | Assembled model | Reference |
| --- | ---: | --- |
| Overall length | 200.8 in | [Rivian Quad specifications](https://rivian.com/r1s/quad) |
| Wheelbase | 121.1 in | [Rivian Quad specifications](https://rivian.com/r1s/quad) |
| Width with mirrors extended | 88.4 in | [Rivian Quad specifications](https://rivian.com/r1s/quad) |
| Front and rear tire sizes | 275/50R22 and 305/45R22 | [Tire Rack fitment by generation](https://www.tirerack.com/tires/rivian/r1s) and [Rivian’s 2025–26 guide, p. 98](https://assets.ctfassets.net/2md5qhoeajym/3xiG98SxhRuMWDKZe9dJCj/dbf5c01997a6926050ee916a84073776/r1s-my25-26-og-en-us-20250722.pdf#page=98) |
| Driver and center screen diagonals | 12.3 and 15.6 in | [Rivian model comparison](https://rivian.com/compare?a=r1s-quad&b=r1s-tri&c=r1t-dual) |
| First to second row offset | 34.6 in | [Rivian Quad specifications](https://rivian.com/r1s/quad) |

The vehicle is shown at one illustrative ride height of about 74.3 inches overall. The air suspension changes vehicle height in use. The front and rear overhang split follows [WheelFacts estimates](https://wheelfacts.com/cars/rivian-r1s/). The [Gen 2 Quad introduction](https://rivian.com/stories/r1-gen2-quad-motor) describes the paired drive units, blue accents and quilted cabin finishes.

The original meshes were shaped by comparing front, rear and side renders with the Forest Green Super Sport configuration on [Rivian’s R1S Quad page](https://rivian.com/r1s/quad). The proportions of the glazing, rear pillar, lamp surrounds, lower guard, arch curves and wheel faces were adjusted in those views. The steering wheel, walnut dashboard, screens, center console and two-tone seats were modeled with reference to [Rivian’s 2026 Quad photos published by Car and Driver](https://www.caranddriver.com/photos/g65252742/2026-rivian-r1s-quad-motor-drive-gallery/). No reference photographs or third-party meshes are distributed in the viewer.

The lamp colors and charging pattern follow the [R1S Owner’s Guide, p. 19](https://assets.rivian.com/2md5qhoeajym/7aH3Lwf2vJJvjhklXorrga/e52c521f954216eb3358824f5e6b12d7/r1s-og-my25-en-us-20240722.pdf#page=19). The [Quad launch announcement](https://rivian.com/stories/meet-the-new-quad) describes the model year 2026 NACS inlet. 

In **Studio**, the architectural references are [Rivian’s 2025 New York concept space](https://rivian.com/stories/nyc-concept-space-2025) and [Wallpaper*’s coverage of the Meatpacking District location](https://www.wallpaper.com/transportation/ev-maker-rivian-creates-its-first-concept-experience-in-new-yorks-meatpacking-district). The curved listening wall, overhead light ring, track lighting, exposed ducts, window bays and consultation area are built from geometry. Room dimensions and furniture placement are estimated and adapted for the orbit camera and exploded views. Nearby walls and the ceiling are cut away automatically during inspection. The room is reflected in the bodywork via a six-sided image captured in the model. The polished floor uses a mirrored view of the architecture and an abbreviated material pass for the assembled vehicle.

Studio textures use [Wood Table 001](https://polyhaven.com/a/wood_table_001) and [Concrete Floor Worn 001](https://polyhaven.com/a/concrete_floor_worn_001). The exterior is a representative city intersection. The two street fronts share the studio’s coordinates and floor elevation. Each has a 3.5 m near sidewalk, a 15 cm curb drop, a 10.25 m road and a 3.25 m far sidewalk. Those distances are design estimates. Two sections of [Urban Street 01](https://polyhaven.com/a/urban_street_01) were rectified onto vertical planes for the building façades and park fence at the far side. Their scale is based on an estimated 1.45 m camera height. The sidewalk, bollards, lamp posts, curbs and street use separate geometry for parallax. The street layout and buildings are illustrative and do not reproduce the actual New York block. Display images use crops of [Alps Field](https://polyhaven.com/a/alps_field) and [Kloppenheim 06](https://polyhaven.com/a/kloppenheim_06). All five sources are [CC0](https://polyhaven.com/license). The architectural reference photos are excluded from the project.

In **Outdoor**, the vehicle sits on a modeled gravel turnout with grass, rocks and rolling terrain. The foreground uses world-scale textures and the vehicle casts a shadow onto the mesh. The mountains and sky are a distant photographic backdrop. The ground fades out below the car to allow inspection of the underside.

The project embeds processed [CC0 assets from Poly Haven](https://polyhaven.com/license). [Alps Field](https://polyhaven.com/a/alps_field) provides the sky, distant valley and detail for the grass. [Gravel Ground 01](https://polyhaven.com/a/gravel_ground_01) provides the roadway color and surface relief. [Rocky Terrain 02](https://polyhaven.com/a/rocky_terrain_02) supplies the meadow texture.

Hinge paths, seat folding, lamp timing and charge level are illustrative. Articulated panels may intersect at some settings. Cuts reveal the existing mesh surfaces and do not calculate solid volumes. Motor internals are schematic.

The model approximates the panel contours, wheel design, materials, lighting, upholstery, displays, and internal layouts. The battery banks and high-voltage connections are schematic. The map, instrument readings and climate controls are illustrative. Separation directions are for viewing only. Use manufacturer documentation for parts identification and service.

## Editing

The project uses ordinary browser scripts in the order declared in index.html. Geometry is in metres with +X rearward, +Y upward, and +Z toward the driver's side. Each part() declaration sets a display name, section number, description, displacement at 100% expansion, and optional marker position. Mesh calls after that declaration belong to that part.

- geometry.js contains mesh builders and materials.
- body.js, platform.js and cabin.js contain bodywork, chassis and drivetrain, and interior geometry respectively.
- motion.js defines joints, assembly transforms and cabin viewpoints.
- environment.js contains the embedded photographs and textures.
- lighting.js captures and filters each scene for reflections and diffuse light. alpine-light.js contains the embedded outdoor HDR lighting data.
- studio.js builds and lights the room. studio-maps.js holds the local material images, prints and street backdrop.
- outdoor.js builds the terrain and draws the outdoor environment.
- render.js implements WebGL 2 material shading, ambient occlusion, shadows, selection outlines, edge smoothing, and picking.
- photo.js contains Photo mode, camera presets and the PNG and video exporters. shots.js holds the preset thumbnails.
- app.js controls the camera, part search, section visibility, input and animation.
- index.html and style.css define the interface.
