// Shared credential encoding, hashing and parameter derivation.
// Used by the web frontend (browser ES module) and by the Hardhat tests and
// scripts (Node), so both sides always produce the same bytes.
// `ethers` (v6) is passed in so this file has no import of its own.

export const PROGRAMS = [
  "Computer Engineering", // 0
  "Information Systems", // 1
  "Electrical Engineering", // 2
  "Software Engineering", // 3
  "Computer Science", // 4
];

// Order matters: this is the canonical field order inside the hash preimage.
export const FIELDS = [
  "credentialId",
  "studentName",
  "studentId",
  "program",
  "degree",
  "graduationDate",
  "gpa",
];

export const SEP = "|";

/**
 * Derive the group-specific parameters of Section 5.
 *   instCode = first 8 hex chars of keccak256(sorted, concatenated IDs), no 0x
 *   institutionName = "KFUPM-" + instCode
 *   assignedProgram = PROGRAMS[groupNumber mod 5]
 */
export function deriveParams(ethers, kfupmIds, groupNumber) {
  const ids = kfupmIds.map((s) => String(s).trim()).filter(Boolean);
  if (ids.length === 0) throw new Error("At least one KFUPM ID is required");
  for (const id of ids) {
    if (!/^\d+$/.test(id)) throw new Error(`KFUPM ID must be digits only: ${id}`);
  }
  const sorted = [...ids].sort();
  const concatenated = sorted.join("");
  const fullHash = ethers.keccak256(ethers.toUtf8Bytes(concatenated));
  const instCode = fullHash.slice(2, 10);
  const g = Number(groupNumber);
  if (!Number.isInteger(g) || g < 0) throw new Error("Group number must be a non-negative integer");
  return {
    sortedIds: sorted,
    concatenated,
    fullHash,
    instCode,
    institutionName: `KFUPM-${instCode}`,
    groupNumber: g,
    programIndex: g % 5,
    assignedProgram: PROGRAMS[g % 5],
  };
}

/** Trim fields, normalise GPA to two decimals, and reject values that would break the encoding. */
export function normalizeFields(raw) {
  const out = {};
  for (const f of FIELDS) {
    const v = raw[f] === undefined || raw[f] === null ? "" : String(raw[f]).trim();
    if (v === "") throw new Error(`Missing field: ${f}`);
    if (v.includes(SEP)) throw new Error(`Field ${f} may not contain "${SEP}"`);
    out[f] = v;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out.graduationDate)) {
    throw new Error("graduationDate must be YYYY-MM-DD");
  }
  const gpa = Number(out.gpa);
  if (!Number.isFinite(gpa) || gpa < 0 || gpa > 4) throw new Error("gpa must be a number from 0 to 4");
  out.gpa = gpa.toFixed(2);
  return out;
}

/** The exact string that is hashed: instCode|credentialId|name|studentId|program|degree|date|gpa */
export function credentialPreimage(instCode, rawFields) {
  const f = normalizeFields(rawFields);
  return [instCode, ...FIELDS.map((k) => f[k])].join(SEP);
}

/** Salted keccak256 fingerprint of the credential (the only thing stored on-chain). */
export function credentialHash(ethers, instCode, rawFields) {
  return ethers.keccak256(ethers.toUtf8Bytes(credentialPreimage(instCode, rawFields)));
}

/** Institution signs the 32-byte hash with EIP-191 personal_sign (MetaMask native ECDSA). */
export async function signCredentialHash(ethers, signer, hash) {
  return signer.signMessage(ethers.getBytes(hash));
}

/** Recover the signer address of a credential-hash signature. */
export function recoverCredentialSigner(ethers, hash, signature) {
  return ethers.verifyMessage(ethers.getBytes(hash), signature);
}

/** QR payload format understood by the contract's verifyByQRCode. */
export function qrPayload(institutionName, credentialId) {
  return `${institutionName}${SEP}${credentialId}`;
}

export function parseQrPayload(payload) {
  const i = String(payload).indexOf(SEP);
  if (i <= 0 || i === payload.length - 1) throw new Error("Not a credential QR code");
  return { institutionName: payload.slice(0, i), credentialId: payload.slice(i + 1) };
}
