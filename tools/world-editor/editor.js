import * as T from "./vendor.js";
import { bake } from "./bake.js";
import { regions, weather } from "./landscape.js";
import {
  create,
  half,
  make,
  models,
  sculpt,
  sample,
  palette,
  random,
} from "./world.js";
import { plans, footprint, settle } from "./settlement.js";
import { buildings, styles } from "./buildings.js";
import { library, libraryUI, downloadAsset, studioLink } from "./library.js";
import { fitPad, sites } from "./habitat.js";
import { validate, maxBytes } from "./schema.js";
import { project, save } from "./project.js";
import {
  MountainSnow,
  Gauge,
  Mountain,
  Paintbrush,
  Trees,
  Waves,
  Undo2,
  Redo2,
  Download,
  FolderOpen,
  Save,
  Maximize,
  Focus,
  Orbit,
  Plus,
  Minus,
  ArrowUpFromLine,
  ArrowDownToLine,
  Sparkles,
  Equal,
  TreePine,
  Flower2,
  Box,
  Castle,
  Building2,
  Lamp,
  House,
  Store,
  Fence,
  DoorOpen,
  Landmark,
  Diamond,
  Cone,
  Eraser,
  Shuffle,
  MousePointer2,
  Upload,
  ChevronDown,
} from "lucide";
import css from "./style.css";
const svg = (icon) =>
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  icon
    .map(
      ([tag, attrs]) =>
        "<" +
        tag +
        " " +
        Object.entries(attrs)
          .map(([k, v]) => k + '="' + v + '"')
          .join(" ") +
        "/>",
    )
    .join("") +
  "</svg>";
const tabs = {
  Sculpt: Mountain,
  Paint: Paintbrush,
  Build: Castle,
  Prefabs: Trees,
  Water: Waves,
};
const icons = {
  Castle,
  City: Building2,
  Lantern: Lamp,
  Keep: Castle,
  Tower: Landmark,
  Gate: DoorOpen,
  Wall: Fence,
  House,
  Manor: Building2,
  Market: Store,
  Fountain: Waves,
  Raise: ArrowUpFromLine,
  Lower: ArrowDownToLine,
  Smooth: Sparkles,
  Level: Equal,
  Natural: MountainSnow,
  Fir: TreePine,
  Blossom: Flower2,
  Boulder: Diamond,
  Beacon: Castle,
  Cube: Box,
  Spire: Cone,
  Erase: Eraser,
  Waterfall: Waves,
  Remove: Eraser,
};
const btn = (id, icon, title, label = "") =>
  `<button id="${id}" title="${title}" aria-label="${title}">${svg(icon)}${label}</button>`;
class Editor extends HTMLElement {
  connectedCallback() {
    this.stop?.();
    this.start().catch((e) => {
      this.shadowRoot.querySelector("#status").textContent =
        "Cannot start editor: " + e.message;
    });
  }
  disconnectedCallback() {
    this.stop?.();
  }
  async start() {
    const root = this.shadowRoot || this.attachShadow({ mode: "open" }),
      $ = (s) => root.querySelector(s);
    const net = this.hasAttribute("netwrck");
    root.innerHTML = `<style>${css}</style>
 <header><strong>${svg(MountainSnow)}World Editor</strong>
 <div class="divider"></div>${btn("new", Shuffle, "New world", "New " + svg(ChevronDown))}
 ${btn("undo", Undo2, "Undo")}${btn("redo", Redo2, "Redo")}
 <div class="push"></div>${btn("open", FolderOpen, "Open world JSON", "Open")}${btn("save", Save, "Save world JSON", "Save")}
 ${btn("export", Download, "Three.js project with shader source", "Shaders")}
 ${btn("pbr", Box, "Export PBR meshes and textures", "PBR <span>mesh</span>")}
 ${btn("full", Maximize, "Toggle fullscreen")}</header>
 <main><canvas tabindex="0" aria-label="World viewport"></canvas>
 <section><nav>${Object.entries(tabs)
   .map(([k, i]) => btn(k, i, k, k))
   .join("")}</nav>
 <article><h3 id="title"></h3>
 <div id="design">
 <label>Town style <select id="designStyle">${Object.entries(styles)
   .map(([v, k]) => '<option value="' + v + '">' + k + "</option>")
   .join("")}</select></label>
 <label class="tick"><input id="gardens" type="checkbox"> Grass along foundations</label>
 <label class="tick"><input id="cozy" type="checkbox"> Cozy sunset</label>
 </div>
 <button id="browse">${svg(Box)} Browse prefab library</button>
 <div id="choices"></div>
 <div id="grading"><label class="tick"><input id="fit" type="checkbox" checked> Level pad on placement</label>
 <button id="placeSites" title="Place up to six copies on open, gentle slopes">${svg(Sparkles)} Auto-place on land</button></div>
 <div id="settings"></div>
 <label id="snap"><input type="checkbox"> Snap to 3 m grid</label>
 <div id="climate"><label>Snow line<em></em><input id="snow" aria-label="Snow line" type="range" min="4" max="40" step="1"></label>
 ${btn("erode", Waves, "Erode steep slopes", "Erode slopes")}</div>
 <div id="ai">${btn("import", Upload, "Import GLB", "Import GLB")}
 <details><summary>${svg(Sparkles)}AI prefabs</summary>
 <label>New object<input type="text" maxlength="90" id="subject" placeholder="Village cottage"></label>
 <a id="simplex" target="_blank" rel="noopener">Design on SimplexGen ↗</a>
 Open a white-background prompt in your town style. Generate the image, use it in Image to 3D, then download and import the GLB. Check credit costs before submitting.
 <hr>
 Create an isolated object, then use the image in Image to 3D. Select Send to World Editor or import its GLB here. Generation costs credits on the linked tools.
 <a target="_blank" rel="noopener" href="/tools/${net ? "zimage-art-generator" : "h3-image"}">1. Generate image ↗</a>
 <a target="_blank" rel="noopener" href="/tools/image-to-3d">2. Image to 3D ↗</a></details></div>
 <p id="help"></p></article></section>
 <aside>${btn("home", Focus, "Reset camera")}${btn("orbit", Orbit, "Toggle orbit mode")}${btn("in", Plus, "Zoom in")}${btn("out", Minus, "Zoom out")}${btn("fast", Gauge, "Fast preview: lower resolution, no shadows")}${btn("mesh", Box, "Download painted terrain mesh (GLB)", "GLB")}</aside>
 <footer>${svg(MousePointer2)} Drag to edit <b>·</b> Right drag to orbit <b>·</b> Shift + right drag to pan <b>·</b> Scroll to zoom</footer>
 <small></small><output id="status" role="status"></output>
 <dialog id="maps"><form method="dialog"><h2>New world</h2><label>Seed<input id="seed" type="number" min="0" max="99999999" required></label>
 <div class="maps">${Object.entries({
   ...regions,
   island: "Coastal island",
   flat: "Flat grid",
 })
   .map(
     ([key, name]) =>
       `<button value="${key}">${svg(key === "citadel" ? Castle : key === "desert" ? Waves : MountainSnow)}${name}</button>`,
   )
   .join("")}</div>
 <p>Replace this world? Save a copy first.</p>
 <button value="cancel" formnovalidate>Cancel</button></form></dialog>
 <dialog id="package"><h2>Game engine export</h2><p>Static scene and terrain GLBs, terrain OBJ, 16-bit height grid, base color, tangent normals and packed ORM. For moving water and editable GLSL, use Shaders instead.</p>
 <label>Texture size<select id="pixels"><option>512</option><option selected>1024</option><option>2048</option></select></label>
 <button id="cancel-pack">Cancel</button><button id="bake">Download ZIP</button></dialog>
 ${libraryUI}
 <input hidden type="file" id="file"></main>`;
    const canvas = $("canvas"),
      view = create(canvas),
      { scene, camera, controls } = view;
    const scope = new AbortController(),
      channel =
        typeof BroadcastChannel === "function"
          ? new BroadcastChannel("world-prefab-v1")
          : null;
    let timer,
      disposed = false;
    this.stop = () => {
      disposed = true;
      clearTimeout(timer);
      scope.abort();
      view.dispose();
      channel?.close();
    };
    let w = make(417, net ? "alpine" : false),
      lib = await models([]),
      mode = "Sculpt",
      tool = "Raise",
      stroke,
      busy = false;
    if (disposed) return;
    const past = [],
      future = [],
      settings = {
        Radius: 6,
        Strength: 55,
        Size: 1,
        Spacing: 3,
        Width: 4,
        Rotation: 0,
        Blocks: 4,
      };
    const ring = new T.LineLoop(
      new T.BufferGeometry().setFromPoints(
        Array.from({ length: 80 }, () => new T.Vector3()),
      ),
      new T.LineBasicMaterial({
        color: 0xffffff,
        depthTest: false,
        transparent: true,
      }),
    );
    ring.frustumCulled = false;
    ring.renderOrder = 10;
    ring.visible = false;
    scene.add(ring);
    controls.mouseButtons.LEFT = null;
    function orbit(on) {
      controls.mouseButtons.LEFT = on ? T.MOUSE.ROTATE : null;
      $("#orbit").classList.toggle("active", on);
      $("#orbit").setAttribute("aria-pressed", String(on));
      canvas.style.cursor = on ? "grab" : "crosshair";
      ring.visible = false;
    }
    $("#orbit").onclick = () => orbit(controls.mouseButtons.LEFT === null);
    $("#fast").setAttribute("aria-pressed", "false");
    $("#fast").onclick = () => {
      const on = $("#fast").classList.toggle("active");
      $("#fast").setAttribute("aria-pressed", String(on));
      view.fastPreview(on);
      message(
        on
          ? "Fast preview · Exports stay full quality"
          : "Full quality preview",
      );
    };
    controls.mouseButtons.RIGHT = T.MOUSE.ROTATE;
    const ray = new T.Raycaster();
    const message = (text) => {
      clearTimeout(timer);
      $("#status").textContent = text;
      timer = setTimeout(() => ($("#status").textContent = ""), 6000);
    };
    function refresh() {
      view.update(w, lib);
      $("#gardens").checked = w.gardens !== false;
      $("#cozy").checked = !!w.cozy;
      $("#designStyle").value = w.style ?? "classic";
      $("#simplex").href = studioLink(
        $("#subject").value,
        $("#designStyle").value,
      );
      $("small").textContent =
        (regions[w.region] || "Terrain") +
        "   /   " +
        w.seed +
        "   /   " +
        w.props.length +
        " objects";
      $("#snow").value = w.snowLine ?? 21;
      $("#climate em").textContent = $("#snow").value + " m";
      $("#snow").style.setProperty(
        "--fill",
        (100 * (+$("#snow").value - 4)) / 36 + "%",
      );
      $("#undo").disabled = !past.length;
      $("#redo").disabled = !future.length;
    }
    function select(tab, pick) {
      orbit(false);
      mode = tab;
      const list = {
        Sculpt: ["Raise", "Lower", "Smooth", "Level"],
        Paint: [...Object.keys(palette), "Natural"],
        Water: ["Waterfall", "Remove"],
        Prefabs: [
          ...Object.keys(lib).filter((k) => !buildings.includes(k)),
          "Erase",
        ],
        Build: [...plans, "Erase"],
      }[mode];
      tool = pick || list[0];
      $("#design").hidden = tab !== "Build" && tab !== "Prefabs";
      $("#browse").hidden = tab !== "Prefabs" && tab !== "Build";
      $("#grading").hidden = !tool.startsWith("Model ");
      ring.visible = false;
      for (const k of Object.keys(tabs))
        $("#" + k).classList.toggle("active", mode === k);
      $("#title").textContent = {
        Sculpt: "Terrain brush",
        Paint: "Surface",
        Prefabs: "Object brush",
        Build: "Settlements",
        Water: "Water paths",
      }[mode];
      $("#choices").innerHTML = list
        .map(
          (k) =>
            `<button class="${tool === k ? "active" : ""}">${palette[k] ? '<i style="background:' + palette[k] + '"></i>' : svg(icons[k] || Box)}${k}</button>`,
        )
        .join("");
      for (const b of $("#choices").children)
        b.onclick = () => select(tab, b.textContent);
      const options =
        mode === "Sculpt"
          ? ["Radius", "Strength"]
          : mode === "Paint" || tool === "Erase" || tool === "Remove"
            ? ["Radius"]
            : mode === "Build"
              ? tool === "City"
                ? ["Blocks", "Rotation"]
                : ["Rotation"]
              : tool.startsWith("Model ")
                ? ["Size", "Rotation", "Spacing"]
                : mode === "Water"
                  ? ["Width"]
                  : ["Size", "Spacing"];
      $("#settings").replaceChildren();
      for (const name of options) {
        const [min, max, step, unit] = {
          Strength: [1, 100, 1, "%"],
          Rotation: [0, 345, 15, "°"],
          Blocks: [3, 5, 1, ""],
          Radius: [1, 20, 0.5, " m"],
          Spacing: [1, 12, 0.5, " m"],
          Size: [0.25, 4, 0.05, "×"],
          Width: [1, 12, 0.5, " m"],
        }[name];
        const l = document.createElement("label");
        l.innerHTML = `${name}<em></em><input aria-label="${name}" type="range" min="${min}" max="${max}" step="${step}" value="${settings[name]}">`;
        const input = l.querySelector("input");
        input.oninput = () => {
          settings[name] = +input.value;
          l.querySelector("em").textContent = input.value + unit;
          input.style.setProperty(
            "--fill",
            (100 * (input.value - min)) / (max - min) + "%",
          );
        };
        input.oninput();
        $("#settings").append(l);
      }
      $("#ai").hidden = tab !== "Prefabs";
      $("#snap").hidden = tab !== "Build" || tool === "Erase";
      $("#climate").hidden = tab !== "Sculpt";
      $("#help").textContent =
        (tool.startsWith("Model ") && w.assetIds?.[+tool.slice(6) - 1]
          ? w.assetIds[+tool.slice(6) - 1] +
            " · Click to place, drag to repeat. Level pad replaces overlapping centers."
          : "") ||
        {
          Level: "Drag from a height to extend it.",
          Waterfall:
            "Draw downhill from a ridge to the sea. Water follows your stroke in order.",
          Remove: "Touch a water path to remove it.",
          Erase: "Brush over objects to remove them.",
          Natural: "Restore automatic slope and beach colors.",
        }[tool] ||
        {
          Sculpt:
            "Drag to shape the land. Use Lower to carve a lake below sea level.",
          Paint:
            "Paint directly on the terrain. Choose Natural to reset a surface.",
          Prefabs: "Click to place one or drag to scatter.",
          Build:
            "Click once to level the footprint and replace objects inside. The notch marks the front. Undo restores the land.",
        }[mode];
    }
    for (const tab of Object.keys(tabs))
      $("#" + tab).onclick = () => select(tab);
    const snapshot = () => ({
      ...w,
      h: w.h.slice(),
      paint: w.paint.slice(),
      props: w.props.slice(),
      falls: w.falls.slice(),
    });
    function history(from, to) {
      if (!from.length || stroke || busy) return;
      to.push(snapshot());
      w = from.pop();
      refresh();
    }
    $("#undo").onclick = () => history(past, future);
    $("#redo").onclick = () => history(future, past);
    function checkpoint() {
      past.push(snapshot());
      if (past.length > 30) past.shift();
      future.length = 0;
    }
    let sliding = false;
    $("#placeSites").onclick = () =>
      run(() => {
        if (!tool.startsWith("Model ")) return;
        const candidates = sites(
          w,
          lib,
          tool,
          settings.Size,
          (settings.Rotation * Math.PI) / 180,
          sample,
          random,
        );
        if (!candidates.length)
          return message("No open ground. Try a smaller size.");
        checkpoint();
        for (const p of candidates) {
          if ($("#fit").checked) fitPad(w, p, lib, sample);
          w.props.push(p);
        }
        refresh();
        message("Placed " + candidates.length + " on open ground");
      });
    $("#subject").oninput = () =>
      ($("#simplex").href = studioLink(
        $("#subject").value,
        w.style ?? "classic",
      ));
    $("#designStyle").onchange = () =>
      run(() => {
        checkpoint();
        w.style = $("#designStyle").value;
        refresh();
        message("Town style applied to built-in buildings");
      });
    $("#cozy").onchange = () =>
      run(() => {
        checkpoint();
        w.cozy = $("#cozy").checked;
        refresh();
      });
    $("#gardens").onchange = () =>
      run(() => {
        checkpoint();
        w.gardens = $("#gardens").checked;
        refresh();
      });
    $("#snow").oninput = () => {
      if (busy || stroke) return;
      if (!sliding) checkpoint();
      sliding = true;
      w.snowLine = +$("#snow").value;
      refresh();
    };
    $("#snow").onchange = () => (sliding = false);
    $("#erode").onclick = () =>
      run(() => {
        checkpoint();
        weather(w);
        refresh();
      });
    this.addEventListener(
      "keydown",
      (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          $(e.shiftKey ? "#redo" : "#undo").click();
        }
      },
      { signal: scope.signal },
    );
    const radius = () =>
      mode === "Build" && tool !== "Erase"
        ? footprint(tool, settings.Blocks)
        : tool === "Waterfall"
          ? settings.Width / 2
          : mode === "Prefabs" && tool !== "Erase"
            ? settings.Size * 1.5
            : settings.Radius;
    function point(e) {
      const b = canvas.getBoundingClientRect();
      ray.setFromCamera(
        {
          x: ((e.clientX - b.left) * 2) / b.width - 1,
          y: 1 - ((e.clientY - b.top) * 2) / b.height,
        },
        camera,
      );
      const p = view.pick(ray.ray);
      if (
        p &&
        mode === "Build" &&
        tool !== "Erase" &&
        $("#snap input").checked
      ) {
        p.x = Math.round(p.x / 3) * 3;
        p.z = Math.round(p.z / 3) * 3;
      }
      return p;
    }
    function paint(p) {
      const { x, z } = p,
        r = radius();
      if (tool === "Erase")
        w.props = w.props.filter((a) => Math.hypot(a.x - x, a.z - z) > r);
      else if (mode === "Build") {
        const problem = settle(
          w,
          x,
          z,
          tool,
          settings.Blocks,
          (settings.Rotation * Math.PI) / 180,
          sample,
          random,
          checkpoint,
        );
        if (problem) message(problem);
      } else if (tool === "Remove")
        w.falls = w.falls.filter(
          (a) =>
            !a.points.some(
              ([u, v]) => Math.hypot(u - x, v - z) < r + a.width / 2,
            ),
        );
      else if (mode === "Prefabs") {
        if (w.props.length >= 2000) return message("Object limit reached");
        const placement = {
          x,
          z,
          type: tool,
          size: settings.Size,
          angle: tool.startsWith("Model ")
            ? (settings.Rotation * Math.PI) / 180
            : Math.random() * Math.PI * 2,
        };
        if (tool.startsWith("Model ") && $("#fit").checked)
          fitPad(w, placement, lib, sample);
        w.props.push(placement);
      } else if (tool === "Waterfall") {
        if (!stroke.flow) {
          if (w.falls.length >= 64) return message("Water path limit reached");
          stroke.flow = { width: settings.Width, points: [] };
          w.falls.push(stroke.flow);
        }
        if (stroke.flow.points.length < 512) stroke.flow.points.push([x, z]);
      } else sculpt(w, tool, x, z, r, settings.Strength / 100, stroke.height);
    }
    function move(e) {
      if (controls.mouseButtons.LEFT !== null || (!stroke && e.buttons)) {
        ring.visible = false;
        return;
      }
      if (stroke && e.pointerId !== stroke.id) return;
      const p = point(e);
      ring.visible = !!p;
      if (!p) return;
      const building = mode === "Build" && tool !== "Erase";
      const rotation = building ? (settings.Rotation * Math.PI) / 180 : 0;
      const extent =
        radius() *
        (Math.abs(Math.cos(rotation)) + Math.abs(Math.sin(rotation)));
      const invalid =
        building && Math.max(Math.abs(p.x), Math.abs(p.z)) + extent > half;
      ring.material.color.set(
        invalid ? 0xff6358 : building ? 0x7fffd9 : 0xffffff,
      );
      if (stroke && !building) {
        const d = Math.hypot(stroke.last.x - p.x, stroke.last.z - p.z),
          step =
            mode === "Prefabs" && tool !== "Erase"
              ? settings.Spacing
              : tool === "Waterfall"
                ? 1
                : Math.min(1, radius() * 0.22);
        if (d >= step) {
          const n = Math.floor(d / step);
          for (let i = 1; i <= n; i++)
            paint(stroke.last.clone().lerp(p, (i * step) / d));
          stroke.last.lerp(p, (n * step) / d);
          refresh();
        }
      }
      const attr = ring.geometry.attributes.position;
      for (let i = 0; i < attr.count; i++) {
        const a = (i * 2 * Math.PI) / attr.count,
          r = building
            ? (radius() /
                Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)))) *
              (i === 20 ? 0.8 : 1)
            : radius(),
          theta = a - rotation,
          x = p.x + r * Math.cos(theta),
          z = p.z + r * Math.sin(theta);
        attr.setXYZ(i, x, Math.max(0.1, sample(w, x, z) + 0.18), z);
      }
      attr.needsUpdate = true;
    }
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (
          e.button !== 0 ||
          busy ||
          stroke ||
          controls.mouseButtons.LEFT !== null
        )
          return;
        const p = point(e);
        if (!p) return;
        e.stopImmediatePropagation();
        canvas.focus({ preventScroll: true });
        canvas.setPointerCapture(e.pointerId);
        if (mode !== "Build" || tool === "Erase") checkpoint();
        stroke = { id: e.pointerId, last: p, height: p.y };
        paint(p);
        refresh();
        move(e);
      },
      true,
    );
    canvas.onpointermove = move;
    canvas.onpointerleave = () => (ring.visible = false);
    canvas.onlostpointercapture =
      canvas.onpointerup =
      canvas.onpointercancel =
        (e) => {
          if (e.pointerId !== stroke?.id) return;
          if (stroke.flow?.points.length < 2) {
            w.falls.pop();
            message("Drag to draw a water path");
          }
          stroke = null;
        };
    $("#home").onclick = () => view.home();
    for (const [id, f] of [
      ["in", 0.78],
      ["out", 1.27],
    ])
      $("#" + id).onclick = () => {
        camera.position
          .sub(controls.target)
          .multiplyScalar(f)
          .add(controls.target);
        controls.update();
      };
    $("#full").onclick = () =>
      document.fullscreenElement
        ? document.exitFullscreen()
        : this.requestFullscreen().catch(() =>
            message("Fullscreen unavailable"),
          );
    const dialog = $("#maps");
    $("#new").onclick = () => {
      dialog.returnValue = "";
      $("#seed").value = Math.floor(Math.random() * 1000000);
      dialog.showModal();
    };
    dialog.onclose = () => {
      if (
        ["flat", "island", ...Object.keys(regions)].includes(dialog.returnValue)
      )
        run(() =>
          replace(
            make(
              +$("#seed").value,
              Object.hasOwn(regions, dialog.returnValue)
                ? dialog.returnValue
                : dialog.returnValue === "flat",
            ),
          ),
        );
    };
    async function run(fn) {
      if (busy || stroke) return message("Finish the current operation first");
      busy = true;
      try {
        await fn();
      } catch (e) {
        message(e.message);
      } finally {
        busy = false;
      }
    }
    async function replace(next) {
      const nextLib = await models(validate(next).assets, next.assetIds);
      if (disposed) return;
      w = next;
      lib = nextLib;
      past.length = future.length = 0;
      select("Sculpt");
      view.home(w.camera);
      refresh();
    }
    function serialize() {
      const pose = [
        ...camera.position.toArray(),
        ...controls.target.toArray(),
      ].map((x) => +x.toFixed(5));
      return JSON.stringify(validate({ ...w, camera: pose }));
    }
    $("#save").onclick = () => run(() => save(serialize(), "world.json"));
    $("#export").onclick = () =>
      run(() => save(project(serialize(), view), "world-three.zip"));
    $("#pbr").onclick = () => $("#package").showModal();
    $("#cancel-pack").onclick = () => $("#package").close();
    $("#bake").onclick = () =>
      run(async () => {
        $("#package").close();
        message("Baking terrain and assembling the scene…");
        await new Promise((resolve) => requestAnimationFrame(resolve));
        save(await bake(view, true, +$("#pixels").value), "world-pbr.zip");
        message("PBR package ready");
      });
    $("#mesh").onclick = () =>
      run(async () => {
        save(await bake(view), "terrain.glb");
      });
    library($, scope.signal, (item) =>
      run(async () => {
        const i = w.assetIds?.indexOf(item.id) ?? -1;
        if (i >= 0) return select("Prefabs", "Model " + (i + 1));
        message("Loading " + item.name + "…");
        await add(await downloadAsset(item, scope.signal), item.id);
      }),
    );
    async function add(file, id = "") {
      if (
        w.assets.length >= 12 ||
        file.size + w.assets.reduce((s, v) => s + v.length * 0.75, 0) > maxBytes
      )
        throw Error("Limit: 12 models, 32 MB total");
      const data = await new Promise((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(r.result);
        r.onerror = () => no(r.error);
        r.readAsDataURL(file.slice(0, file.size, "model/gltf-binary"));
      });
      const item = (await models([data], [id]))["Model 1"];
      w.assetIds ??= w.assets.map(() => "");
      w.assetIds.push(id);
      for (const state of [...past, ...future]) state.assetIds = w.assetIds;
      const key = "Model " + w.assets.push(data);
      lib[key] = item;
      if (id) {
        settings.Size = 1;
        settings.Spacing = 6;
        $("#fit").checked = true;
      }
      select("Prefabs", key);
      message((id || key) + " ready to paint");
    }
    const file = $("#file");
    for (const [id, ext] of [
      ["open", ".json"],
      ["import", ".glb"],
    ])
      $("#" + id).onclick = () => {
        file.value = "";
        file.accept = ext;
        file.click();
      };
    file.onchange = () =>
      run(async () => {
        const f = file.files[0];
        if (!f) return;
        if (file.accept === ".glb") return add(f);
        if (f.size > 48000000) throw Error("Project exceeds 48 MB");
        if (confirm("Replace current world with this file?"))
          await replace(JSON.parse(await f.text()));
      });
    if (channel)
      channel.onmessage = (e) => {
        if (
          e.data instanceof Blob &&
          confirm("Add the generated GLB to this world?")
        )
          run(() => add(e.data));
      };
    select(mode);
    refresh();
  }
}
if (!customElements.get("world-editor"))
  customElements.define("world-editor", Editor);
