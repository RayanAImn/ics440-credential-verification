// Usage: node scripts/build-report.mjs [report|slides]
// Fills report/report.html (or report/slides.html) with the Sepolia values in
// report/onchain.json and the screenshots in report/img/, then prints the PDF with
// headless Chrome. Missing values and images are shown as red placeholders.
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import os from "os";
import { fileURLToPath, pathToFileURL } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "report");
const vals = fs.existsSync(path.join(root, "onchain.json"))
  ? JSON.parse(fs.readFileSync(path.join(root, "onchain.json"), "utf8"))
  : {};

const which = process.argv[2] || "report";
const OUT = {
  report: "ICS440_202249320_202267880_ProjectReport.pdf",
  slides: "ICS440_Group08_Slides.pdf",
};
if (!OUT[which]) throw new Error("Usage: node scripts/build-report.mjs [report|slides]");
let html = fs.readFileSync(path.join(root, `${which}.html`), "utf8");
const missing = [];

html = html.replace(/\{\{IMG(W?):([^|}]+)\|([^}]+)\}\}/g, (_, wide, file, caption) => {
  const p = path.join(root, "img", file);
  if (!fs.existsSync(p)) missing.push(`img/${file}`);
  const body = fs.existsSync(p)
    ? `<img src="img/${file}" alt="${caption}">`
    : `<div class="ph">screenshot missing: img/${file}</div>`;
  return `<figure${wide ? ' class="wide"' : ""}>${body}<figcaption>${caption}</figcaption></figure>`;
});

html = html.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, k) => {
  if (vals[k] !== undefined && vals[k] !== "") return String(vals[k]);
  missing.push(k);
  return `<span style="color:#c33">[${k}]</span>`;
});

const outHtml = path.join(root, `build-${which}.html`);
fs.writeFileSync(outHtml, html);

const pdf = path.join(root, OUT[which]);
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
execFileSync(chrome, [
  "--headless=new",
  "--disable-gpu",
  "--no-pdf-header-footer",
  // Own throwaway profile, so this works while the user's Chrome is open.
  `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "report-chrome-"))}`,
  `--print-to-pdf=${pdf}`,
  pathToFileURL(outHtml).href,
], { stdio: "ignore" });

console.log("Wrote", pdf);
console.log(missing.length ? `Still missing: ${[...new Set(missing)].join(", ")}` : "No placeholders left.");
