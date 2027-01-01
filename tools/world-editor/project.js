import { zipSync, strToU8 } from "fflate";
import source from "./world.js?source";
import grid from "./grid.js?source";
import buildings from "./buildings.js?source";
import evening from "./evening.js?source";
import habitat from "./habitat.js?source";
import settlement from "./settlement.js?source";
import landscapeSource from "./landscape.js?source";
import surfaceSource from "./surface.js?source";
import { pigment } from "./surface.js";
import cascadeSource from "./cascade.js?source";
import vendorSource from "./vendor.js?source";
import license from "./node_modules/three/LICENSE";

export function save(data, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function project(json, view) {
  const files = {
    "world.json": json,
    "world.js": source,
    "grid.js": grid,
    "buildings.js": buildings,
    "evening.js": evening,
    "habitat.js": habitat,
    "settlement.js": settlement,
    "landscape.js": landscapeSource,
    "surface.js": surfaceSource,
    "shaders/terrain.glsl": pigment,
    "shaders/water.vert": view.ocean.material.vertexShader,
    "shaders/water.frag": view.ocean.material.fragmentShader,
    "shaders/cascade.vert": view.flow.vertexShader,
    "shaders/cascade.frag": view.flow.fragmentShader,
    "shaders/README.txt":
      "Three.js shader sources. Terrain hooks are in surface.js. See world.js for the time and depthMap uniforms, Three.js chunks, and geometry attributes. These are not Unity or Unreal shader graphs.",
    "cascade.js": cascadeSource,
    "vendor.js": vendorSource,
    "THREE-LICENSE.txt": license,
    "index.html":
      '<!doctype html><meta charset="utf-8"><title>Island world</title><style>body{margin:0}canvas{width:100vw;height:100dvh;display:block}</style><canvas></canvas><script type="module" src="./main.js"></script>',
    "main.js": `import { create, models } from './world.js'
const world = await (await fetch('./world.json')).json()
const view = create(document.querySelector('canvas'))
view.home(world.camera)
const prefabs = await models(world.assets,world.assetIds)
view.update(world, prefabs)
const {scene, camera, controls, land} = view
// Add Three.js objects to scene or mutate world and call view.update again.
`,
    "README.txt":
      "Run python3 -m http.server 8080 --bind 127.0.0.1 here. Open http://127.0.0.1:8080/. No install or internet required with Python 3. Edit main.js and world.js; vendor.js bundles Three.js r179 with OrbitControls and GLTFLoader. Reopen world.json in World Editor to keep painting. Units: 1 metre per grid interval, Y up, sea level 0. Assets are embedded static GLBs.",
  };
  return zipSync(
    Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])),
    { level: 3 },
  );
}
