import { buildings } from "./buildings.js";

export const plans = ["City", "Castle", ...buildings];
export function footprint(tool, blocks) {
  if (tool === "City") return blocks * 6 + 2;
  if (tool === "Castle") return 8;
  if (tool === "Lantern") return 0.65;
  return tool === "Keep" ? 4.5 : tool === "Tower" ? 2 : 3;
}

// Plan in street coordinates, then rotate both the lots and their foundations.
export function settle(
  w,
  x,
  z,
  tool,
  blocks,
  angle,
  sample,
  random,
  checkpoint,
) {
  const n = tool === "City" ? blocks : tool === "Castle" ? 1 : 0;
  const radius = footprint(tool, blocks),
    half = (Math.sqrt(w.h.length) - 1) / 2;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const extent = radius * (Math.abs(c) + Math.abs(s));
  if (Math.max(Math.abs(x), Math.abs(z)) + extent > half)
    return "Move the footprint inside the map";
  const roll = random(w.seed ^ Math.round(x * 127) ^ Math.round(z * 1321));
  const pieces = [];
  function place(type, u, v, turn = 0, size = 1) {
    pieces.push({
      type,
      x: x + u * c + v * s,
      z: z + v * c - u * s,
      angle: angle + turn,
      size,
    });
  }
  const heading = Math.PI / 2;
  if (!n) place(tool, 0, 0);
  else {
    const r = n * 6;
    for (const side of [-1, 1]) {
      for (let i = -n; i < n; i++) {
        const a = (i + 0.5) * 6;
        place("Wall", side * r, a, heading);
        if (side === -1 || Math.abs(a) > 3) place("Wall", a, side * r);
      }
      for (const end of [-1, 1])
        place("Tower", side * (n === 1 && end === 1 ? 4.65 : r), end * r);
      if (n > 1)
        for (const offset of [-1, 1]) {
          place("Tower", side * r, offset * 6);
          place("Tower", side * (offset === 1 ? 4.65 : 6), offset * r);
        }
    }
    place("Gate", 0, r);
    place("Keep", 0, n === 1 ? -0.65 : 12 - r);
    if (n > 1) {
      place("Fountain", 0, 6);
      for (const side of [-1, 1]) {
        for (let j = 3; j < r; j += 6) place("Lantern", side * 2.27, j);
        place("Blossom", side * 6, 12 - r, 0, 1.15);
        place("Fir", side * 6, 6 - r, 0, 1.25);
      }
      for (let i = 1 - n; i < n; i++)
        for (let j = 1 - n; j < n; j++) {
          if (!i || !j || (Math.abs(i) <= 1 && j <= 3 - n)) continue;
          const lot = roll(),
            type =
              lot < 0.14
                ? "Blossom"
                : lot < 0.28
                  ? "Market"
                  : lot < 0.6
                    ? "Manor"
                    : "House";
          place(
            type,
            i * 6,
            j * 6,
            Math.abs(i) === 1 ? -Math.sign(i) * heading : j > 0 ? Math.PI : 0,
            0.82 + roll() * 0.16,
          );
        }
    }
  }
  const dist = (u, v) =>
    Math.max(Math.abs(u * c - v * s), Math.abs(u * s + v * c));
  const remaining = w.props.filter((p) => dist(p.x - x, p.z - z) > radius);
  if (remaining.length + pieces.length > 2000) return "Object limit reached";
  checkpoint?.();
  const y = Math.max(1.25, sample(w, x, z));
  const buffer = n ? 5 : 1.5;
  for (let b = -half, k = 0; b <= half; b++)
    for (let a = -half; a <= half; a++, k++) {
      const u = a - x,
        v = b - z,
        d = dist(u, v);
      if (d >= radius + buffer) continue;
      const t = Math.min(1, (radius + buffer - d) / buffer);
      w.h[k] += (y - w.h[k]) * t * t * (3 - 2 * t);
      if (d <= radius) {
        const localX = Math.abs(u * c - v * s),
          localZ = u * s + v * c;
        const lane = Math.min(localX, Math.abs(localZ));
        w.paint[k] =
          n && d > n * 6 + 0.5 && !(localZ > 0 && localX < 2)
            ? "Grass"
            : n > 1 && lane > 1.85 && !(localX < 5 && localZ < 0)
              ? "Grass"
              : "Paving";
      }
    }
  w.props = remaining.concat(pieces);
}
