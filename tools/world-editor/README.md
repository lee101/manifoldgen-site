# World Editor

Shared WebGL2 custom element for ManifoldGen and Netwrck at `/tools/world-editor`.
Original Three.js implementation. [Shadeland](https://github.com/xikhar/shadeland)
(45ccfc1) was a feature reference for the island, seed, history and brush workflow;
no shaders, code or assets were vendored from it.

## Editing

- New offers seeded Crown City, Glacier valley, Sunken caldera, Amber dunes, island or
  flat terrain. Erode slopes moves debris to lower neighbours in a single
  thermal pass. Snow line adjusts natural snow. Drag to edit. Level takes its height
  from the first click. The surface palette overrides automatic beaches, cliffs
  and snow; Natural restores them.
- Build > City creates a walled settlement with a keep, fountain, cross streets,
  lanterns, houses, market lots and trees. Blocks sets the half-width in
  6 m modules (3–5). Castle places a compact compound instead. The notched
  edge is the front; rotation steps by 15 degrees. Red means out of bounds.
  Snap aligns centers on a 3 m world grid; for joined walls use 6 m spacing.
  Click once per stamp. The pad levels ground, blends the edges, and replaces
  objects whose centers lie inside. Existing water paths are not removed.
  Undo restores both terrain and objects. Build > Erase removes individual
  objects by center, not the terrain. Use a small radius near adjacent parts.
  These are scenery meshes, without interiors or navigation data.
- Build or Prefabs > Town style changes all built-in architecture together.
  Cozy sunset is on by default for new Crown City maps. The switch changes
  the sky, haze, water horizon and lighting as well as the built-in town
  materials, window panes and planters. Undo and saved JSON retain the
  setting. Older worlds with no cozy field keep their original daylight.
  Imported models keep their own materials. The real-time look is procedural;
  reference pictures and inference services are not used by the renderer.
  Crown, Sun coast, Jade roofs and Alpine timber have separate geometry.
  To mix styles use Browse prefab library: the CDN index and small WebPs
  are loaded first, then only the selected GLB. The v1 collection is
  original procedural geometry, not image-to-3D results. The 36 named
  kit IDs preserve their authored metre scale and pivot. Other imports
  use the 5 m normalization. Models are checked against the index SHA-256,
  embedded in saves and never hot-linked in exported Three.js projects.
- Auto-place on land tests up to 540 sites and places up to six copies in
  one undo step. It approximates clearance with circles, checks sampled
  slopes, water paths, elevation and paving. It is not collision detection.
  Level pad levels inside the rotated bounds, blends outward over 2 m and
  removes object centers in the pad. Disable it to keep terrain untouched.
  Grass along foundations adds up to 1,800 deterministic clumps on suitable
  ground. Grass is derived from placements, not editable individual props.
- Use right drag to orbit, Shift + right drag to pan, scroll to zoom, or toggle
  orbit mode for touch. Reset camera recentres the island.
- The speedometer on the right toggles Fast Preview. This caps the preview
  at 0.85 pixels per CSS pixel and skips sun shadows. Toggle it off for
  full-resolution screenshots. Saves, shader projects, GLBs and PBR
  textures do not inherit this preference. Rendering pauses offscreen.
- Draw water from high to low. The ribbon arcs over ledges, accelerates on
  steep slopes and throws spray on landing. Animated paths follow the stroke
  order, not a fluid simulation. Touch a path with Remove to delete it.
  The new cascade.js geometry and GLSL are shared with the Shadeland
  waterfall contribution; keep this file in exported projects.
- Click to stamp, drag to scatter, Erase to clear. Static self-contained GLBs
  are normalized to five metres on the longest axis. Use uncompressed meshes;
  no external resources, rig playback or decoder downloads. Limits: 12 imports
  (32 MB combined), 2,000 placements and 64 water paths of up to 512 points.
  Large triangle counts and texture sizes can still exhaust device resources.
- Under Prefabs > AI prefabs, generate an isolated object, then provide the
  resulting image to Image to 3D. Review costs in the existing tools and submit
  each job there. Keep the editor open on the same origin and choose Send to
  World Editor on the GLB result. Confirm the broadcast in the destination
  tab. If CORS or browser partitioning blocks transfer, download and Import GLB.
  No credentials, job requests or payments are handled by the editor.
  Design on SimplexGen opens a new tab with the requested subject and a
  white-background prompt. Generate and convert manually, then download
  and import the GLB. Cross-origin tab messaging is not used for SimplexGen.
- Save downloads editable JSON including the camera, terrain, placement data
  and embedded GLBs. Save before leaving; undo history is session-only.

## Export

The editor and exported runtime cache static sun shadows. Terrain and
placement edits through view.update invalidate them automatically. When
adding or moving your own shadow casters, call view.invalidateShadows()
before the next render. Animation of water and spray does not cast shadows.

- Shaders downloads the editable animated scene, JSON, JS and GLSL sources,
  bundled Three.js and loopback serving instructions. No network dependency.
- GLB downloads just the textured terrain. PBR mesh bakes the same surface
  functions in UV space at 512, 1024 or 2048 pixels. The ZIP includes terrain
  and full-world GLBs, terrain OBJ/MTL, 16-bit height samples, sRGB base
  color, tangent-space normal (+Y) and linear ORM maps (occlusion, roughness,
  metallic). See README.txt inside for Unity and Unreal channel conventions.
  Water and prefab placements in world.glb are static; use Shaders for
  currents, foam, spray, sky, glowing windows, shingle detail and lighting.
  The static GLB retains vertex colors and window-box geometry, not the
  procedural lighting or building shaders. Terrain normals include procedural
  grain; occlusion is approximate, not ray traced.

## Build and check

Run in this directory with Node 22.15+ and both repositories checked out side by side:

```
npm ci
npm run build
npm test
python ../../../monitoring/run_agent.py timeout 590 npm run coverage -- /tmp/world-coverage.json
python ../../../monitoring/run_agent.py timeout 290 python perf.py /tmp/world-perf
python ../../../monitoring/run_agent.py timeout 200 python smoke.py
python ../../../monitoring/run_agent.py timeout 530 python pbr_smoke.py /tmp/world-roundtrip
python -m unittest discover -s curation
python ../../../monitoring/run_agent.py timeout 480 python atlas_smoke.py /tmp/atlas-smoke
```

Coverage combines Istanbul counters from Node and an instrumented Chromium
WebGL smoke on intercepted routes, including a fixture library, editing,
JSON round trips and PBR export. The instrumented bundle lives only in a
temporary directory. The gate covers all editor runtime JS modules except
vendor.js (90% lines, 75% branches, 85% functions). It does not measure
shader instructions, external services, Python or visual quality. The
separate citadel PBR smoke renders the same pose at noon and sunset, checks
for console and GL errors and compares the reimported terrain.

perf.py exercises both seed 417 maps on local Chromium SwiftShader (640x400).
It reports medians in milliseconds: seven orbit frames including a blocking
pixel readback, seven batches of 40 pointer rays and 25 CPU-only updates
per brush. The Alpine stroke crosses the river and includes water geometry
rebuilds. Compare like-for-like on an idle host; do not extrapolate to
device FPS. Captures return to the original terrain and full preview with
animation time frozen. Check the PNGs as well as the timings.

The build writes standalone bundles in `frontend/public/world-editor` and
`../../../netwrck/static/world-editor`. Check in both; version the script URLs
on updates. No server build step or CDN import is needed by the bundle.
The smoke uses installed Playwright and intercepted routes only, including a
local terrain GLB as the simulated generation result. It does not verify paid
generation or live deployments. The card preview is its /tmp/world-preview.jpg
capture. Copy that into both bundle directories as preview.jpg when refreshing.
The PBR smoke downloads all four generated regions, reopens the shader
projects, compares terrain renders and saves full-scene GLB comparisons.
Pass a region key such as citadel after the output directory to test one.
Buildings use vertex colors on named meshes in world.glb, not terrain.glb.
Enable vertex colors in the target material if the importer ignores them.

The Atlas smoke uses the live public R2 library (no generation calls),
then checks offline scene rendering, all four styles and GLB node names.
Run render_kit.py with an output directory through monitoring to render
candidates, not publish them. See curation/README.md for the review gates.
The public prefix is static/world-editor/atlas-v1 on netwrckstatic. Publish
future releases under fresh versioned prefixes; update library.js only
after checking every hash and CORS through the CDN.

Netwrck currently rewrites GET/HEAD /tools/world-editor (with or without
trailing slash) at Cloudflare to /static/world-editor/index.html. Update
its script version alongside the template. Remove that exact rewrite once
the Go tool route has shipped and the origin serves the editor successfully.
