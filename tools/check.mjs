#!/usr/bin/env node
/**
 * One command for CI: parse every shipped script and run the offline smoke
 * suite. Browser flows (page mode, hover, side panel) still need a real
 * extension host; this is the part that can run headless anywhere.
 *
 * Run: node tools/check.mjs
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const temp = join(tmpdir(), "verba-check");

function scripts(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...scripts(path));
    else if (entry.name.endsWith(".js")) out.push(path);
  }
  return out;
}

rmSync(temp, { recursive: true, force: true });
mkdirSync(temp, { recursive: true });

const files = [...scripts(join(root, "extension", "src")), join(root, "landing", "app.js")];
let failed = 0;

for (const file of files) {
  const name = relative(root, file).replaceAll("\\", "/").replaceAll("/", "__");
  const copy = join(temp, `${name}.mjs`);
  copyFileSync(file, copy);
  try {
    execFileSync(process.execPath, ["--check", copy], { stdio: "pipe" });
  } catch (error) {
    failed += 1;
    console.error(`SYNTAX ${relative(root, file)}`);
    console.error(String(error.stderr ?? error.message));
  }
}

console.log(`${files.length - failed}/${files.length} scripts parsed`);

try {
  execFileSync(process.execPath, [join(root, "tools", "smoke.mjs")], { stdio: "inherit" });
} catch {
  failed += 1;
}

rmSync(temp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
