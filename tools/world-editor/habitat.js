import * as T from "./vendor.js";

// A single instanced clump, rooted slightly below the sampled ground.
export function tuft() {
  const p = [],
    colors = [];
  for (let i = 0; i < 17; i++) {
    const a = i * 2.4,
      x = Math.sin(a),
      z = Math.cos(a),
      d = 0.09 + 0.018 * i,
      h = 0.61 - 0.021 * i + 0.07 * Math.cos(i * 13);
    p.push(
      x * d - z * 0.075,
      -0.09,
      z * d + x * 0.075,
      x * d + z * 0.075,
      -0.09,
      z * d - x * 0.075,
      x * d * 1.62,
      h,
      z * d * 1.62,
    );
    colors.push(
      0.045,
      0.16,
      0.048,
      0.058,
      0.21,
      0.051,
      0.38 + 0.12 * Math.sin(i),
      0.67,
      0.11,
    );
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const group = new T.Group();
  group.add(
    new T.Mesh(
      g,
      new T.MeshStandardMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        roughness: 1,
      }),
    ),
  );
  return group;
}

const widths = {
  House: [2, 1.8],
  Manor: [2, 1.8],
  Market: [2, 1.8],
  Keep: [3.9, 3.25],
  Tower: [1.55, 1.55],
  Wall: [3, 0.65],
};
function dims(p, lib) {
  const pair = widths[p.type] || lib[p.type]?.userData.pad;
  return pair?.map((x) => x * p.size);
}

export function fringe(w, lib, sample, random) {
  if (w.gardens === false) return [];
  const plants = [],
    stride = Math.sqrt(w.h.length),
    half = (stride - 1) / 2;
  for (const p of w.props) {
    const pair = dims(p, lib);
    if (!pair) continue;
    const [a, b] = pair,
      c = Math.cos(p.angle),
      s = Math.sin(p.angle),
      roll = random(w.seed ^ Math.round(p.x * 91) ^ Math.round(p.z * 997));
    for (let i = 0; i < 14; i++) {
      // Leave doors on the positive local Z side clear.
      const side = i % 3,
        u =
          side === 0
            ? (roll() * 2 - 1) * a
            : (side === 1 ? 1 : -1) * (a + 0.14 + roll() * 0.28);
      const v = side === 0 ? -b - 0.14 - roll() * 0.28 : (roll() * 2 - 1) * b;
      const x = p.x + c * u + s * v,
        z = p.z + c * v - s * u;
      if (Math.max(Math.abs(x), Math.abs(z)) >= half) continue;
      const index = Math.round(x + half) + Math.round(z + half) * stride;
      const y = sample(w, x, z);
      if (
        ["Stone", "Snow", "Sand", "Clay", "Paving"].includes(w.paint[index]) ||
        y < 0.45 ||
        y > (w.snowLine ?? 21) ||
        Math.abs(y - sample(w, x + 0.28, z + 0.22)) > 0.38
      )
        continue;
      plants.push({ x, z, angle: roll() * 6.28, size: 0.55 + roll() * 0.78 });
      if (plants.length === 1800) return plants;
    }
  }
  return plants;
}

// Prefer open, gently sloping sites near the settlement. Reserve a circular
// clearance around each rotated footprint before committing any earthworks.
export function sites(w, lib, type, size, angle, sample, random) {
  const stride = Math.sqrt(w.h.length),
    half = (stride - 1) / 2;
  const radius = Math.hypot(...dims({ type, size }, lib)),
    margin = radius + 2;
  if (margin >= half) return [];
  const occupied = w.props.map((p) => ({
    ...p,
    r: Math.hypot(...(dims(p, lib) ?? [p.size * 1.35])),
  }));
  const roll = random(w.seed ^ w.props.length),
    candidates = [];
  for (let i = 0; i < 540; i++) {
    const x = (roll() * 2 - 1) * (half - margin),
      z = (roll() * 2 - 1) * (half - margin);
    const y = sample(w, x, z);
    if (y < 1.35 || y >= (w.snowLine ?? 21)) continue;
    let slope = 0,
      blocked = false;
    for (let j = 0; j < 9; j++) {
      const u = x + (j ? radius * Math.cos((j * Math.PI) / 4) : 0),
        v = z + (j ? radius * Math.sin((j * Math.PI) / 4) : 0);
      const h = sample(w, u, v);
      if (
        h < 1 ||
        w.paint[Math.round(u + half) + stride * Math.round(v + half)] ===
          "Paving"
      ) {
        blocked = true;
        break;
      }
      slope = Math.max(slope, Math.abs(h - y));
    }
    if (blocked || slope > Math.min(1.5, 0.45 + radius * 0.24)) continue;
    if (
      occupied.some(
        (p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + margin) ** 2,
      )
    )
      continue;
    if (
      w.falls.some((f) =>
        f.points.some(
          ([u, v]) =>
            (u - x) ** 2 + (v - z) ** 2 < (margin + f.width * 0.5) ** 2,
        ),
      )
    )
      continue;
    candidates.push({ x, z, score: slope + Math.hypot(x, z) * 0.012 });
  }
  const placed = [];
  for (const { x, z } of candidates.sort((a, b) => a.score - b.score)) {
    if (placed.length >= 6 || w.props.length + placed.length >= 2000) break;
    if (placed.every((p) => Math.hypot(p.x - x, p.z - z) > 2 * margin))
      placed.push({ x, z, type, size, angle });
  }
  return placed;
}

// Imported assets are normalized before sampling the horizontal footprint.
export function fitPad(w, p, lib, sample) {
  const pair = dims(p, lib);
  if (!pair) return;
  const [a, b] = pair,
    stride = Math.sqrt(w.h.length),
    half = (stride - 1) / 2;
  const c = Math.cos(p.angle),
    s = Math.sin(p.angle),
    y = Math.max(0.4, sample(w, p.x, p.z)),
    r = Math.ceil(Math.hypot(a, b) + 3);
  for (
    let j = Math.max(0, Math.floor(p.z + half - r));
    j <= Math.min(stride - 1, p.z + half + r);
    j++
  )
    for (
      let i = Math.max(0, Math.floor(p.x + half - r));
      i <= Math.min(stride - 1, p.x + half + r);
      i++
    ) {
      const x = i - half - p.x,
        z = j - half - p.z;
      const d = Math.max(
        Math.abs(x * c - z * s) - a,
        Math.abs(x * s + z * c) - b,
      );
      const t = Math.min(1, Math.max(0, 1 - d / 2));
      const k = j * stride + i;
      w.h[k] += (y - w.h[k]) * t * t * (3 - 2 * t);
    }
  w.props = w.props.filter((o) => {
    const x = o.x - p.x,
      z = o.z - p.z;
    return Math.abs(x * c - z * s) > a || Math.abs(x * s + z * c) > b;
  });
}
