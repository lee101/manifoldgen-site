import { createInstrumenter } from "istanbul-lib-instrument";
import { dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";

export function transform(path) {
  if (
    dirname(path) !== process.cwd() ||
    !path.endsWith(".js") ||
    basename(path) === "vendor.js"
  )
    return;
  return createInstrumenter({ esModules: true, compact: false }).instrumentSync(
    readFileSync(path, "utf8"),
    basename(path),
  );
}

if (process.env.COVER_UNITS) {
  registerHooks({
    load(url, context, next) {
      const source = url.startsWith("file:")
        ? transform(fileURLToPath(url))
        : null;
      if (!source) return next(url, context);
      return { format: "module", shortCircuit: true, source };
    },
  });
  process.once("exit", () =>
    writeFileSync(
      process.env.COVER_UNITS,
      JSON.stringify(globalThis.__coverage__),
    ),
  );
}
