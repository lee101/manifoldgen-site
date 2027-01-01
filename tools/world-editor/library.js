import { styles } from "./buildings.js";

const base = "https://netwrckstatic.netwrck.com/static/world-editor/atlas-v1/";
const limit = 8000000;
export function catalog(rows) {
  if (!Array.isArray(rows) || rows.length > 10000)
    throw Error("Invalid library");
  const ids = new Set();
  for (const item of rows) {
    if (
      !item ||
      typeof item.id !== "string" ||
      typeof item.style !== "string" ||
      typeof item.category !== "string" ||
      typeof item.thumb !== "string" ||
      typeof item.sha256 !== "string" ||
      !Object.hasOwn(styles, item.style) ||
      !/^[-a-z0-9]{1,64}$/.test(item.id) ||
      ids.has(item.id) ||
      typeof item.name !== "string" ||
      item.name.length > 80 ||
      !/^[-a-z]{1,30}$/.test(item.category) ||
      !Number.isInteger(item.bytes) ||
      item.bytes < 20 ||
      item.bytes > limit ||
      !/^[a-f0-9]{64}$/.test(item.sha256) ||
      item.glb !== "models/" + item.sha256 + ".glb" ||
      !/^thumbs\/[a-f0-9]{64}\.webp$/.test(item.thumb)
    )
      throw Error("Invalid library entry");
    ids.add(item.id);
  }
  return rows;
}
async function get(path, signal) {
  const response = await fetch(base + path, {
    signal,
    credentials: "omit",
    redirect: "error",
  });
  if (!response.ok)
    throw Error("Library unavailable. Retry or import a local GLB.");
  return response;
}
export async function downloadAsset(item, signal) {
  const response = await get(item.glb, signal);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== item.bytes) throw Error("Incorrect mesh size");
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  if (
    Array.from(new Uint8Array(hash), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("") !== item.sha256
  )
    throw Error("Mesh checksum failed");
  return new Blob([bytes], { type: "model/gltf-binary" });
}

export const libraryUI = `<dialog id="shelf">
 <div class="shelfHead"><h2>Prefab library</h2><button id="dismiss">Close</button></div>
 <div class="filters"><input id="query" type="search" placeholder="Find a prefab" aria-label="Search prefabs">
 <select id="genre" aria-label="Architecture filter"><option value="">All styles</option></select>
 <select id="category" aria-label="Category"><option value="">All types</option></select></div>
 <p id="result" role="status"></p><div id="cards"></div>
 <div class="pages"><button id="prev">Previous</button><button id="next">Next</button></div>
</dialog>`;
export function library($, signal, choose) {
  const panel = $("#shelf"),
    genre = $("#genre"),
    category = $("#category"),
    search = $("#query"),
    cards = $("#cards"),
    status = $("#result");
  let all,
    offset = 0;
  const count = 12;
  for (const [id, label] of Object.entries(styles))
    genre.add(new Option(label, id));
  function show() {
    if (!all) return;
    const q = search.value.trim().toLowerCase();
    const items = all.filter(
      (m) =>
        (!genre.value || m.style === genre.value) &&
        (!category.value || category.value === m.category) &&
        [m.name, m.category, styles[m.style]]
          .join(" ")
          .toLowerCase()
          .includes(q),
    );
    cards.replaceChildren();
    status.textContent = items.length
      ? offset +
        1 +
        "–" +
        Math.min(offset + count, items.length) +
        " of " +
        items.length +
        " · Choose a mesh to paint"
      : "No matches. Try another style or name.";
    for (const m of items.slice(offset, offset + count)) {
      const button = document.createElement("button"),
        im = new Image(),
        name = document.createElement("span"),
        info = document.createElement("span");
      im.src = base + m.thumb;
      im.alt = "";
      im.loading = "lazy";
      im.width = 128;
      im.height = 128;
      name.textContent = m.name;
      info.textContent = m.category + " · " + Math.ceil(m.bytes / 1024) + " KB";
      button.append(im, name, info);
      button.onclick = () => {
        panel.close();
        choose(m);
      };
      cards.append(button);
    }
    $("#prev").disabled = offset === 0;
    $("#next").disabled = offset + count >= items.length;
  }
  for (const control of [search, genre, category])
    control.oninput = () => {
      offset = 0;
      show();
    };
  $("#dismiss").onclick = () => panel.close();
  $("#prev").onclick = () => {
    offset -= count;
    show();
  };
  $("#next").onclick = () => {
    offset += count;
    show();
  };
  $("#browse").onclick = async () => {
    panel.showModal();
    if (!all) {
      status.textContent = "Loading library…";
      try {
        const data = catalog(await (await get("index.json", signal)).json());
        if (!all) {
          all = data;
          for (const value of [...new Set(all.map((x) => x.category))].sort())
            category.add(new Option(value, value));
        }
      } catch (e) {
        status.textContent = e.message;
        return;
      }
    }
    show();
  };
}

export function studioLink(subject, style) {
  const look = {
    classic: "ivory stone and slate roofs, crimson pennants",
    coast: "white stucco and cobalt domes, turquoise shutters",
    alpine: "carved fir beams and steep shingle roofs",
    jade: "swept jade tile roofs and vermilion lacquer",
  };
  const name =
    subject.trim().replaceAll("%", "").slice(0, 90) || "village cottage";
  return (
    "https://simplexgen.com/?prompt=" +
    encodeURIComponent(
      "One isolated " +
        name +
        ", stylized low-poly game prop, " +
        look[style] +
        ". Front three-quarter view, visible base, complete silhouette, centered, generous margin, even diffuse light, pure white background. No ground plane, text, people, shadows or other objects.",
    )
  );
}
