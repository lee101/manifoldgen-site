import { test } from "node:test";
import assert from "node:assert/strict";
import { make, sculpt, sample, half, N, models } from "./world.js";
import { validate } from "./schema.js";
import { cascade } from "./cascade.js";
import { regions, weather } from "./landscape.js";
import { settle } from "./settlement.js";
import { random } from "./world.js";
import { buildings } from "./buildings.js";
import { styles, architecture } from "./buildings.js";
import { fringe, fitPad, sites } from "./habitat.js";
import { catalog, studioLink, downloadAsset } from "./library.js";
import { finishTown, sunset } from "./evening.js";
import * as T from "./vendor.js";
import { gridPicker, terrainCache } from "./grid.js";
import { clamp, palette } from "./world.js";

function testGrid() {
  const w = make(417, "alpine");
  const g = new T.PlaneGeometry(N, N, N, N).rotateX(-Math.PI / 2);
  g.setAttribute(
    "color",
    new T.BufferAttribute(new Float32Array(w.h.length * 3), 3),
  );
  const depth = new T.DataTexture(
    new Uint8Array(w.h.length),
    N + 1,
    N + 1,
    T.RedFormat,
  );
  const update = terrainCache(g, depth, N, palette, clamp);
  update(w);
  return { w, g, depth, update };
}

test("grid brush matches Three triangle hits on peaks, grazing rays, vertical rays and misses", () => {
  const { g } = testGrid(),
    pick = gridPicker(g, N),
    surface = new T.Mesh(g),
    rand = random(63);
  const shots = [
    [
      [0, 60, 0],
      [0, 0, 0],
    ],
    [
      [80, 60, 80],
      [80, 0, 80],
    ],
    [
      [90, 6, 0],
      [91, 6, 0],
    ],
    [
      [0, -20, 0],
      [0, 10, 0],
    ],
    [
      [0, 8, 120],
      [0, 8, -5],
    ],
    [
      [40, 80, 0],
      [0, -1, 0],
    ],
  ];
  for (let i = 0; i < 70; i++)
    shots.push([
      [rand() * 280 - 140, rand() * 90, rand() * 280 - 140],
      [rand() * 160 - 80, 0, rand() * 160 - 80],
    ]);
  for (const [from, to] of shots) {
    const o = new T.Vector3(...from),
      ray = new T.Raycaster(o, new T.Vector3(...to).sub(o).normalize());
    const expected = ray.intersectObject(surface, false)[0]?.point,
      actual = pick(ray.ray);
    assert.ok(
      expected ? actual?.distanceTo(expected) < 1e-6 : !actual,
      JSON.stringify([from, to, expected, actual]),
    );
  }
});

test("local sculpt normals, paint, water depth and reset match a cold rebuild", () => {
  const { g, w, update, depth } = testGrid();
  const reference = testGrid();
  function compare() {
    const cold = terrainCache(reference.g, reference.depth, N, palette, clamp);
    cold(w);
    for (const key of ["position", "normal", "color"])
      assert.deepEqual(
        g.attributes[key].array,
        reference.g.attributes[key].array,
        key,
      );
    assert.deepEqual(depth.image.data, reference.depth.image.data);
  }
  const version = g.attributes.position.version;
  assert.deepEqual(update(w), { reshaped: false, pigment: false });
  sculpt(w, "Snow", 1, 2, 8, 1);
  update(w);
  assert.equal(g.attributes.position.version, version);
  compare();
  for (const [x, z] of [
    [0, 0],
    [half, -half],
    [-half, half],
    [0, -half],
    [-31.2, 42.3],
  ]) {
    sculpt(w, "Raise", x, z, 4, 0.4);
    update(w);
    compare();
  }
  w.snowLine = 10;
  update(w);
  compare();
  w.h.fill(-2);
  update(w);
  compare();
});

test("sunset is saved, legacy projects stay valid and city details survive style changes", () => {
  const town = make(417, "citadel");
  assert.equal(validate(JSON.parse(JSON.stringify(town))).cozy, true);
  assert.throws(() => validate({ ...town, cozy: 1 }));
  delete town.cozy;
  assert.equal(validate(town).cozy, undefined);
  const sky = sunset();
  assert.equal(sky.material.depthWrite, false);
  for (const style of Object.keys(styles)) {
    const library = architecture(style, true);
    for (const key of buildings) {
      const piece = library[key].children[0];
      assert.equal(piece.material.onBeforeCompile, finishTown);
      const { position, color } = piece.geometry.attributes;
      assert.ok(
        position.array.every(Number.isFinite) && color.count === position.count,
      );
    }
    assert.ok(
      library.House.children[0].geometry.index.count >
        architecture(style).House.children[0].geometry.index.count,
    );
  }
});

test("download rejects missing, truncated and altered prefab bytes", async (t) => {
  const data = new Uint8Array([103, 108, 84, 70]);
  const item = {
    glb: "models/test.glb",
    bytes: 4,
    sha256: Buffer.from(await crypto.subtle.digest("SHA-256", data)).toString(
      "hex",
    ),
  };
  const request = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(data),
  );
  assert.equal((await downloadAsset(item)).size, 4);
  await assert.rejects(downloadAsset({ ...item, bytes: 8 }), /size/);
  await assert.rejects(
    downloadAsset({ ...item, sha256: "0".repeat(64) }),
    /checksum/,
  );
  request.mock.mockImplementation(
    async () => new Response(null, { status: 404 }),
  );
  await assert.rejects(downloadAsset(item), /unavailable/);
});
test("catalog rejects coerced ids and malformed project asset metadata", () => {
  const sha256 = "a".repeat(64);
  const item = {
    id: "house",
    category: "props",
    name: "House",
    style: "classic",
    sha256,
    bytes: 64,
    glb: "models/" + sha256 + ".glb",
    thumb: "thumbs/" + sha256 + ".webp",
  };
  for (const key of ["category", "id", "style", "thumb", "sha256"])
    assert.throws(() => catalog([{ ...item, [key]: [item[key]] }]));
  const w = make(1, true);
  for (const assetIds of [["fake"], {}, null])
    assert.throws(() => validate({ ...w, assetIds }));
  assert.throws(() => validate({ ...w, gardens: "no" }));
});

test("all architectural styles change mesh silhouettes", () => {
  const kits = Object.keys(styles).map((style) => architecture(style));
  for (const name of buildings) {
    const shapes = kits.map(
      (kit) => kit[name].children[0].geometry.attributes.position.array,
    );
    assert.equal(new Set(shapes.map((g) => g.join(","))).size, 4, name);
    assert.ok(shapes.every((g) => g.every(Number.isFinite)));
  }
  assert.throws(() => validate({ ...make(1, true), style: "constructor" }));
});
test("fringe is repeatable and avoids water, snow and paving", () => {
  const w = make(2, true);
  w.props = [{ x: 0, z: 0, type: "House", size: 1, angle: 0 }];
  const grow = () => fringe(w, {}, sample, random);
  assert.equal(grow().length, 14);
  assert.deepEqual(grow(), grow());
  w.gardens = false;
  assert.deepEqual(grow(), []);
  w.gardens = true;
  for (const type of ["Snow", "Paving"]) {
    w.paint.fill(type);
    assert.deepEqual(grow(), []);
  }
  w.paint.fill(null);
  w.h.fill(-1);
  assert.deepEqual(grow(), []);
});
test("auto sites respect clearance, sea and graded pads", () => {
  const w = make(11, true),
    lib = { "Model 1": { userData: { pad: [2, 3] } } };
  const plan = () => sites(w, lib, "Model 1", 1, Math.PI / 2, sample, random);
  const lots = plan();
  assert.equal(lots.length, 6);
  assert.deepEqual(plan(), lots);
  for (const p of lots)
    assert.ok(
      lots.every((q) => p === q || Math.hypot(p.x - q.x, p.z - q.z) > 10),
    );
  w.h = w.h.map((_, i) => (i % (N + 1)) * 0.1);
  fitPad(
    w,
    { x: 0, z: 0, type: "Model 1", size: 1, angle: Math.PI / 2 },
    lib,
    sample,
  );
  assert.equal(sample(w, -3, 0), sample(w, 3, 0));
  assert.notEqual(sample(w, 6, 0), sample(w, 3, 0));
  w.h.fill(0);
  assert.deepEqual(plan(), []);
});
test("library restricts paths and SimplexGen link is only a prompt", () => {
  const sha256 = "a".repeat(64);
  const item = {
    id: "jade-house",
    name: "House",
    style: "jade",
    category: "architecture",
    bytes: 1024,
    sha256,
    glb: "models/" + sha256 + ".glb",
    thumb: "thumbs/" + sha256 + ".webp",
  };
  assert.deepEqual(catalog([item]), [item]);
  assert.throws(() => catalog([item, item]));
  assert.throws(() => catalog([{ ...item, thumb: "../private" }]));
  const link = new URL(studioLink("ink shop & lamp", "jade"));
  assert.equal(link.host, "simplexgen.com");
  assert.deepEqual([...link.searchParams.keys()], ["prompt"]);
  assert.match(
    link.searchParams.get("prompt"),
    /ink shop & lamp.*jade.*white background/,
  );
});

test("rotated city grades a single pad, preserves distant trees and faces the gate east", () => {
  const w = make(127, "alpine");
  const far = w.props.filter((p) => p.x > 36);
  const y = Math.max(1.25, sample(w, 0, 0));
  assert.equal(
    settle(w, 0, 0, "City", 5, Math.PI / 2, sample, random),
    undefined,
  );
  validate(w);
  const gate = w.props.find((p) => p.type === "Gate");
  assert.equal(gate.x, 30);
  assert.ok(Math.abs(gate.z) < 1e-6);
  assert.deepEqual(
    w.props.filter((p) => p.x > 36),
    far,
  );
  for (const p of w.props.filter((p) => buildings.includes(p.type)))
    assert.ok(Math.abs(sample(w, p.x, p.z) - y) < 1e-6);
});

test("failed placement does not overwrite the map or add history", () => {
  const w = make(55, true);
  const before = structuredClone(w);
  assert.match(
    settle(w, 60, 55, "City", 4, Math.PI / 4, sample, random, () =>
      assert.fail(),
    ),
    /inside/,
  );
  assert.deepEqual(w, before);
});

test("castle components are renderable and independently replaceable", async () => {
  const w = make(17, true);
  settle(w, 0, 0, "Castle", 4, 0, sample, random);
  assert.equal(w.props.filter((p) => p.type === "Tower").length, 4);
  settle(w, 0, 0, "Manor", 4, 0, sample, random);
  assert.ok(!w.props.some((p) => p.type === "Keep"));
  assert.ok(w.props.some((p) => p.type === "Gate"));
  const lib = await models([]);
  for (const name of buildings) {
    const g = lib[name].children[0].geometry;
    assert.ok(
      g.index.count > 0 && g.attributes.position.array.every(Number.isFinite),
    );
    assert.equal(g.attributes.color.count, g.attributes.position.count);
  }
});

for (const kind of Object.keys(regions)) {
  test(kind + " is deterministic, editable and conserves soil", () => {
    const w = make(417, kind);
    assert.deepEqual(validate(JSON.parse(JSON.stringify(w))), make(417, kind));
    assert.notDeepEqual(w.h, make(418, kind).h);
    const before = w.h.slice();
    const sum = (h) => h.reduce((a, b) => a + b, 0);
    weather(w);
    assert.notDeepEqual(w.h, before);
    assert.ok(Math.abs(sum(w.h) - sum(before)) < 1e-6);
    assert.throws(() => validate({ ...w, snowLine: Infinity }));
    assert.throws(() => validate({ ...w, region: "constructor" }));
  });
}

test("waterfalls generate spray on drops, stay above the tide and handle zero length paths", () => {
  const path = {
    width: 4,
    points: [
      [0, 0],
      [1, 0],
      [11, 0],
    ],
  };
  const cliff = (x) => (x < 2 ? 9 : -5);
  const vertices = cascade(path, cliff, 1);
  assert.ok(vertices.every((v) => v.every(Number.isFinite) && v[1] >= 1));
  assert.ok(vertices.some((v) => v[6] > 1));
  assert.ok(!cascade(path, () => 2, 1).some((v) => v[6] > 1));
  assert.deepEqual(
    cascade(
      {
        ...path,
        points: [
          [1, 2],
          [1, 2],
        ],
      },
      cliff,
      1,
    ),
    [],
  );
});

test("seeded world round trips and seed changes terrain", () => {
  const w = make(417);
  assert.deepEqual(validate(JSON.parse(JSON.stringify(w))), make(417));
  assert.notDeepEqual(w.h, make(123).h);
});
test("sculpt brushes respect falloff, height limits and grid edges", () => {
  const w = make(12, true);
  const edit = (name) => sculpt(w, name, 0, 0, 3, 1, 7);
  edit("Raise");
  assert.equal(sample(w, 0, 0), 3);
  assert.equal(sample(w, 3, 0), 2);
  edit("Smooth");
  assert.ok(sample(w, 0, 0) < 3);
  edit("Level");
  assert.equal(sample(w, 0, 0), 7);
  for (let i = 0; i < 70; i++) edit("Lower");
  assert.equal(sample(w, 0, 0), -15);
  w.h[N] = 30;
  sculpt(w, "Smooth", -half, -half + 1, 1, 1, 0);
  assert.equal(w.h[N + 1], 2);
  validate(w);
});
test("painting preserves heights, natural clears overrides", () => {
  const w = make(1, true),
    center = half * (N + 2);
  sculpt(w, "Clay", 0, 0, 5, 1);
  assert.equal(w.paint[center], "Clay");
  assert.equal(w.paint[center + 6], null);
  assert.equal(sample(w, 0, 0), 2);
  sculpt(w, "Natural", 0, 0, 5, 1);
  assert.equal(w.paint[center], null);
});
test("reject unbounded geometry and external assets", async () => {
  const w = make(417);
  for (const invalid of [
    { version: 2 },
    { h: [] },
    { paint: ["invalid"] },
    { props: [{}] },
    {
      falls: [
        {
          width: 2,
          points: [
            [0, 1],
            [0, 1000],
          ],
        },
      ],
    },
    { assets: ["https://example.org/model.glb"] },
  ])
    assert.throws(() => validate({ ...w, ...invalid }));
  await assert.rejects(models(["https://example.org/asset.glb"]));
});
