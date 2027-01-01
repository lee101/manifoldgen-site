import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import coverage from "istanbul-lib-coverage";
const { createCoverageMap } = coverage;

const dir = mkdtempSync(join(tmpdir(), "world-cov-"));
function run(cmd, args, env = {}) {
  execFileSync(cmd, args, {
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
}
try {
  run(process.execPath, ["--import", "./instrument.mjs", "tests.mjs"], {
    COVER_UNITS: join(dir, "units.json"),
  });
  run(process.execPath, ["build.mjs", "--instrument", join(dir, "editor.js")]);
  run("python", ["smoke.py"], { WORLD_COVERAGE: dir });
  const map = createCoverageMap({});
  for (const name of ["units", "browser"])
    map.merge(JSON.parse(readFileSync(join(dir, name + ".json"))));
  const report = {};
  const modules = readdirSync(".").filter(
    (k) => k.endsWith(".js") && k !== "vendor.js",
  );
  for (const file of modules) {
    const summary = map.fileCoverageFor(file).toSummary().toJSON();
    report[file] = Object.fromEntries(
      Object.entries(summary).map(([k, v]) => [k, v.pct]),
    );
  }
  const total = map.getCoverageSummary().toJSON();
  report.total = Object.fromEntries(
    Object.entries(total).map(([k, v]) => [k, v.pct]),
  );
  console.table(report);
  if (process.argv[2])
    writeFileSync(
      process.argv[2],
      JSON.stringify({ report, total, files: map.toJSON() }, null, 2),
    );
  if (
    total.lines.pct < 90 ||
    total.branches.pct < 75 ||
    total.functions.pct < 85
  )
    throw Error("World coverage below threshold");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
