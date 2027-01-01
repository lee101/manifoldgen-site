import * as T from "./vendor.js";

// Traverse cells in ray order, testing the same front faces as PlaneGeometry.
export function gridPicker(geometry, n) {
  const half = n / 2,
    stride = n + 1,
    positions = geometry.attributes.position;
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3(),
    d = new T.Vector3();
  return function pick(ray) {
    const { origin: o, direction: v } = ray;
    let start = 0,
      end = Infinity;
    for (const axis of ["x", "z"]) {
      if (!v[axis]) {
        if (Math.abs(o[axis]) > half) return;
        continue;
      }
      const u = (-half - o[axis]) / v[axis],
        w = (half - o[axis]) / v[axis];
      start = Math.max(start, Math.min(u, w));
      end = Math.min(end, Math.max(u, w));
    }
    if (end < start) return;
    const cell = (x) => Math.min(n - 1, Math.max(0, Math.floor(x + half)));
    let x = cell(o.x + v.x * start),
      z = cell(o.z + v.z * start);
    const sx = Math.sign(v.x),
      sz = Math.sign(v.z);
    const dx = Math.abs(1 / v.x),
      dz = Math.abs(1 / v.z);
    let tx = sx ? (x + (sx > 0 ? 1 : 0) - half - o.x) / v.x : Infinity;
    let tz = sz ? (z + (sz > 0 ? 1 : 0) - half - o.z) / v.z : Infinity;
    const hit = new T.Vector3(),
      other = new T.Vector3();
    while (x >= 0 && x < n && z >= 0 && z < n) {
      const i = z * stride + x;
      a.fromBufferAttribute(positions, i);
      b.fromBufferAttribute(positions, i + stride);
      c.fromBufferAttribute(positions, i + stride + 1);
      d.fromBufferAttribute(positions, i + 1);
      const first = ray.intersectTriangle(a, b, d, true, hit);
      const second = ray.intersectTriangle(b, c, d, true, other);
      if (first || second) {
        if (!first) return other;
        if (!second) return hit;
        return o.distanceToSquared(hit) <= o.distanceToSquared(other)
          ? hit
          : other;
      }
      if ((!sx && !sz) || Math.min(tx, tz) > end) break;
      if (tx < tz) {
        x += sx;
        tx += dx;
      } else {
        z += sz;
        tz += dz;
      }
    }
  };
}

// Only normals within one cell of a changed vertex can change. Include every
// adjacent triangle, in index order, to preserve Three's area weighting.
export function gridNormals(g, n, left, top, right, bottom) {
  const { normal, position } = g.attributes,
    stride = n + 1;
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  const face = new T.Vector3(),
    edge = new T.Vector3(),
    sum = new T.Vector3();
  for (let z = top; z <= bottom; z++)
    for (let x = left; x <= right; x++) {
      const i = z * stride + x;
      sum.set(0, 0, 0);
      for (let j = Math.max(0, z - 1); j <= Math.min(n - 1, z); j++)
        for (let k = Math.max(0, x - 1); k <= Math.min(n - 1, x); k++) {
          const t = (j * n + k) * 6;
          for (let p = t; p < t + 6; p += 3) {
            const u = g.index.array[p],
              v = g.index.array[p + 1],
              w = g.index.array[p + 2];
            if (i !== u && i !== v && i !== w) continue;
            a.fromBufferAttribute(position, u);
            b.fromBufferAttribute(position, v);
            c.fromBufferAttribute(position, w);
            face.subVectors(c, b).cross(edge.subVectors(a, b));
            sum.set(
              Math.fround(sum.x + face.x),
              Math.fround(sum.y + face.y),
              Math.fround(sum.z + face.z),
            );
          }
        }
      sum.normalize();
      normal.setXYZ(i, sum.x, sum.y, sum.z);
    }
  normal.needsUpdate = true;
}

export function terrainCache(geometry, depth, n, palette, clamp) {
  const stride = n + 1,
    { position, normal, color } = geometry.attributes;
  const heights = new Float64Array(position.count).fill(NaN),
    paints = [];
  const tint = new Float64Array(position.count),
    snow = new Float64Array(position.count);
  const colors = Object.fromEntries(
    Object.entries(palette).map(([k, v]) => [k, new T.Color(v)]),
  );
  for (let i = 0; i < tint.length; i++) {
    const x = i % stride,
      z = Math.floor(i / stride);
    tint[i] =
      0.83 +
      0.095 * Math.sin(x * 0.42 + z * 0.61) +
      0.1 * Math.sin(x * 0.23 - z * 0.36) +
      0.065 * Math.sin(i * 2743);
    snow[i] = 2 * Math.sin(x * 0.38 + z * 0.31);
  }
  // The schema bounds elevations to [-15,40] m, even while sculpting.
  geometry.boundingSphere = new T.Sphere(
    new T.Vector3(),
    Math.hypot(n / 2, n / 2, 40),
  );
  let line;
  return function sync(w) {
    let l = n + 1,
      r = -1,
      t = n + 1,
      b = -1;
    const next = w.snowLine ?? 21;
    let pigment = next !== line;
    for (let i = 0; i < heights.length; i++) {
      const y = w.h[i];
      if (y !== heights[i]) {
        const x = i % stride,
          z = Math.floor(i / stride);
        l = Math.min(l, x);
        r = Math.max(r, x);
        t = Math.min(t, z);
        b = Math.max(b, z);
        heights[i] = y;
        position.setY(i, y);
        depth.image.data[i] = clamp(-y * 42, 0, 255);
      }
      if (paints[i] !== w.paint[i]) pigment = true;
    }
    const reshaped = r >= 0;
    if (reshaped) {
      l = Math.max(0, l - 1);
      r = Math.min(n, r + 1);
      t = Math.max(0, t - 1);
      b = Math.min(n, b + 1);
      depth.needsUpdate = position.needsUpdate = true;
      if ((r - l + 1) * (b - t + 1) > position.count / 3)
        geometry.computeVertexNormals();
      else gridNormals(geometry, n, l, t, r, b);
    }
    if (reshaped || pigment) {
      for (let z = pigment ? 0 : t; z <= (pigment ? n : b); z++)
        for (let x = pigment ? 0 : l; x <= (pigment ? n : r); x++) {
          const i = z * stride + x;
          if (!reshaped && line === next && paints[i] === w.paint[i]) continue;
          paints[i] = w.paint[i];
          const y = heights[i],
            slope = normal.getY(i);
          const k =
            paints[i] ||
            (y < 1.4
              ? "Sand"
              : y > next + snow[i] && slope > 0.4
                ? "Snow"
                : slope < 0.73
                  ? "Stone"
                  : y > 14
                    ? "Pine"
                    : "Grass");
          const c = colors[k],
            q = tint[i];
          color.setXYZ(i, c.r * q, c.g * q, c.b * q);
        }
      color.needsUpdate = true;
    }
    line = next;
    return { reshaped, pigment };
  };
}
