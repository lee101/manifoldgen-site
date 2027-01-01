export const regions = {
  citadel: "Crown City",
  alpine: "Glacier valley",
  caldera: "Sunken caldera",
  desert: "Amber dunes",
};

const { sin, cos, abs, hypot, floor, max, min } = Math;
const clamp = (v, a = 0, b = 1) => max(a, min(b, v));
function smooth(v) {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
}

export function noise(x, z, seed) {
  const a = floor(x),
    b = floor(z);
  const u = smooth(x - a),
    v = smooth(z - b);
  function at(i, j) {
    let n =
      Math.imul(i, 374761393) +
      Math.imul(j, 668265263) +
      Math.imul(seed, 982451653);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1;
  }
  return (
    (at(a, b) * (1 - u) + at(a + 1, b) * u) * (1 - v) +
    (at(a, b + 1) * (1 - u) + at(a + 1, b + 1) * u) * v
  );
}

export function generate(w, half, rand, sample, kind) {
  const seed = w.seed,
    phase = rand() * 6.28;
  const river = (z) => 3 + 6 * sin(z * 0.13 + phase) + 2 * cos(z * 0.28);
  const peaks = [
    [-26, -22, 36],
    [0, -36, 35],
    [24, -20, 29],
    [-41, 4, 23],
    [34, 10, 17],
  ];
  for (const p of peaks) {
    p[0] += rand() * 10 - 5;
    p[1] += rand() * 10 - 5;
  }
  for (let z = -half; z <= half; z++)
    for (let x = -half; x <= half; x++) {
      const a = noise(x / 21, z / 21, seed),
        b = noise(x / 8, z / 8, seed + 1),
        c = noise(x / 3, z / 3, seed + 2);
      const d = hypot(x, z * 1.06) + a * 7 + b * 2;
      let h,
        paint = null;
      if (kind === "citadel") {
        const ridge = max(
          0,
          ...peaks.map(
            ([u, v, height]) =>
              height - hypot(x - u + 5 * a, z - v + 2 * b + 23) * 1.3,
          ),
        );
        h = 4.5 + 2 * a + b + 0.38 * c;
        const path = abs(x - 8 * smooth((z - 29) / 18));
        if (z >= 0) {
          h +=
            (4.5 - min(3, max(0, z - 26) * 0.12) - h) * smooth((6 - path) / 4);
          if (path < 2 && z < 54) paint = "Paving";
        }
        const crags = max(0, ridge - 4 * abs(b) - 2 * abs(c) + 3 * a);
        h = clamp(
          min(h, (64 - d) * 0.56) +
            crags * smooth((-z - 24) / 13) * smooth((79 - d) / 15),
          -8,
          39,
        );
      } else if (kind === "caldera") {
        const ring = 1 - abs(d - 37) / 21;
        const gap = smooth((abs(x + 10 + 6 * sin(0.09 * z)) - 3) / 16);
        h =
          -5 +
          max(0, ring) * (23 + 8 * a + 3 * b) * (z > 0 ? gap : 1) +
          b +
          0.5 * c;
        if (h > 7 && a > 0.12) paint = "Clay";
      } else if (kind === "desert") {
        const f =
          0.42 * (0.84 * x + 0.54 * z) + a * 2 + b * 0.48 + sin(z * 0.13);
        const crescent = sin(f) - 0.35 * sin(2 * f);
        const mesa =
          13 * smooth((a + 0.4 * b - 0.14) * 2.8) * smooth((8 - z) / 25);
        h =
          5 +
          2.4 * crescent +
          0.15 * c +
          mesa -
          12 * smooth((16 - hypot(x + 9, z - 9) + a * 3) / 9);
        paint = mesa > 3 ? (mesa > 10 ? "Clay" : "Stone") : "Sand";
      } else {
        const ridge = max(
          0,
          ...peaks.map(
            ([u, v, height]) =>
              height - hypot(x - u + 5 * a, z - v + 2 * b) * 1.06,
          ),
        );
        h =
          4 +
          ridge +
          2 * a +
          1.6 * b +
          0.46 * c -
          smooth(ridge / 7) * (4 * abs(a) + 2 * abs(b));
        const channel = abs(x - river(z));
        const grade = 2 + 17 * smooth((-z - 6) / 23) - 3 * smooth((z - 1) / 18);
        h +=
          (grade + 0.18 * channel * channel - h) *
          smooth((7 - channel) / 5) *
          smooth((z + 35) / 9);
        h = min(h, -3 + 0.052 * ((x - 3) ** 2 + (z - 22) ** 2) + b * 0.75);
      }
      w.h.push(kind === "citadel" ? h : clamp(min(h, (62 - d) * 0.58), -9, 40));
      w.paint.push(paint);
    }
  if (kind === "alpine") {
    w.falls.push({
      width: 3.8,
      points: Array.from({ length: 45 }, (_, i) => [river(i - 26), i - 26]),
    });
  }
  for (let i = 0; i < 1650; i++) {
    const x = rand() * 122 - 61,
      z = rand() * 114 - 57,
      y = sample(w, x, z);
    if (y < 0.4 || y > 19 || abs(y - sample(w, x + 0.8, z + 0.8)) > 1.4)
      continue;
    if (kind === "alpine" && abs(x - river(z)) < 4) continue;
    if (
      kind === "citadel" &&
      (max(abs(x), abs(z)) < 28 ||
        (z > 0 && abs(x - 8 * smooth((z - 29) / 18)) < 3.4) ||
        rand() < 0.37)
    )
      continue;
    if (kind === "desert" && (y < 10 || rand() > 0.23)) continue;
    const rock = y < 1.8 || kind === "desert" || rand() < 0.16;
    if (!rock && noise(x / 14, z / 14, seed + 12) < -0.18) continue;
    w.props.push({
      x,
      z,
      type: rock
        ? "Boulder"
        : kind === "caldera" && rand() < 0.23
          ? "Blossom"
          : "Fir",
      size: 0.42 + rand() * 0.82,
      angle: rand() * 6.28,
    });
  }
  return w;
}

// One conservative thermal relaxation pass, moving debris downhill.
export function weather(w) {
  const n = Math.sqrt(w.h.length),
    delta = new Float64Array(w.h.length);
  for (let i = 0; i < w.h.length; i++) {
    for (const j of [i + n, i + 1]) {
      if (j >= w.h.length || (j === i + 1 && j % n === 0)) continue;
      const slope = w.h[i] - w.h[j];
      const change = Math.sign(slope) * max(0, abs(slope) - 0.58) * 0.18;
      delta[i] -= change;
      delta[j] += change;
    }
  }
  w.h = w.h.map((v, i) => clamp(v + delta[i], -15, 40));
}
