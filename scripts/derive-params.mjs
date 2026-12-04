// Usage: node scripts/derive-params.mjs <groupNumber> <kfupmId1> [kfupmId2]
// Prints the group-specific parameters of Section 5 and writes frontend/group.json.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { ethers } from "ethers";
import { deriveParams } from "../frontend/credential.js";

const [group, ...ids] = process.argv.slice(2);
if (group === undefined || ids.length === 0) {
  console.error("Usage: node scripts/derive-params.mjs <groupNumber> <kfupmId1> [kfupmId2]");
  process.exit(1);
}

const p = deriveParams(ethers, ids, group);
console.log("Sorted IDs        :", p.sortedIds.join(", "));
console.log("Hashed string     :", JSON.stringify(p.concatenated));
console.log("keccak256         :", p.fullHash);
console.log("instCode          :", p.instCode);
console.log("Institution name  :", p.institutionName);
console.log(`Assigned program  : ${p.groupNumber} mod 5 = ${p.programIndex} -> ${p.assignedProgram}`);

const dir = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(dir, "..", "frontend", "group.json");
const existing = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {};
fs.writeFileSync(
  out,
  JSON.stringify(
    {
      ...existing,
      placeholder: false,
      _note: undefined,
      groupNumber: p.groupNumber,
      kfupmIds: p.sortedIds,
      instCode: p.instCode,
      institutionName: p.institutionName,
      assignedProgram: p.assignedProgram,
    },
    null,
    2
  )
);
console.log("Wrote", out);
