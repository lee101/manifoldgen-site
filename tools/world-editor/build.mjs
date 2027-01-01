import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
const instrument = process.argv[2] === "--instrument";
const transform = instrument
  ? (await import("./instrument.mjs")).transform
  : null;
const vendor = (
  await build({
    entryPoints: ["vendor.js"],
    bundle: true,
    format: "esm",
    minify: true,
    write: false,
  })
).outputFiles[0].text;
const out = await build({
  entryPoints: ["editor.js"],
  bundle: true,
  minify: true,
  write: false,
  loader: { ".css": "text" },
  plugins: [
    {
      name: "sources",
      setup(b) {
        b.onLoad({ filter: /\.js$/, namespace: "file" }, async (a) =>
          a.suffix === "?source"
            ? {
                loader: "text",
                contents: a.path.endsWith("/vendor.js")
                  ? vendor
                  : await readFile(a.path, "utf8"),
              }
            : undefined,
        );
        if (instrument)
          b.onLoad({ filter: /\.js$/ }, (a) => {
            const contents = transform(a.path);
            if (contents) return { contents, loader: "js" };
          });
        b.onLoad({ filter: /LICENSE$/ }, async (a) => ({
          loader: "text",
          contents: await readFile(a.path, "utf8"),
        }));
      },
    },
  ],
});
const notices = await Promise.all(
  ["three", "fflate", "lucide"].map((n) =>
    readFile("node_modules/" + n + "/LICENSE", "utf8"),
  ),
);
const bundle =
  "/*!\n" + notices.join("\n") + "\n*/\n" + out.outputFiles[0].text;
if (instrument) {
  await writeFile(process.argv[3], bundle, { flag: "wx" });
} else
  for (const dir of [
    "../../frontend/public/world-editor",
    "../../../netwrck/static/world-editor",
  ]) {
    const path = dir + "/editor.js";
    if (process.argv.includes("--check")) {
      if ((await readFile(path, "utf8")) !== bundle)
        throw Error(path + " needs rebuilding");
    } else {
      await mkdir(dir, { recursive: true });
      await writeFile(path, bundle);
    }
  }
