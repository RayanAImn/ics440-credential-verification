// Usage: node scripts/build-report.mjs
// Fills report/report.html with the Sepolia values in report/onchain.json and the
// screenshots in report/img/, then prints report/ICS440_202249320_202267880_ProjectReport.pdf
// with headless Chrome. Missing values and images are shown as red placeholders.
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath, pathToFileURL } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "report");
const vals = fs.existsSync(path.join(root, "onchain.json"))
  ? JSON.parse(fs.readFileSync(path.join(root, "onchain.json"), "utf8"))
  : {};

let html = fs.readFileSync(path.join(root, "report.html"), "utf8");
const missing = [];

html = html.replace(/\{\{IMG:([^|}]+)\|([^}]+)\}\}/g, (_, file, caption) => {
  const p = path.join(root, "img", file);
  if (!fs.existsSync(p)) missing.push(`img/${file}`);
  const body = fs.existsSync(p)
    ? `<img src="img/${file}" alt="${caption}">`
    : `<div class="ph">screenshot missing: img/${file}</div>`;
  return `<figure>${body}<figcaption>${caption}</figcaption></figure>`;
});

html = html.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, k) => {
  if (vals[k] !== undefined && vals[k] !== "") return String(vals[k]);
  missing.push(k);
  return `<span style="color:#c33">[${k}]</span>`;
});

const outHtml = path.join(root, "build.html");
fs.writeFileSync(outHtml, html);

const pdf = path.join(root, "ICS440_202249320_202267880_ProjectReport.pdf");
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
execFileSync(chrome, [
  "--headless=new",
  "--disable-gpu",
  "--no-pdf-header-footer",
  `--print-to-pdf=${pdf}`,
  pathToFileURL(outHtml).href,
], { stdio: "ignore" });

console.log("Wrote", pdf);
console.log(missing.length ? `Still missing: ${[...new Set(missing)].join(", ")}` : "No placeholders left.");
