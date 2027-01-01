import { N, half, types, palette } from "./world.js";
import { regions } from "./landscape.js";
import { styles } from "./buildings.js";
export const maxBytes = 32000000;
export function validate(w) {
  const coord = (x) => Number.isFinite(x) && Math.abs(x) <= half;
  const array = (v, n) => Array.isArray(v) && v.length <= n;
  const count = (N + 1) ** 2;
  const keys = new Set(types);
  if (
    !array(w.assets, 12) ||
    (w.assetIds !== undefined &&
      (!array(w.assetIds, 12) ||
        w.assetIds.length !== w.assets.length ||
        !w.assetIds.every(
          (id) => typeof id === "string" && /^[a-z0-9-]{0,64}$/.test(id),
        ))) ||
    !w.assets.every(
      (x) =>
        typeof x === "string" && x.startsWith("data:model/gltf-binary;base64,"),
    ) ||
    w.assets.reduce((total, x) => total + x.length, 0) >
      (maxBytes * 4) / 3 + 512
  )
    throw Error("Invalid asset library");
  w.assets.forEach((_, i) => keys.add("Model " + (i + 1)));
  if (
    w.version !== 1 ||
    (w.style !== undefined &&
      (typeof w.style !== "string" || !Object.hasOwn(styles, w.style))) ||
    (w.gardens !== undefined && typeof w.gardens !== "boolean") ||
    (w.cozy !== undefined && typeof w.cozy !== "boolean") ||
    (w.region !== undefined &&
      (typeof w.region !== "string" || !Object.hasOwn(regions, w.region))) ||
    (w.snowLine !== undefined &&
      (!Number.isFinite(w.snowLine) || w.snowLine < 4 || w.snowLine > 40)) ||
    (w.camera !== undefined &&
      (!array(w.camera, 6) ||
        w.camera.length !== 6 ||
        !w.camera.every((x) => Number.isFinite(x) && Math.abs(x) <= 100000))) ||
    !Number.isSafeInteger(w.seed) ||
    !array(w.h, count) ||
    w.h.length !== count ||
    !w.h.every((x) => Number.isFinite(x) && x >= -15 && x <= 40) ||
    !array(w.paint, count) ||
    w.paint.length !== count ||
    !w.paint.every(
      (x) => x === null || (typeof x === "string" && Object.hasOwn(palette, x)),
    ) ||
    !array(w.props, 2000) ||
    !w.props.every(
      (p) =>
        keys.has(p.type) &&
        coord(p.x) &&
        coord(p.z) &&
        Number.isFinite(p.angle) &&
        Number.isFinite(p.size) &&
        p.size > 0 &&
        p.size <= 5,
    ) ||
    !array(w.falls, 64) ||
    !w.falls.every(
      (f) =>
        Number.isFinite(f.width) &&
        f.width > 0 &&
        f.width <= 15 &&
        array(f.points, 512) &&
        f.points.length >= 2 &&
        f.points.every((p) => array(p, 2) && p.length === 2 && p.every(coord)),
    )
  )
    throw Error("Invalid world file");
  return w;
}
