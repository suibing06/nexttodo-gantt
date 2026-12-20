// Runs every browser check against a local server on a free port, then closes the whole process tree.
import { spawn, execFileSync } from "node:child_process";

const port = String(9000 + Math.floor(Math.random() * 800));
const shoot = process.argv.includes("--shoot");
const server = spawn("python", ["-m", "http.server", port, "--directory", "."], { stdio: "ignore" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(700);

const scripts = shoot
  ? ["dev/shoot.mjs"]
  : ["dev/verify-geometry.mjs", "dev/test-drag.mjs", "dev/test-params.mjs", "dev/test-hours.mjs", "dev/test-calendar.mjs", "dev/test-deps.mjs", "dev/test-colors.mjs", "dev/test-virtual.mjs", "dev/test-scope.mjs", "dev/test-touch.mjs", "dev/test-drop.mjs"];
let failed = false;
try {
  execFileSync("node", ["dev/make-test.mjs"], { stdio: "inherit" });
  for (const s of scripts) {
    try {
      execFileSync("node", [s], { stdio: "inherit", env: { ...process.env, GANTT_PORT: port } });
    } catch {
      failed = true;
    }
  }
} finally {
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      // already gone
    }
  } else {
    server.kill();
  }
}
process.exit(failed ? 1 : 0);
