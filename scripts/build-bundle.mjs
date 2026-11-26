import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const distDir = path.resolve("dist");
fs.mkdirSync(distDir, { recursive: true });
const workerSrc = fs.readFileSync(path.resolve("src/worker.mjs"), "utf8");
fs.writeFileSync(path.join(distDir, "worker.mjs"), workerSrc, "utf8");
if (fs.existsSync(path.resolve("src/async"))) {
  fs.cpSync(path.resolve("src/async"), path.join(distDir, "async"), { recursive: true });
}
const dotsBuildScript = path.resolve("apps/worksai-dots/scripts/build-dots.mjs");
if (fs.existsSync(dotsBuildScript)) {
  execFileSync(process.execPath, [dotsBuildScript], { stdio: "inherit" });
}
console.log("Built dist/worker.mjs (" + workerSrc.length + " bytes) + dist/async modules.");
