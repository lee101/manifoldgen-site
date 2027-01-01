import * as T from "./vendor.js";
import { finishTown } from "./evening.js";

export const buildings = [
  "Keep",
  "Tower",
  "Wall",
  "Gate",
  "House",
  "Manor",
  "Market",
  "Fountain",
  "Lantern",
];
export const styles = {
  classic: "Crown",
  coast: "Sun coast",
  jade: "Jade roofs",
  alpine: "Alpine timber",
};
const palettes = {
  classic: [
    "#f8e3bb",
    "#938c96",
    "#54526a",
    "#693c31",
    "#285379",
    "#25898f",
    "#ce4935",
  ],
  coast: [
    "#fffdf0",
    "#ebc794",
    "#b17450",
    "#217d99",
    "#2177cd",
    "#18b9bd",
    "#e97041",
  ],
  jade: [
    "#fff1d1",
    "#736169",
    "#382f3f",
    "#ae312a",
    "#145967",
    "#3d9d87",
    "#ec3823",
  ],
  alpine: [
    "#f2d3a8",
    "#82756e",
    "#3a3541",
    "#613524",
    "#344d63",
    "#66959e",
    "#b64133",
  ],
};

// Batch the architectural details into one vertex-coloured mesh per type.
// Both instancing and the static exporter reuse these geometries.
export function architecture(style = "classic", cozy = false) {
  const coast = style === "coast",
    jade = style === "jade",
    alpine = style === "alpine";
  const [limestone, stone, shadow, wood, slate, turquoise, red] =
    palettes[style];
  const dark = "#293044",
    gold = "#ffbd3b";
  const library = {},
    cube = new T.BoxGeometry(),
    drum = new T.CylinderGeometry(1, 1, 1, 12),
    cone = new T.ConeGeometry(1, 1, 12),
    hip = new T.CylinderGeometry(0.32, 1, 1, 4).rotateY(Math.PI / 4);
  // A shared, closed roof shell: the lower ring sweeps up at the corners
  // of tiled roofs, while chalets rise along the ridge instead.
  const shell = new T.BoxGeometry(2, 1, 2, 4, 1, 4);
  const roofPoints = shell.attributes.position;
  for (let i = 0; i < roofPoints.count; i++) {
    const x = roofPoints.getX(i),
      z = roofPoints.getZ(i),
      top = roofPoints.getY(i) > 0;
    if (jade) {
      const t = top ? 0.25 : 1;
      roofPoints.setXYZ(i, x * t, top ? 1 : 0.36 * x * x * z * z, z * t);
    } else roofPoints.setY(i, 1 - Math.abs(x) + (top ? 0.09 : 0));
  }
  const dome = new T.SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  const ridge = new T.BoxGeometry(2, 1, 2, 2, 1, 1);
  const ridgePoints = ridge.attributes.position;
  for (let i = 0; i < ridgePoints.count; i++) {
    ridgePoints.setY(
      i,
      ridgePoints.getY(i) > 0 ? 1.05 - Math.abs(ridgePoints.getX(i)) : 0,
    );
  }
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    flatShading: true,
  });
  let positions, colors, indices;
  if (cozy) material.onBeforeCompile = finishTown;
  function add(g, c, x, y, z, w, h, d, angle = 0) {
    const p = g.attributes.position,
      start = positions.length / 3,
      color = new T.Color(c);
    const cs = Math.cos(angle),
      sn = Math.sin(angle);
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) * w,
        v = p.getZ(i) * d;
      positions.push(
        x + cs * u + sn * v,
        y + h * p.getY(i),
        z + cs * v - sn * u,
      );
      colors.push(color.r, color.g, color.b);
    }
    for (const i of g.index.array) indices.push(i + start);
  }
  const box = (...a) => add(cube, ...a);
  function round(c, x, y, z, r, h) {
    add(drum, c, x, y, z, r, h, r);
  }
  function tiled(x, y, z, w, h, d, c = slate) {
    add(shell, gold, x, y - 0.11, z, w, h, d);
    add(shell, c, x, y, z, w * 1.02, h, d * 1.02);
    box(wood, x, y + h, z, w * 0.68, 0.16, d * 0.54);
    for (const s of [-1, 1])
      box(gold, x + s * w * 0.32, y + h + 0.1, z, 0.12, 0.32, 0.14);
  }
  function chalet(x, y, z, w, h, d, c = slate) {
    add(ridge, wood, x, y - 0.05, z, w * 0.9, h, d * 0.83);
    add(shell, c, x, y, z, w, h, d);
    box(turquoise, x, y + h * 1.06, z, 0.26, 0.24, d * 2.02);
    if (h < 1) return;
    box(limestone, x, y + 0.35 * h, z + d * 0.84, 0.64, 0.64, 0.09);
    box(dark, x, y + 0.35 * h, z + d * 0.84 + 0.055, 0.5, 0.5, 0.06);
  }
  function cupola(x, y, z, r, c = slate) {
    round(limestone, x, y + 0.21 * r, z, r, 0.51 * r);
    round(wood, x, y + 0.46 * r, z, 1.04 * r, 0.12 * r);
    add(dome, c, x, y + 0.5 * r, z, r, 0.9 * r, r);
    round(gold, x, y + 1.41 * r, z, 0.095 * r, 0.19 * r);
  }
  function flag(x, y, z) {
    round(wood, x, y + 0.85, z, 0.047, 1.9);
    box(red, x + 0.61, y + 1.42, z, 1.26, 0.65, 0.065);
    box(gold, x + 0.45, y + 1.42, z, 0.15, 0.65, 0.08);
    round(gold, x, y + 1.85, z, 0.11, 0.18);
  }
  function turret(x, z, h, r, roof) {
    round(limestone, x, h / 2 - 0.25, z, r, h + 0.5);
    round(stone, x, 0.4, z, r * 1.13, 1.1);
    for (const y of [h * 0.55, h - 0.3, h + 0.15])
      round(y === h - 0.3 ? shadow : stone, x, y, z, r * 1.13, 0.24);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4,
        u = Math.sin(a) * r,
        v = Math.cos(a) * r;
      box(dark, x + u, h - 1.2, z + v, 0.22, 0.86, 0.085, a);
      if (!roof && style === "classic")
        box(limestone, x + u, h + 0.63, z + v, r * 0.57, 0.78, 0.42, a);
    }
    if (coast) cupola(x, h, z, r * 1.08, roof ? slate : turquoise);
    else if (jade) {
      tiled(x, h + 0.24, z, r * 1.23, r * 1.28, r * 1.23);
      tiled(x, h - 2.05, z, r * 1.16, 0.84 * r, r * 1.16, turquoise);
    } else if (alpine) {
      chalet(x, h + 0.17, z, r * 1.16, r * 1.62, r * 1.15);
      for (const s of [-1, 1])
        box(wood, x + s * r * 0.56, h - 0.94, z + r * 0.83, 0.17, 1.93, 0.2);
    } else if (roof) {
      add(cone, slate, x, h + 1.65 * r, z, 1.36 * r, 3.25 * r, 1.36 * r);
      round(turquoise, x, h + 0.22 * r, z, 1.31 * r, 0.2);
      round(gold, x, h + 3.24 * r, z, 0.14, 0.28);
    }
  }
  function facade(y, w, d) {
    for (const side of [-1, 1])
      for (const i of [-1, 1]) {
        const u = i * w * 0.26;
        box(wood, u, y, side * (d / 2 + 0.03), 0.75, 1.18, 0.12);
        box(
          cozy ? "#ffb952" : dark,
          u,
          y,
          side * (d / 2 + 0.09),
          0.53,
          0.94,
          0.06,
        );
        box(
          cozy ? wood : gold,
          u,
          y,
          side * (d / 2 + 0.13),
          0.085,
          0.94,
          0.035,
        );
        box(wood, (side * w) / 2, y, i * d * 0.25, 0.13, 1, 0.6);
        if (cozy) {
          box(wood, u, y + 0.06, side * (d / 2 + 0.13), 0.55, 0.08, 0.05);
          box(
            "#ffb952",
            side * (w / 2 + 0.075),
            y,
            i * d * 0.25,
            0.05,
            0.81,
            0.41,
          );
          box(wood, side * (w / 2 + 0.11), y, i * d * 0.25, 0.04, 0.075, 0.45);
          if (w < 5 && side === 1) {
            box("#86462c", u, y - 0.63, d / 2 + 0.27, 0.99, 0.23, 0.42);
            box("#44843d", u, y - 0.49, d / 2 + 0.28, 1.08, 0.15, 0.42);
            for (let j = -2; j <= 2; j++)
              box(
                j % 2 ? "#ef4845" : "#ffb23f",
                u + j * 0.19,
                y - 0.38 + 0.062 * Math.sin(j * 5),
                d / 2 + 0.4,
                0.15,
                0.15,
                0.17,
              );
          }
        }
      }
  }
  const dial = drum.clone().rotateX(Math.PI / 2);
  for (const name of buildings) {
    positions = [];
    colors = [];
    indices = [];
    if (name === "Keep") {
      box(stone, 0, 0.35, 0, 7.8, 1.5, 6.5);
      box(limestone, 0, 4.7, 0, 6.6, 9, 5.4);
      for (const y of [3, 6, 9]) {
        box(stone, 0, y, 0, 7, 0.34, 5.8);
        facade(y - 1.45, 6.6, 5.4);
      }
      if (jade) {
        for (let i = 0; i < 3; i++) {
          const y = 9.25 + 3.05 * i,
            w = 4.37 - 0.89 * i;
          tiled(0, y, 0, w, 1.86, w * 0.86, i === 1 ? turquoise : slate);
          if (i < 2) {
            box(limestone, 0, y + 1.82, 0, w * 1.24, 2.43, w * 0.99);
            for (const s of [-1, 1]) {
              box(wood, s * w * 0.58, y + 1.82, 0, 0.21, 2.54, w * 1.02);
              box(dark, 0, y + 2.38, s * w * 0.5, w * 0.88, 0.9, 0.08);
              for (let j = -2; j <= 2; j++)
                box(wood, j * w * 0.18, y + 2.38, s * w * 0.51, 0.1, 1, 0.12);
            }
          }
        }
        round(gold, 0, 18, 0, 0.08, 1.83);
        for (let i = 0; i < 4; i++)
          round(gold, 0, 17.55 + i * 0.34, 0, 0.44 - 0.095 * i, 0.16);
      } else if (coast) {
        cupola(0, 9.12, 0, 2.8);
        flag(0, 13.1, 0);
      } else if (alpine) {
        chalet(0, 9, 0, 3.91, 4.78, 3.21);
        flag(0, 14, 0);
      } else {
        add(hip, slate, 0, 10.4, 0, 5.4, 2.8, 4.55);
        turret(0, -0.68, 13, 1.6, true);
        flag(0, 18.3, -0.68);
      }
      for (const side of [-1, 1]) {
        turret(side * 3.32, 2.63, 8.4, 1.02, true);
        turret(side * 3.32, -2.63, 10.2, 1.02, true);
        box(red, side * 1.2, 4, 2.84, 0.66, 3.9, 0.12);
        box(gold, side * 1.2, 3, 2.92, 0.69, 0.19, 0.08);
      }
      box(wood, 0, 1.65, 3, 1.9, 3.35, 0.72);
      box(dark, 0, 1.42, 3.4, 1.47, 2.85, 0.15);
      add(dial, slate, 0, 7.52, 2.77, 1.16, 1.16, 0.25);
      add(dial, gold, 0, 7.52, 2.93, 0.98, 0.98, 0.12);
      add(dial, limestone, 0, 7.52, 3.02, 0.84, 0.84, 0.1);
      box(dark, 0, 7.82, 3.1, 0.1, 0.71, 0.08);
      box(dark, 0.2, 7.52, 3.1, 0.51, 0.11, 0.08);
      for (const side of [-1, 1]) {
        box(wood, side * 0.36, 1.37, 3.49, 0.67, 2.7, 0.08);
        for (const y of [0.5, 2.23])
          box(gold, side * 0.36, y, 3.55, 0.61, 0.095, 0.05);
        round(gold, side * 0.17, 1.17, 3.57, 0.07, 0.15);
      }
      for (let i = 0; i < 3; i++)
        box(
          stone,
          0,
          0.24 - 0.1 * i,
          3.65 + i * 0.32,
          2.4 + i * 0.32,
          0.5,
          0.32,
        );
    } else if (name === "Tower") {
      turret(0, 0, 6, 1.72, false);
      if (!jade) flag(0, coast ? 8.72 : alpine ? 9.11 : 6.24, 0);
    } else if (name === "Wall" || name === "Gate") {
      const gate = name === "Gate";
      if (gate) {
        for (const s of [-1, 1]) {
          box(stone, s * 2.35, 1.6, 0, 1.3, 4, 1.7);
          box(red, s * 2.35, 2.8, 0.9, 0.63, 1.9, 0.09);
          box(gold, s * 2.35, 2.24, 0.97, 0.65, 0.12, 0.06);
        }
        for (let i = -4; i <= 4; i++)
          box(wood, i * 0.36, 3.16, 0, 0.12, 0.72, 0.19);
      } else {
        box(stone, 0, 1.55, 0, 6, 3.9, 1.15);
        box(shadow, 0, 0.3, 0, 6, 0.72, 1.48);
        for (const s of [-1, 1]) box(limestone, s * 2, 1.8, 0, 0.42, 3.5, 1.54);
      }
      box(shadow, 0, 3.53, 0, 6, 0.41, 1.62);
      box(limestone, 0, 3.94, 0, 6, 0.48, 1.68);
      if (jade) {
        tiled(
          0,
          4.15,
          0,
          gate ? 3.46 : 2.95,
          gate ? 1.66 : 0.6,
          gate ? 1.61 : 1.01,
          gate ? slate : turquoise,
        );
        if (gate) {
          for (const x of [-1.7, 1.7]) {
            round(red, x, 3.44, 1.28, 0.33, 0.59);
            round(gold, x, 3.05, 1.28, 0.09, 0.24);
            round(wood, x, 3.99, 1.28, 0.052, 0.49);
          }
        }
      } else if (alpine) {
        chalet(0, 4.17, 0, gate ? 3.33 : 3, gate ? 2.27 : 0.63, 1.08);
        if (!gate)
          for (let i = -2; i <= 2; i++)
            box(wood, i * 1.22, 1.8, 0, 0.22, 3.43, 1.59);
      } else if (coast) {
        box(red, 0, 4.19, 0, 6, 0.19, 1.86);
        if (gate) cupola(0, 4.2, 0, 1.17);
        else
          for (let i = -2; i <= 2; i++) {
            box(limestone, i * 1.16, 2.1, 0, 0.84, 1.85, 1.25);
            add(dial, limestone, i * 1.16, 3.02, 0, 0.42, 0.42, 1.25);
          }
      } else
        for (let i = -2; i <= 2; i++)
          box(limestone, i * 1.2, 4.49, 0, 0.69, 0.68, 1.55);
      if (gate && style === "classic")
        add(hip, slate, 0, 5.37, 0, 4.85, 1.45, 2.05);
    } else if (name === "Lantern") {
      round(stone, 0, 0.16, 0, 0.35, 0.58);
      round(dark, 0, 1.36, 0, 0.09, 2.2);
      round(gold, 0, 1.9, 0, 0.14, 0.13);
      round(dark, 0, 2.35, 0, 0.32, 0.14);
      round(jade ? red : "#ffde79", 0, 2.7, 0, jade ? 0.32 : 0.235, 0.62);
      if (jade) tiled(0, 3.02, 0, 0.48, 0.35, 0.48);
      else if (coast) cupola(0, 2.98, 0, 0.34);
      else if (alpine) chalet(0, 3, 0, 0.42, 0.42, 0.42);
      else add(cone, slate, 0, 3.19, 0, 0.42, 0.46, 0.42);
      round(gold, 0, 3.45, 0, 0.082, 0.18);
    } else if (name === "Fountain") {
      round(stone, 0, 0.26, 0, 2.23, 0.68);
      round("#52dce8", 0, 0.62, 0, 2, 0.13);
      round(limestone, 0, 1, 0, 0.46, 1.45);
      round(stone, 0, 1.76, 0, 1.18, 0.32);
      round("#66efff", 0, 1.95, 0, 1.05, 0.14);
      if (jade) tiled(0, 2, 0, 0.81, 0.86, 0.81);
      else if (coast) cupola(0, 2, 0, 0.65, turquoise);
      else if (alpine)
        for (let i = 0; i < 3; i++)
          add(
            cone,
            turquoise,
            0,
            2.33 + 0.35 * i,
            0,
            0.74 - 0.15 * i,
            0.98,
            0.74 - 0.15 * i,
          );
      else add(cone, gold, 0, 2.5, 0, 0.42, 1.12, 0.42);
    } else {
      const tall = name === "Manor",
        shop = name === "Market",
        h = tall ? 5 : 2.95,
        roof = shop ? turquoise : tall ? "#943d43" : red;
      box(stone, 0, 0.18, 0, 4.34, 0.86, 3.84);
      box(
        style === "classic" ? (tall ? "#ffe7bd" : "#ffc882") : limestone,
        0,
        h / 2,
        0,
        4,
        h,
        3.5,
      );
      for (const x of [-1.97, 1.97])
        for (const z of [-1.73, 1.73]) box(wood, x, h / 2, z, 0.2, h, 0.2);
      for (const y of tall ? [2.7, 5] : [h]) {
        box(wood, 0, y, 0, 4.35, 0.21, 3.86);
        facade(y - 1.05, 4, 3.5);
      }
      box(wood, 0, 1, 1.87, 0.98, 2, 0.18);
      box(gold, 0.3, 1, 2, 0.1, 0.1, 0.1);
      box(stone, 0, 0.08, 2.13, 1.22, 0.26, 0.38);
      if (jade) {
        tiled(
          0,
          h + 0.12,
          0,
          2.6,
          1.61,
          2.26,
          shop || tall ? slate : turquoise,
        );
        if (tall) tiled(0, 2.56, 0, 2.52, 0.88, 2.11, turquoise);
        for (const x of [-1.66, 1.66]) {
          round(wood, x, h - 0.28, 2, 0.048, 0.96);
          round(red, x, h - 0.96, 2, 0.27, 0.56);
          round(gold, x, h - 1.29, 2, 0.14, 0.17);
        }
      } else if (coast) {
        box(limestone, 0, h + 0.21, 0, 4.33, 0.25, 3.86);
        if (tall) cupola(0, h + 0.32, 0, 1.54);
        else {
          box(limestone, -0.6, h + 0.83, -0.36, 2.73, 1.21, 2.38);
          box(red, -0.6, h + 1.43, -0.36, 2.95, 0.24, 2.6);
          for (let i = -1; i <= 1; i++) {
            box(slate, -0.6 + i * 0.8, h + 0.79, 0.84, 0.43, 0.72, 0.11);
            add(
              dial,
              slate,
              -0.6 + i * 0.8,
              h + 1.15,
              0.84,
              0.215,
              0.215,
              0.11,
            );
          }
        }
        for (const x of [-1.12, 1.12]) {
          box(red, x, h - 1.67, 1.95, 0.96, 0.23, 0.38);
          box("#538a54", x, h - 1.49, 1.98, 0.91, 0.18, 0.3);
        }
      } else {
        if (alpine) {
          chalet(0, h, 0, 2.48, 2.59, 2.29, tall ? red : slate);
          for (const s of [-1, 1]) {
            const span = tall ? 2.13 : 1.59;
            const x = s * (2.14 - span * 0.5);
            box(wood, x, h - 1.84, 2.07, span, 0.17, 0.84);
            box(wood, x, h - 1.18, 2.45, span, 0.11, 0.13);
          }
          for (let i = -6; i <= 6; i++) {
            if (!tall && Math.abs(i) < 2) continue;
            box(wood, i * 0.33, h - 1.54, 2.44, 0.1, 0.72, 0.12);
          }
        } else {
          add(hip, roof, 0, h + 0.96, 0, 3.47, 2, 3.1);
          box(wood, 0, h + 2, 0, 1.68, 0.15, 1.48);
        }
        box(stone, 1.25, h + 1.37, -0.68, 0.62, 2.05, 0.68);
        box(shadow, 1.25, h + 2.36, -0.68, 0.77, 0.21, 0.83);
      }
      if (shop)
        for (let i = -3; i <= 3; i++)
          box(i % 2 ? limestone : red, i * 0.57, 2.29, 2.23, 0.57, 0.17, 1.24);
    }
    const geo = new T.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const group = new T.Group(),
      mesh = new T.Mesh(geo, material);
    mesh.name = name;
    group.add(mesh);
    library[name] = group;
  }
  return library;
}
