import * as T from "./vendor.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { OBJExporter } from "three/addons/exporters/OBJExporter.js";
import { zipSync, strToU8 } from "fflate";
import { pigment } from "./surface.js";

const vertexShader = `
varying vec3 earth;
varying vec3 tint;
varying vec3 up;
void main(){
  tint=color; earth=position; up=normal;
  gl_Position=vec4(uv*2.-1.,0.,1.);
}`;
const fragmentShader =
  pigment +
  `
varying vec3 tint;
varying vec3 up;
uniform int pass;
void main(){
  vec2 p=earth.xz;
  if (pass==0){
    gl_FragColor=sRGBTransferOETF(vec4(surfaceColor(tint),1.));
  }else if(pass==1){
    vec2 e=vec2(.1,0.);
    vec2 grad=vec2(relief(p-e)-relief(p+e),relief(p+e.yx)-relief(p-e.yx));
    gl_FragColor=vec4(.5+.5*normalize(vec3(grad*.56,1.)),1.);
  }else{
    float cavity=clamp(.67+.22*up.y+.16*relief(p),0.,1.);
    gl_FragColor=vec4(cavity,grit(),0.,1.);
  }
}`;

// Height fields already have a single non-overlapping UV chart. Evaluate the
// material directly on that chart; no voxel conversion or camera lighting.
function atlas({ renderer, land }, size) {
  const target = new T.WebGLRenderTarget(size, size, { depthBuffer: false });
  const prev = renderer.getRenderTarget();
  const material = new T.ShaderMaterial({
    vertexShader,
    fragmentShader,
    vertexColors: true,
    uniforms: { pass: { value: 0 } },
  });
  const plane = new T.Mesh(land.geometry, material);
  plane.frustumCulled = false;
  const camera = new T.Camera(),
    pixels = new Uint8Array(size * size * 4);
  try {
    return [0, 1, 2].map((pass) => {
      material.uniforms.pass.value = pass;
      renderer.setRenderTarget(target);
      renderer.render(plane, camera);
      renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const context = canvas.getContext("2d");
      const image = context.createImageData(size, size);
      for (let y = 0; y < size; y++)
        image.data.set(
          pixels.subarray(y * size * 4, (y + 1) * size * 4),
          (size - y - 1) * size * 4,
        );
      context.putImageData(image, 0, 0);
      const map = new T.CanvasTexture(canvas);
      if (pass === 0) map.colorSpace = T.SRGBColorSpace;
      return map;
    });
  } finally {
    renderer.setRenderTarget(prev);
    target.dispose();
    material.dispose();
  }
}

async function png(canvas) {
  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) throw Error("PNG encoding failed");
  return new Uint8Array(await blob.arrayBuffer());
}

function staticWorld(view, terrain) {
  const root = new T.Group();
  root.name = "World";
  root.add(terrain.clone());
  // Use ordinary nodes referencing shared meshes, not a GPU instancing
  // extension. Importers may not support EXT_mesh_gpu_instancing.
  const transform = new T.Matrix4();
  for (const batch of view.instances) {
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, transform);
      const part = new T.Mesh(batch.geometry, batch.material);
      part.name = batch.name;
      part.applyMatrix4(transform);
      root.add(part);
    }
  }
  const water = new T.MeshStandardMaterial({
    color: 0x39bfb9,
    roughness: 0.23,
    side: T.DoubleSide,
  });
  const sea = new T.Mesh(view.ocean.geometry, water);
  sea.name = "Sea";
  sea.scale.set(0.2, 1, 0.2);
  root.add(sea);
  const sheets = [];
  for (const mesh of view.streams.values()) {
    const { index, attributes } = mesh.geometry,
      pos = [];
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      if (attributes.mark.getW(a) !== 0) continue;
      for (let j = 0; j < 3; j++) {
        const n = index.getX(i + j),
          v = attributes.position;
        pos.push(v.getX(n), v.getY(n), v.getZ(n));
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    sheets.push(g);
    const ribbon = new T.Mesh(g, water);
    ribbon.name = "Stream";
    root.add(ribbon);
  }
  root.updateMatrixWorld(true);
  return {
    root,
    dispose() {
      water.dispose();
      sheets.forEach((g) => g.dispose());
    },
  };
}

export async function bake(view, pack = false, size = 1024) {
  const [map, normalMap, orm] = atlas(view, size);
  const g = view.land.geometry.clone();
  g.deleteAttribute("color");
  const mat = new T.MeshStandardMaterial({
    map,
    normalMap,
    metalness: 1,
    roughness: 1,
    metalnessMap: orm,
    roughnessMap: orm,
    aoMap: orm,
  });
  mat.name = "Ground";
  const terrain = new T.Mesh(g, mat);
  terrain.name = "Terrain";
  let world;
  const glb = async (root) =>
    new Uint8Array(await new GLTFExporter().parseAsync(root, { binary: true }));
  try {
    const land = await glb(terrain);
    if (!pack) return land;
    world = staticWorld(view, terrain);
    const obj = new OBJExporter().parse(terrain);
    const width = g.parameters.widthSegments + 1;
    const samples = new Uint8Array(width * width * 2);
    const dv = new DataView(samples.buffer);
    for (let i = 0; i < width * width; i++)
      dv.setUint16(
        i * 2,
        Math.round(((g.attributes.position.getY(i) + 15) * 65535) / 55),
        true,
      );
    const files = {
      "terrain.glb": land,
      "world.glb": await glb(world.root),
      "terrain.obj": strToU8("mtllib terrain.mtl\n" + obj),
      "terrain.mtl": strToU8(
        "newmtl Ground\nKd 1 1 1\nmap_Kd basecolor.png\nnorm normal.png\nPm 0\nPr 0.84\n",
      ),
      "basecolor.png": await png(map.image),
      "normal.png": await png(normalMap.image),
      "orm.png": await png(orm.image),
      "height.r16": samples,
      "README.txt": strToU8(`World Editor | static game assets
Metres, Y up. terrain.glb is the ground; world.glb adds placed models and static water approximations. Animated currents, spray, lights and sky require the separate Three.js shader project.
Use a glTF 2.0 importer (e.g. glTFast in Unity, Interchange in Unreal), or import terrain.obj and assign maps manually. No vertex colour multiplication.
basecolor.png: sRGB, unlit. normal.png: tangent space +Y, linear, import as Normal Map. Flip green in Unreal for DirectX.
orm.png: linear packed occlusion R (approximate cavity), roughness G, metallic B. Unreal: disable sRGB, use Masks and connect RGB. Unity Standard: metallic B to metallic R, 1-G to smoothness alpha, occlusion R to occlusion G.
height.r16: ${width} x ${width} unsigned little-endian samples, row zero at -Z, 1 metre spacing. Height = -15 + value * 55 / 65535 metres. Resample to your engine's supported landscape resolution if needed.`),
    };
    return zipSync(files, { level: 3 });
  } finally {
    world?.dispose();
    g.dispose();
    mat.dispose();
    for (const t of [map, normalMap, orm]) t.dispose();
  }
}
