import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(appRoot, "../..");
const rootAsyncDir = path.join(repoRoot, "src/async");
const srcAsyncDir = path.join(appRoot, "src/async");
const distDir = path.join(appRoot, "dist");
const distAsyncDir = path.join(distDir, "async");

fs.mkdirSync(distDir, { recursive: true });
if (fs.existsSync(rootAsyncDir)) {
  fs.cpSync(rootAsyncDir, srcAsyncDir, { recursive: true });
  fs.cpSync(rootAsyncDir, distAsyncDir, { recursive: true });
}

const htmlMap = [
  ["V4_RELEASE_HTML", "worksai-its-v4-release.html"],
  ["V4_DEMO_HTML", "worksai-its-v4-demo.html"],
  ["ADMIN_GATE_ONLY_HTML", "worksai-admin-console-gate.html"],
  ["ADMIN_CONSOLE_HTML", "worksai-admin-console.html"],
  ["WP_ONBOARDING_DEMO_HTML", "wordpress-plugin-onboarding-demo.html"]
];

let workerSrc = fs.readFileSync(path.join(appRoot, "src/worker.mjs"), "utf8");
for (const [constName, fileName] of htmlMap) {
  const htmlContent = fs.readFileSync(path.join(appRoot, "ui", fileName), "utf8");
  const serialized = JSON.stringify(htmlContent);
  const lineRegex = new RegExp(`^export const ${constName} = .*$`, "m");
  if (!lineRegex.test(workerSrc)) {
    throw new Error(`Missing constant ${constName} in apps/worksai-dots/src/worker.mjs`);
  }
  workerSrc = workerSrc.replace(lineRegex, () => `export const ${constName} = ${serialized};`);
}

fs.writeFileSync(path.join(appRoot, "src/worker.mjs"), workerSrc, "utf8");
fs.writeFileSync(path.join(distDir, "worksai-dots-worker.mjs"), workerSrc, "utf8");
console.log(`Built apps/worksai-dots/dist/worksai-dots-worker.mjs (${workerSrc.length} bytes) + synced async modules.`);
