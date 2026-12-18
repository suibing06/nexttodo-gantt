// Runs every browser check against a local server, then closes it.
import { spawn } from "node:child_process";
import { execFileSync } from "node:child_process";

const server = spawn("python", ["-m", "http.server", "8899", "--directory", "."], { stdio: "ignore" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(500);

const scripts = ["dev/verify-geometry.mjs", "dev/verify-arrows.mjs", "dev/test-drag.mjs", "dev/test-links.mjs", "dev/test-phase4.mjs"];
let failed = false;
try {
  execFileSync("node", ["dev/make-test.mjs"], { stdio: "inherit" });
  for (const s of scripts) {
    // Port override via env is read by the test scripts.
    try {
      execFileSync("node", [s], { stdio: "inherit", env: { ...process.env, GANTT_PORT: "8899" } });
    } catch {
      failed = true;
    }
  }
} finally {
  server.kill();
}
process.exit(failed ? 1 : 0);
