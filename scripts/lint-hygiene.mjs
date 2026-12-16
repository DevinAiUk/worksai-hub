import { randomBytes } from "node:crypto";
import fs from "node:fs";
import workerHub from "../src/worker.mjs";
import workerDots from "../apps/worksai-dots/dist/worksai-dots-worker.mjs";

// 1. Brand hygiene gate across source files
const brandCheckFiles = ["src/worker.mjs", "src/db/schema.ts", "README.md"];
for (const file of brandCheckFiles) {
  const content = fs.readFileSync(file, "utf8");
  if (/devinai\.uk|devonfolio/i.test(content)) {
    console.error(`Brand hygiene check failed in ${file}`);
    process.exit(1);
  }
}

// 2. Visible UI copy hygiene gate across rendered pages (zero visible prompt/prompts/output/outputs/meta phrases)
function extractVisibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const FORBIDDEN_COPY = /\b(prompt|prompts|output|outputs)\b|this is the dmg|seo optimized/i;

const hubUrls = [
  "https://worksai.org/",
  "https://worksai.org/apps",
  "https://worksai.org/news",
  "https://worksai.org/mcp",
  "https://worksai.org/auth",
  "https://worksai.org/admin"
];

for (const u of hubUrls) {
  const res = await workerHub.fetch(new Request(u), {});
  const html = await res.text();
  const visible = extractVisibleText(html);
  const match = visible.match(FORBIDDEN_COPY);
  if (match) {
    console.error(`Copy hygiene failed on ${u}: matched '${match[0]}'`);
    process.exit(1);
  }
}

const dotsUrls = [
  "https://it.worksai.org/",
  "https://it.worksai.org/admin"
];

const dotsEnv = { WORKSAI_ENV: "production", BETTER_AUTH_SECRET: randomBytes(32).toString("hex") };
for (const u of dotsUrls) {
  const res = await workerDots.fetch(new Request(u), dotsEnv);
  const html = await res.text();
  const visible = extractVisibleText(html);
  const match = visible.match(FORBIDDEN_COPY);
  if (match) {
    console.error(`Copy hygiene failed on ${u}: matched '${match[0]}'`);
    process.exit(1);
  }
}

console.log("ESM lint, brand hygiene & visible UI copy hygiene passed across worksai.org and it.worksai.org.");
