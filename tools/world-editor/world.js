import { cascade, spray, wash } from "./cascade.js";
import * as T from "./vendor.js";
import { generate, regions } from "./landscape.js";
import { finishTerrain } from "./surface.js";
import { architecture, buildings } from "./buildings.js";
import { settle } from "./settlement.js";
import { tuft, fringe } from "./habitat.js";
import { sunset } from "./evening.js";
import { gridPicker, terrainCache } from "./grid.js";
export const N = 160,
  half = N / 2,
  palette = {
    Grass: "#93c65c",
    Pine: "#3a9362",
    Sand: "#ffda91",
    Stone: "#837f89",
    Clay: "#cd7550",
    Snow: "#f3fbff",
    Heather: "#bb81ac",
    Paving: "#c5b499",
  };
export const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
export function random(seed) {
  return () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}
export function sample(w, x, z, cells) {
  const a = clamp(x + half, 0, N - 0.00001),
    b = clamp(z + half, 0, N - 0.00001),
    i = Math.floor(a) + (N + 1) * Math.floor(b),
    u = a % 1,
    v = b % 1,
    h = w.h;
  if (cells) cells.add(i);
  return u + v <= 1
    ? h[i] * (1 - u - v) + h[i + 1] * u + h[i + N + 1] * v
    : h[i + N + 2] * (u + v - 1) + h[i + 1] * (1 - v) + h[i + N + 1] * (1 - u);
}
export function make(seed, flat = false) {
  const w = {
      version: 1,
      seed,
      h: [],
      paint: [],
      props: [],
      falls: [],
      assets: [],
    },
    rand = random(seed);
  if (Object.hasOwn(regions, flat)) {
    w.region = flat;
    generate(w, half, rand, sample, flat);
    if (flat === "citadel") {
      settle(w, 0, 0, "City", 4, 0, sample, random);
      w.camera = [29, 39, 79, 0, 7, 0];
      w.cozy = true;
    }
    return w;
  }
  const { sin, cos, hypot } = Math,
    p = rand() * 20;
  for (let z = -half; z <= half; z++)
    for (let x = -half; x <= half; x++) {
      const noise =
        sin(x * 0.18 + p) * cos(z * 0.14) +
        0.48 * sin(z * 0.38 + p + x * 0.32) +
        0.24 * sin(x * 0.67 - z * 0.5) +
        0.09 * rand();
      const d =
        hypot(x + 6 * sin(z * 0.12 + p), z * 1.22 + 3 * cos(x * 0.21)) +
        noise * 3;
      const hill = (a, b, r, h) =>
        clamp((r - hypot(x - a, z - b) + noise * 1.6) * 0.18, 0, 1) * h;
      const y =
        clamp((46 - d) * 0.49, -6, 3) +
        noise * 0.65 +
        hill(-6, -11, 23, 11) +
        hill(-13, -17, 13, 9) +
        hill(19, -4, 14, 6) +
        hill(-29, 6, 10, 4) -
        hill(4, 22, 15, 4);
      w.h.push(flat ? 2 : y);
      w.paint.push(null);
    }
  if (flat) return w;
  for (let i = 0; i < 620; i++) {
    const x = rand() * 94 - 47,
      z = rand() * 78 - 39,
      y = sample(w, x, z);
    if (
      y < -0.6 ||
      (Math.abs(x) < 6 && z > -7) ||
      hypot(x - 19, z + 4) < 5 ||
      Math.abs(y - sample(w, x + 1, z + 1)) > 1.6
    )
      continue;
    const type =
      y < 1.6 || rand() < 0.23
        ? "Boulder"
        : sin(x * 0.3 + z * 0.16) > 0.65
          ? "Blossom"
          : "Fir";
    w.props.push({
      type,
      x,
      z,
      size: 0.5 + rand() * 0.95,
      angle: rand() * 6.28,
    });
  }
  w.props.push({ type: "Beacon", x: 19, z: -4, size: 1.35, angle: 0 });
  w.falls.push({
    width: 4,
    points: [
      [0, -6],
      [1, 1],
      [0, 10],
      [3, 15],
      [4, 20],
    ],
  });
  return w;
}
export function sculpt(w, tool, x, z, r, power, target) {
  const old = tool === "Smooth" ? w.h.slice() : w.h;
  for (
    let j = Math.max(-half, Math.ceil(z - r));
    j <= Math.min(half, z + r);
    j++
  )
    for (
      let k = Math.max(-half, Math.ceil(x - r));
      k <= Math.min(half, x + r);
      k++
    ) {
      const f = 1 - Math.hypot(x - k, z - j) / r;
      if (f <= 0) continue;
      const i = (j + half) * (N + 1) + k + half,
        a = f * f * (3 - 2 * f) * power;
      if (tool in palette || tool === "Natural") {
        w.paint[i] = tool === "Natural" ? null : tool;
        continue;
      }
      const y = old[i],
        avg =
          ((k === -half ? y : old[i - 1]) +
            (k === half ? y : old[i + 1]) +
            (old[i - N - 1] ?? y) +
            (old[i + N + 1] ?? y)) /
          4;
      w.h[i] = clamp(
        y +
          a *
            (tool === "Smooth"
              ? avg - y
              : tool === "Level"
                ? target - y
                : tool === "Raise"
                  ? 1
                  : -1),
        -15,
        40,
      );
    }
}
export const types = [
  "Fir",
  "Blossom",
  "Boulder",
  "Beacon",
  "Cube",
  "Spire",
  ...buildings,
];
function kit() {
  const pieces = {},
    geo = new T.DodecahedronGeometry(1);
  for (const name of types) pieces[name] = new T.Group();
  function part(name, g, color, y, x = 0, z = 0) {
    const m = new T.Mesh(
      g,
      new T.MeshStandardMaterial({ color, flatShading: true }),
    );
    m.position.set(x, y, z);
    pieces[name].add(m);
    return m;
  }
  const cyl = (a, b, h) => new T.CylinderGeometry(a, b, h, 8);
  for (const name of ["Fir", "Blossom"])
    part(name, cyl(0.13, 0.32, 3), "#674837", 1);
  ["#155348", "#20765a", "#499655"].forEach((c, i) =>
    part("Fir", cyl(0, 1.55 - 0.31 * i, 2.8 - i * 0.25), c, 2 + i * 1.09),
  );
  for (let i = 0; i < 5; i++)
    part(
      "Blossom",
      geo,
      ["#ce5f73", "#eb7981", "#ff9d99", "#ffa2ad", "#ffc1ad"][i],
      2.25 + i * 0.32,
      Math.sin(i * 2) * 0.81,
      Math.cos(i * 2) * 0.76,
    ).scale.set(1.39, 1.18, 1.37);
  part("Boulder", geo, "#878997", 0.35).scale.set(1.95, 1.48, 1.5);
  part("Cube", new T.BoxGeometry(3, 3, 3), "#ffca82", 1.5);
  part("Spire", cyl(0.12, 1.3, 6), "#ad93fc", 2.7);
  [
    [1.4, 2, 4, "#fff6df", 1.5],
    [1.22, 1.4, 2, "#e65538", 4.5],
    [1, 1.22, 2, "#fff6df", 6.5],
    [1.55, 1.55, 0.44, "#253449", 7.7],
    [0.85, 0.85, 1.5, "#ffd566", 8.6],
    [0, 1.6, 1.5, "#dc4027", 10],
  ].forEach(([a, b, h, c, y]) => part("Beacon", cyl(a, b, h), c, y));
  return Object.assign(pieces, architecture());
}
export async function models(assets, ids = []) {
  const lib = kit();
  for (const [i, data] of assets.entries()) {
    if (
      typeof data !== "string" ||
      !data.startsWith("data:model/gltf-binary;base64,")
    )
      throw Error("Expected an embedded GLB");
    const bytes = await (await fetch(data)).arrayBuffer(),
      v = new DataView(bytes);
    if (v.getUint32(0, true) !== 0x46546c67) throw Error("Not a GLB");
    const spec = JSON.parse(
      new TextDecoder().decode(
        new Uint8Array(bytes, 20, v.getUint32(12, true)),
      ),
    );
    if (
      [...(spec.buffers || []), ...(spec.images || [])].some(
        (b) => b.uri != null,
      )
    )
      throw Error("Only self-contained GLBs supported");
    const manager = new T.LoadingManager().setURLModifier((url) => {
      if (!url.startsWith("blob:")) throw Error("External resource");
      return url;
    });
    const root = (await new T.GLTFLoader(manager).parseAsync(bytes, "")).scene;
    root.updateMatrixWorld(true);
    const box = new T.Box3().setFromObject(root),
      size = box.getSize(new T.Vector3()),
      native =
        !!ids[i] &&
        /^(classic|jade|alpine|coast)-(house|manor|keep|market|tower|wall|gate|lantern|fountain)$/.test(
          ids[i],
        ),
      scale =
        (native ? Math.min(25, Math.max(...size.toArray())) : 5) /
        Math.max(...size.toArray()),
      center = box.getCenter(new T.Vector3());
    if (!Number.isFinite(scale) || !scale) throw Error("Empty model");
    const group = new T.Group();
    group.userData.pad = [size.x * scale * 0.5, size.z * scale * 0.5];
    root.traverse((m) => {
      if (m.isMesh) {
        if (m.isSkinnedMesh || m.isInstancedMesh)
          throw Error("Use a static GLB");
        const mesh = new T.Mesh(m.geometry, m.material);
        mesh.applyMatrix4(m.matrixWorld);
        if (!native) mesh.position.sub(center).y += size.y / 2;
        mesh.position.multiplyScalar(scale);
        mesh.scale.multiplyScalar(scale);
        group.add(mesh);
      }
    });
    if (!group.children.length) throw Error("No meshes");
    lib["Model " + (i + 1)] = group;
  }
  return lib;
}
export function create(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true }),
    scene = new T.Scene(),
    camera = new T.PerspectiveCamera(40, 1, 0.3, 600);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  scene.background = new T.Color("#bcebee");
  scene.fog = new T.FogExp2("#c1e9ef", 0.0039);
  const sun = new T.DirectionalLight(0xffedd3, 2.45);
  sun.position.set(-55, 83, 35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -78,
    right: 78,
    top: 78,
    bottom: -78,
    near: 1,
    far: 220,
  });
  sun.shadow.normalBias = 0.11;
  const sky = sunset(),
    ambient = new T.HemisphereLight(0xfffaff, 0xb5b0ee, 1.65);
  scene.add(sun, ambient, sky);
  const controls = new T.OrbitControls(camera, canvas);
  controls.maxPolarAngle = 1.49;
  controls.minDistance = 6;
  controls.maxDistance = 210;
  function home(pose = [34, 60, 97, -7, 4, 0]) {
    camera.position.fromArray(pose);
    controls.target.fromArray(pose, 3);
    controls.update();
  }
  home();
  const geometry = new T.PlaneGeometry(N, N, N, N).rotateX(-Math.PI / 2);
  const color = new T.BufferAttribute(new Float32Array((N + 1) ** 2 * 3), 3);
  geometry.setAttribute("color", color);
  const land = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({ vertexColors: true }),
  );
  land.name = "Terrain";
  land.material.onBeforeCompile = finishTerrain;
  land.castShadow = land.receiveShadow = true;
  scene.add(land);
  const depth = new T.DataTexture(
    new Uint8Array(color.count),
    N + 1,
    N + 1,
    T.RedFormat,
  );
  depth.magFilter = depth.minFilter = T.LinearFilter;
  depth.unpackAlignment = 1;
  const time = { value: 0 };
  const vertexShader = `varying vec3 pos;varying vec2 st;void main(){st=uv;pos=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
  function water(g, body) {
    const mesh = new T.Mesh(
      g,
      new T.ShaderMaterial({
        uniforms: { time, depthMap: { value: depth }, sunsetMix: { value: 0 } },
        side: T.DoubleSide,
        vertexShader,
        fragmentShader: `varying vec3 pos;varying vec2 st;uniform float time;uniform sampler2D depthMap;uniform float sunsetMix;
 void main(){float t=time;float x=pos.x;float z=pos.z;
 float n=sin(x*.7+z*2.+t)+sin(x*1.3-z*3.1+t*.7)+sin(z*6.+x*.22-t);
 vec3 c;${body}
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
 }`,
      }),
    );
    scene.add(mesh);
    return mesh;
  }
  const ocean = water(
    new T.PlaneGeometry(800, 800).rotateX(-Math.PI / 2),
    `
 float d=texture2D(depthMap,pos.xz/161.+.5).r;
 float f=d+.028*n+.03*sin(t*2.+x*.6);
 c=mix(vec3(.105,.768,.62),vec3(.008,.28,.41),smoothstep(.04,.98,f));
 c+=.012*n+smoothstep(2.35,2.88,n)*.4;
 c=mix(c,vec3(.89,1.,.98),1.-smoothstep(.025,.087,f));
 c=mix(c,mix(vec3(.55,.84,.92),vec3(.95,.67,.54),sunsetMix),smoothstep(90.,255.,distance(cameraPosition,pos)));`,
  );
  const flow = new T.ShaderMaterial({
    uniforms: { time },
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    vertexShader: `attribute vec4 mark;attribute vec2 upstream;varying vec4 paint;varying float cover;uniform float time;
    ${spray}
    void main(){
      vec3 p=position;
      if(mark.w>1.5)p+=toss(mark,time,-upstream,transpose(viewMatrix)[0].xyz,transpose(viewMatrix)[1].xyz);
      paint=mark;
      // Blend submerged current and end caps into the sea, keeping impact foam.
      bool runoff = mark.w < .5 || (mark.w == 1. && mark.z < .5);
      cover=runoff ? mix(.07,1.,smoothstep(.11,.62,p.y)) : 1.;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`,
    fragmentShader: `varying vec4 paint;varying float cover;uniform float time;
    ${wash}
    void main(){gl_FragColor=cascadePaint(paint,time);gl_FragColor.a*=cover;}`,
  });
  const instances = [],
    streams = new Map();
  const dependencies = new WeakMap();
  const grass = tuft(),
    variants = new Map();
  const sync = terrainCache(geometry, depth, N, palette, clamp);
  const batches = new Map(),
    obj = new T.Object3D(),
    mat = new T.Matrix4();
  let previous = [],
    previousKey,
    previousLib,
    previousGarden,
    previousSeed;
  sun.shadow.autoUpdate = false;
  function update(w, lib) {
    const { reshaped, pigment } = sync(w);
    const style = w.style ?? "classic",
      cozy = !!w.cozy,
      key = style + (cozy ? "-sunset" : "");
    const styleChanged = previousKey !== key;
    if (styleChanged) {
      sky.visible = cozy;
      ocean.material.uniforms.sunsetMix.value = cozy ? 1 : 0;
      sun.color.set(cozy ? 0xffcb90 : 0xffedd3);
      sun.intensity = cozy ? 3.15 : 2.45;
      sun.position.set(-55, cozy ? 51 : 83, 35);
      ambient.color.set(cozy ? 0xffedf4 : 0xfffaff);
      ambient.groundColor.set(cozy ? 0xbc9dcc : 0xb5b0ee);
      scene.fog.color.set(cozy ? 0xeac2bf : 0xc1e9ef);
      scene.fog.density = cozy ? 0.0068 : 0.0039;
      if (key !== "classic" && !variants.has(key))
        variants.set(key, architecture(style, cozy));
    }
    const changed =
      previousLib !== lib ||
      previous.length !== w.props.length ||
      w.props.some((p, i) => {
        const q = previous[i];
        return (
          p.type !== q.type ||
          p.x !== q.x ||
          p.z !== q.z ||
          p.size !== q.size ||
          p.angle !== q.angle
        );
      });
    const rebuild = reshaped || changed || styleChanged;
    if (
      rebuild ||
      pigment ||
      previousGarden !== w.gardens ||
      previousSeed !== w.seed
    ) {
      const groups = { ...lib, ...variants.get(key), Groundcover: grass };
      const byType = new Map();
      if (rebuild)
        for (const prop of w.props) {
          if (!byType.has(prop.type)) byType.set(prop.type, []);
          byType.get(prop.type).push(prop);
        }
      const used = new Set();
      let grassChanged = false;
      instances.length = 0;
      for (const [type, group] of Object.entries(groups)) {
        const list =
          type === "Groundcover"
            ? fringe(w, lib, sample, random)
            : byType.get(type);
        if (!rebuild && type !== "Groundcover") {
          for (const child of group.children) {
            const m = batches.get(child);
            if (m) {
              used.add(child);
              instances.push(m);
            }
          }
          continue;
        }
        if (!list?.length) continue;
        if (type === "Groundcover") grassChanged = true;
        for (const child of group.children) {
          child.updateMatrix();
          let m = batches.get(child);
          if (!m || m.instanceMatrix.count < list.length) {
            if (m) {
              scene.remove(m);
              m.dispose();
            }
            m = new T.InstancedMesh(
              child.geometry,
              child.material,
              2 ** Math.ceil(Math.log2(list.length)),
            );
            m.instanceMatrix.setUsage(T.DynamicDrawUsage);
            m.castShadow = m.receiveShadow = true;
            m.name = type;
            batches.set(child, m);
            scene.add(m);
          }
          m.count = list.length;
          list.forEach(({ x, z, angle, size }, i) => {
            obj.position.set(x, sample(w, x, z), z);
            obj.rotation.y = angle;
            obj.scale.setScalar(size);
            obj.updateMatrix();
            m.setMatrixAt(i, mat.multiplyMatrices(obj.matrix, child.matrix));
          });
          m.instanceMatrix.needsUpdate = true;
          m.boundingSphere = null;
          m.boundingBox = null;
          instances.push(m);
          used.add(child);
        }
      }
      for (const [child, m] of batches)
        if (!used.has(child)) {
          if (m.name === "Groundcover") grassChanged = true;
          scene.remove(m);
          m.dispose();
          batches.delete(child);
        }
      if (changed) previous = w.props.map((p) => ({ ...p }));
      previousKey = key;
      previousLib = lib;
      previousGarden = w.gardens;
      previousSeed = w.seed;
      if (rebuild || grassChanged) sun.shadow.needsUpdate = true;
    }
    for (const [path, mesh] of streams) {
      if (
        w.falls.includes(path) &&
        mesh.userData.key === JSON.stringify(path) &&
        (!reshaped || dependencies.get(mesh).every(([i, h]) => w.h[i] === h))
      )
        continue;
      scene.remove(mesh);
      mesh.geometry.dispose();
      streams.delete(path);
    }
    for (const path of w.falls) {
      if (path.points.length < 2 || streams.has(path)) continue;
      // Track interpolation cells including the off-path impact pools.
      const cells = new Set();
      const vertices = cascade(path, (x, z) => sample(w, x, z, cells), 0);
      const g = new T.BufferGeometry(),
        positions = new Float32Array(vertices.length * 3),
        directions = new Float32Array(vertices.length * 2),
        marks = new Float32Array(vertices.length * 4),
        indices = [];
      vertices.forEach(([x, y, z, u, v, s, k, dx = 0, dz = 0], i) => {
        directions.set([dx, dz], i * 2);
        positions.set([x, y, z], i * 3);
        marks.set([u, v, s, k], i * 4);
        if (
          i > 1 &&
          vertices[i - 2] !== vertices[i - 1] &&
          vertices[i - 1] !== vertices[i]
        )
          indices.push(i - 2, i - 1, i);
      });
      g.setAttribute("position", new T.BufferAttribute(positions, 3));
      g.setAttribute("mark", new T.BufferAttribute(marks, 4));
      g.setAttribute("upstream", new T.BufferAttribute(directions, 2));
      g.setIndex(indices);
      const mesh = new T.Mesh(g, flow);
      const indicesRead = new Set();
      for (const i of cells)
        for (const k of [i, i + 1, i + N + 1, i + N + 2]) indicesRead.add(k);
      dependencies.set(
        mesh,
        Array.from(indicesRead, (i) => [i, w.h[i]]),
      );
      mesh.renderOrder = 2;
      mesh.userData.key = JSON.stringify(path);
      streams.set(path, mesh);
      scene.add(mesh);
    }
  }
  const observer = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (w && h) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  });
  observer.observe(canvas);
  let visible = true;
  const visibility = new IntersectionObserver((entries) => {
    visible = entries.at(-1).isIntersecting;
  });
  visibility.observe(canvas);
  const dirty = () => {
    sun.shadow.needsUpdate = true;
  };
  canvas.addEventListener("webglcontextrestored", dirty);
  renderer.setAnimationLoop((t) => {
    if (!visible || document.hidden) return;
    time.value = t * 0.001;
    renderer.render(scene, camera);
  });
  return {
    scene,
    renderer,
    ocean,
    flow,
    instances,
    streams,
    land,
    camera,
    controls,
    pick: gridPicker(geometry, N),
    invalidateShadows: dirty,
    fastPreview(on) {
      renderer.setPixelRatio(
        on
          ? Math.min(devicePixelRatio, 0.85)
          : Math.min(devicePixelRatio, 1.75),
      );
      sun.castShadow = !on;
      dirty();
    },
    update,
    home,
    dispose() {
      observer.disconnect();
      visibility.disconnect();
      canvas.removeEventListener("webglcontextrestored", dirty);
      for (const m of instances) m.dispose();
      sun.shadow.dispose();
      renderer.setAnimationLoop(null);
      controls.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
