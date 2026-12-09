import { ethers } from "https://cdn.jsdelivr.net/npm/ethers@6.13.4/dist/ethers.min.js";
import QRCode from "https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm";
import {
  deriveParams,
  credentialPreimage,
  credentialHash,
  signCredentialHash,
  recoverCredentialSigner,
  qrPayload,
  parseQrPayload,
  FIELDS,
} from "./credential.js";

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const S = {
  artifact: null, // { abi, bytecode }
  group: null, // group.json
  provider: null, // BrowserProvider or JsonRpcProvider
  signer: null,
  account: null,
  chainId: null,
  contract: null, // read-only Contract
  info: null, // institution info read from chain
  issue: { hash: null, preimage: null, signature: null, data: null, txHash: null },
  scanner: null,
};

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function log(msg, kind = "info", link) {
  const li = document.createElement("li");
  li.className = kind;
  const t = new Date().toLocaleTimeString();
  li.innerHTML = `<span class="t">${t}</span> `;
  li.appendChild(document.createTextNode(msg));
  if (link) {
    const a = document.createElement("a");
    a.href = link.href;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = " " + link.text;
    li.appendChild(a);
  }
  $("log").prepend(li);
}

function netCfg() {
  return (S.group?.networks || {})[String(S.chainId)] || null;
}

function txUrl(hash) {
  const e = netCfg()?.explorer;
  return e ? `${e}/tx/${hash}` : null;
}

function addrUrl(addr) {
  const e = netCfg()?.explorer;
  return e ? `${e}/address/${addr}` : null;
}

function setLink(el, text, href) {
  el.innerHTML = "";
  if (href) {
    const a = document.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = text;
    el.appendChild(a);
  } else {
    el.textContent = text;
  }
}

function fmtDate(sec) {
  const n = Number(sec);
  if (!n) return "-";
  return new Date(n * 1000).toLocaleString() + ` (unix ${n})`;
}

function sameAddr(a, b) {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

function describeError(e) {
  if (e?.code === "ACTION_REJECTED") return "Request rejected in MetaMask";
  const iface = S.contract?.interface || (S.artifact && new ethers.Interface(S.artifact.abi));
  if (e?.revert?.name) return `Contract rejected the call: ${e.revert.name}(${(e.revert.args || []).join(", ")})`;
  // Wallets and nodes nest the revert data differently: search the whole error object.
  const seen = new Set();
  const strings = [];
  (function walk(o, depth) {
    if (!o || depth > 6 || seen.has(o)) return;
    if (typeof o === "string") return strings.push(o);
    if (typeof o !== "object") return;
    seen.add(o);
    for (const k of Object.keys(o)) walk(o[k], depth + 1);
  })(e, 0);
  if (iface) {
    for (const s of strings) {
      if (/^0x[0-9a-fA-F]{8,}$/.test(s)) {
        try {
          const p = iface.parseError(s);
          if (p) return `Contract rejected the call: ${p.name}(${p.args.join(", ")})`;
        } catch (_) {}
      }
    }
  }
  for (const s of strings) {
    const m = s.match(/reverted with custom error '([^']+)'/) || s.match(/reverted with reason string '([^']+)'/);
    if (m) return `Contract rejected the call: ${m[1]}`;
  }
  return e?.shortMessage || e?.reason || e?.message || String(e);
}

function readForm(formId) {
  const out = {};
  for (const el of $(formId).querySelectorAll("input[name]")) out[el.name] = el.value;
  return out;
}

function writeForm(formId, data) {
  for (const el of $(formId).querySelectorAll("input[name]")) {
    if (data[el.name] !== undefined) el.value = data[el.name];
  }
}

function instCodeInUse() {
  return S.info?.code || S.group?.instCode;
}

function needContract() {
  if (!S.contract) throw new Error("Load a deployed contract first (Deployment tab)");
}

function needSigner() {
  if (!S.signer) throw new Error("Connect MetaMask first");
}

async function guard(fn) {
  try {
    await fn();
  } catch (e) {
    if (!e?.handled) log(describeError(e), "err");
  }
}

// ---------------------------------------------------------------------------
// Wallet and network
// ---------------------------------------------------------------------------
// Local rehearsal without MetaMask: open the page with ?local=<accountIndex>
// to use the unlocked accounts of `npx hardhat node` (0 = institution).
const LOCAL = new URLSearchParams(location.search).get("local");

async function initReadOnly() {
  if (LOCAL !== null) {
    S.provider = new ethers.JsonRpcProvider(S.group.networks["31337"].rpcUrl);
    S.signer = await S.provider.getSigner(Number(LOCAL) || 0);
    S.account = await S.signer.getAddress();
    S.chainId = Number((await S.provider.getNetwork()).chainId);
    log(`Local mode: Hardhat account #${Number(LOCAL) || 0} ${S.account}`, "warn");
    updateBadges();
    return;
  }
  if (window.ethereum) {
    S.provider = new ethers.BrowserProvider(window.ethereum);
    const accts = await window.ethereum.request({ method: "eth_accounts" });
    if (accts.length) await connect(false);
  } else {
    const sep = S.group.networks["11155111"];
    S.provider = new ethers.JsonRpcProvider(sep.rpcUrl);
    log("MetaMask not found: read-only mode on Sepolia public RPC (verifying still works)", "warn");
  }
  const net = await S.provider.getNetwork();
  S.chainId = Number(net.chainId);
  updateBadges();
}

async function connect(request = true) {
  if (!window.ethereum) throw new Error("MetaMask is not installed");
  if (request) await window.ethereum.request({ method: "eth_requestAccounts" });
  S.provider = new ethers.BrowserProvider(window.ethereum);
  S.signer = await S.provider.getSigner();
  S.account = await S.signer.getAddress();
  S.chainId = Number((await S.provider.getNetwork()).chainId);
  updateBadges();
  if (request) {
    log(`Connected ${S.account} on chain ${S.chainId}`);
    autoLoadContract();
  }
}

function updateBadges() {
  const n = netCfg();
  $("netBadge").textContent = S.chainId ? `${n?.name || "Chain"} (${S.chainId})` : "No network";
  $("netBadge").className = "badge " + (S.chainId === 11155111 ? "ok" : S.chainId ? "warn" : "");
  if (!S.account) {
    $("roleBadge").textContent = "Not connected";
    $("roleBadge").className = "badge";
    $("btnConnect").textContent = "Connect MetaMask";
    return;
  }
  const short = S.account.slice(0, 6) + "..." + S.account.slice(-4);
  const isInst = S.info && sameAddr(S.info.wallet, S.account);
  $("roleBadge").textContent = S.info ? `${short} · ${isInst ? "Institution" : "Not institution"}` : short;
  $("roleBadge").className = "badge " + (S.info ? (isInst ? "ok" : "warn") : "");
  $("btnConnect").textContent = "Connected";
}

if (window.ethereum) {
  window.ethereum.on?.("accountsChanged", () => guard(() => connect(false)));
  window.ethereum.on?.("chainChanged", () => window.location.reload());
}

// ---------------------------------------------------------------------------
// Contract loading and deployment
// ---------------------------------------------------------------------------
function storageKey() {
  return `credreg:${S.chainId}`;
}

function autoLoadContract() {
  const saved = localStorage.getItem(storageKey()) || netCfg()?.contractAddress || "";
  $("contractAddress").value = saved;
  if (saved) guard(() => loadContract(saved));
}

async function loadContract(addr) {
  if (!ethers.isAddress(addr)) throw new Error("Not a valid contract address");
  const code = await S.provider.getCode(addr);
  if (code === "0x") throw new Error(`No contract at ${addr} on chain ${S.chainId}`);
  S.contract = new ethers.Contract(addr, S.artifact.abi, S.provider);
  const i = await S.contract.getInstitutionInfo();
  const deployBlock = await S.contract.deployBlock();
  S.info = {
    address: ethers.getAddress(addr),
    name: i.name,
    code: i.code,
    program: i.program,
    wallet: i.wallet,
    fee: i.fee,
    issued: i.issued,
    revoked: i.revoked,
    deployBlock: Number(deployBlock),
  };
  localStorage.setItem(storageKey(), S.info.address);
  renderInfo();
  updateBadges();
  log(`Loaded contract ${S.info.address} (${S.info.name})`, "ok", addrUrl(S.info.address) && { href: addrUrl(S.info.address), text: "explorer" });
}

function renderInfo() {
  const i = S.info;
  $("infoNetwork").textContent = `${netCfg()?.name || "Unknown"} (chainId ${S.chainId})`;
  setLink($("infoContract"), i.address, addrUrl(i.address));
  $("infoName").textContent = i.name;
  $("infoCode").textContent = i.code;
  $("infoProgram").textContent = i.program;
  setLink($("infoWallet"), i.wallet, addrUrl(i.wallet));
  $("infoFee").textContent = `${ethers.formatEther(i.fee)} ETH`;
  $("infoCounts").textContent = `${i.issued} / ${i.revoked}`;
  $("infoBlock").textContent = String(i.deployBlock);
  $("hdrInstName").textContent = `${i.name} · ${i.program}`;

  const p = currentParams();
  const ok = p && p.instCode === i.code && p.institutionName === i.name && p.assignedProgram === i.program;
  $("paramCheck").innerHTML = p
    ? ok
      ? `<span class="okc">Matches the parameters derived from the group's IDs.</span>`
      : `<span class="errc">Does not match the parameters derived from the IDs on the right.</span>`
    : "";
  if (!$("issueForm").querySelector("[name=program]").value) {
    $("issueForm").querySelector("[name=program]").value = i.program;
  }
}

function currentParams() {
  try {
    return deriveParams(ethers, $("pIds").value.split(","), $("pGroup").value);
  } catch (_) {
    return null;
  }
}

function renderParams() {
  const p = currentParams();
  $("pConcat").textContent = p ? p.concatenated : "-";
  $("pHash").textContent = p ? p.fullHash : "-";
  $("pCode").textContent = p ? p.instCode : "-";
  $("pName").textContent = p ? p.institutionName : "-";
  $("pProgram").textContent = p ? `${p.groupNumber} mod 5 = ${p.programIndex} → ${p.assignedProgram}` : "-";
  if (S.info) renderInfo();
}

async function deploy() {
  needSigner();
  const p = currentParams();
  if (!p) throw new Error("Enter valid KFUPM IDs and group number");
  const fee = ethers.parseEther($("pFee").value || "0");
  const factory = new ethers.ContractFactory(S.artifact.abi, S.artifact.bytecode, S.signer);
  log(`Deploying ${p.institutionName} (${p.assignedProgram}), fee ${ethers.formatEther(fee)} ETH ... confirm in MetaMask`);
  const c = await factory.deploy(p.institutionName, p.instCode, p.assignedProgram, fee);
  const tx = c.deploymentTransaction();
  log(`Deployment sent: ${tx.hash}`, "info", txUrl(tx.hash) && { href: txUrl(tx.hash), text: "explorer" });
  await c.waitForDeployment();
  const addr = await c.getAddress();
  $("contractAddress").value = addr;
  log(`Contract deployed at ${addr}`, "ok");
  await loadContract(addr);
}

// ---------------------------------------------------------------------------
// Transactions with readable revert reasons
// ---------------------------------------------------------------------------
async function sendTx(label, fn, args, { force = false, value } = {}) {
  needContract();
  needSigner();
  const c = S.contract.connect(S.signer);
  const overrides = value !== undefined ? { value } : {};
  if (force) {
    try {
      await c[fn].staticCall(...args, overrides);
      log(`${label}: simulation passed`);
    } catch (e) {
      log(`${label}: simulation says it will revert: ${describeError(e)}. Sending anyway as requested.`, "warn");
    }
    overrides.gasLimit = 300000n;
  }
  log(`${label}: waiting for MetaMask confirmation ...`);
  const tx = await c[fn](...args, overrides);
  log(`${label}: sent ${tx.hash}`, "info", txUrl(tx.hash) && { href: txUrl(tx.hash), text: "explorer" });
  try {
    const receipt = await tx.wait();
    log(`${label}: confirmed in block ${receipt.blockNumber}`, "ok", txUrl(tx.hash) && { href: txUrl(tx.hash), text: "explorer" });
    return { tx, receipt };
  } catch (e) {
    log(`${label}: transaction reverted on-chain (status 0). ${describeError(e)}`, "err", txUrl(tx.hash) && { href: txUrl(tx.hash), text: "explorer" });
    throw Object.assign(new Error(`${label} failed`), { handled: true });
  }
}

// ---------------------------------------------------------------------------
// Institution: issue and revoke
// ---------------------------------------------------------------------------
function issueData() {
  return readForm("issueForm");
}

function computeIssueHash() {
  const code = instCodeInUse();
  if (!code) throw new Error("No instCode available: load the contract or set group parameters");
  const data = issueData();
  const preimage = credentialPreimage(code, data);
  const hash = credentialHash(ethers, code, data);
  return { data, preimage, hash };
}

function onHash() {
  const { data, preimage, hash } = computeIssueHash();
  S.issue = { ...S.issue, data, preimage, hash, signature: null, txHash: null };
  $("outPreimage").textContent = preimage;
  $("outHash").textContent = hash;
  $("outSig").textContent = "-";
  $("outSigner").textContent = "-";
  $("outIssueTx").textContent = "-";
  $("issueResult").innerHTML = "";
  log(`Salted hash computed: ${hash}`);
}

async function onSign() {
  needSigner();
  onHash();
  log("Signing credential hash ... confirm in MetaMask");
  const sig = await signCredentialHash(ethers, S.signer, S.issue.hash);
  const signer = recoverCredentialSigner(ethers, S.issue.hash, sig);
  S.issue.signature = sig;
  $("outSig").textContent = sig;
  const isInst = S.info && sameAddr(signer, S.info.wallet);
  $("outSigner").innerHTML = `${signer} ${S.info ? (isInst ? '<span class="okc">= institution</span>' : '<span class="errc">≠ institution</span>') : ""}`;
  log(`Signature created by ${signer}`, isInst ? "ok" : "warn");
}

async function onIssue() {
  needContract();
  const { hash } = computeIssueHash();
  if (!S.issue.signature || S.issue.hash !== hash) throw new Error("Sign the current data first (step 2). The data changed since the last signature.");
  const holder = $("holderAddress").value.trim();
  if (!ethers.isAddress(holder)) throw new Error("Holder wallet address is not valid");
  const id = S.issue.data.credentialId;
  const { tx } = await sendTx("Issue credential", "issueCredential", [id, hash, holder, S.issue.signature], {
    force: $("forceSendIssue").checked,
  });
  S.issue.txHash = tx.hash;
  setLink($("outIssueTx"), tx.hash, txUrl(tx.hash));
  await refreshInfo();
  const d = await S.contract.getCredentialDetails(id);
  $("issueResult").innerHTML = `
    <table class="kv">
      <tr><th>Stored hash</th><td class="mono small">${d.credentialHash}</td></tr>
      <tr><th>Issuer</th><td class="mono small">${d.issuer}</td></tr>
      <tr><th>Holder</th><td class="mono small">${d.holder}</td></tr>
      <tr><th>Issue date</th><td>${fmtDate(d.issueDate)}</td></tr>
      <tr><th>Status</th><td><span class="pill ${d.status === "Active" ? "ok" : "bad"}">${d.status}</span></td></tr>
    </table>`;
  $("hId").value = id;
  $("revokeId").value = id;
  $("vId").value = id;
  log(`Credential ${id} is ${d.status}`, "ok");
}

function holderFile() {
  if (!S.issue.data || !S.issue.signature) throw new Error("Issue (or at least sign) a credential first");
  const { credentialId, ...fields } = S.issue.data;
  return {
    type: "ICS440-AcademicCredential",
    institutionName: S.info?.name,
    contractAddress: S.info?.address,
    chainId: S.chainId,
    credentialId,
    data: fields,
    credentialHash: S.issue.hash,
    institutionSignature: S.issue.signature,
    issueTx: S.issue.txHash,
  };
}

function download(name, blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function onRevoke() {
  const id = $("revokeId").value.trim();
  if (!id) throw new Error("Enter a credential ID");
  const { tx } = await sendTx("Revoke credential", "revokeCredential", [id], { force: $("forceSendRevoke").checked });
  setLink($("outRevokeTx"), tx.hash, txUrl(tx.hash));
  await refreshInfo();
}

async function onSetFee() {
  const fee = ethers.parseEther($("newFee").value || "0");
  await sendTx("Set verification fee", "setVerificationFee", [fee]);
  await refreshInfo();
}

async function refreshInfo() {
  if (S.info) await loadContract(S.info.address);
}

async function onListIds() {
  needContract();
  const ids = await S.contract.getAllCredentialIds();
  const ul = $("idList");
  ul.innerHTML = "";
  for (const id of ids) {
    const d = await S.contract.getCredentialDetails(id);
    const li = document.createElement("li");
    li.innerHTML = `<span class="pill ${d.status === "Active" ? "ok" : "bad"}">${d.status}</span> `;
    li.appendChild(document.createTextNode(id));
    ul.appendChild(li);
  }
  if (!ids.length) ul.innerHTML = '<li class="hint">No credentials issued yet.</li>';
}

function fillSample() {
  const name = S.info?.name || S.group.institutionName;
  const issued = Number(S.info?.issued || 0n);
  const n = String(issued + 1).padStart(4, "0");
  // Prefer the group's sample dataset (frontend/sample-dataset.json), one entry per issued credential.
  const list = S.dataset?.credentials || [];
  if (list.length && S.dataset.institutionName === name) {
    const { preimage, credentialHash, ...d } = list[issued % list.length];
    writeForm("issueForm", issued < list.length ? d : { ...d, credentialId: `${name}-2026-${n}` });
    if (!$("holderAddress").value) $("holderAddress").placeholder = "0x... (use a second MetaMask account as the holder)";
    return;
  }
  writeForm("issueForm", {
    credentialId: `${name}-2026-${n}`,
    studentName: "Lina Fictional",
    studentId: `S2026${n}`,
    program: S.info?.program || S.group.assignedProgram,
    degree: "BSc",
    graduationDate: "2026-06-15",
    gpa: "3.72",
  });
  if (!$("holderAddress").value) $("holderAddress").placeholder = "0x... (use a second MetaMask account as the holder)";
}

// ---------------------------------------------------------------------------
// Verifier
// ---------------------------------------------------------------------------
function verifierData() {
  return { credentialId: $("vId").value.trim(), ...readForm("verifyForm") };
}

function check(ok, text, detail = "") {
  const li = document.createElement("li");
  li.className = ok === null ? "na" : ok ? "pass" : "fail";
  li.innerHTML = `<span class="mark">${ok === null ? "–" : ok ? "✓" : "✗"}</span> `;
  li.appendChild(document.createTextNode(text));
  if (detail) {
    const s = document.createElement("span");
    s.className = "detail";
    s.textContent = " " + detail;
    li.appendChild(s);
  }
  $("checks").appendChild(li);
}

async function onVerify() {
  needContract();
  const data = verifierData();
  if (!data.credentialId) throw new Error("Enter a credential ID or scan a QR code");
  $("checks").innerHTML = "";
  for (const id of ["vComputed", "vStored", "vStatus", "vIssuer", "vHolder", "vIssueDate", "vRevokeDate", "vSigner"]) $(id).textContent = "-";

  let computed = null;
  try {
    computed = credentialHash(ethers, S.info.code, data);
  } catch (e) {
    log(`Cannot hash presented data (${e.message}); checking existence and status only`, "warn");
  }
  $("vComputed").textContent = computed || "(incomplete data)";

  const [exists, isValid, hashMatches] = await S.contract.verifyCredential(data.credentialId, computed || ethers.ZeroHash);
  const d = await S.contract.getCredentialDetails(data.credentialId);

  check(exists, "Credential ID exists on-chain");
  if (!exists) {
    setVerdict("bad", `NOT FOUND: no credential "${data.credentialId}" was issued by ${S.info.name}.`);
    $("vStatus").innerHTML = `<span class="pill bad">${d.status}</span>`;
    log(`Verify ${data.credentialId}: exists=false, valid=false, hashMatches=false`, "warn");
    await loadHistory(data.credentialId);
    return;
  }
  check(isValid, "Status is Active (not revoked)", `status = ${d.status}`);
  check(computed ? hashMatches : null, "Presented data matches the recorded hash");
  check(sameAddr(d.issuer, S.info.wallet), "Issued by the registered institution wallet", d.issuer);

  const offSigner = recoverCredentialSigner(ethers, d.credentialHash, d.signature);
  const onSigner = await S.contract.recoverSigner(d.credentialHash, d.signature);
  check(sameAddr(offSigner, S.info.wallet), "Signature over stored hash recovers to institution (off-chain, ethers.verifyMessage)", offSigner);
  check(sameAddr(onSigner, S.info.wallet), "Same check on-chain (contract.recoverSigner)", onSigner);

  $("vStored").textContent = d.credentialHash;
  $("vStatus").innerHTML = `<span class="pill ${d.status === "Active" ? "ok" : "bad"}">${d.status}</span>`;
  setLink($("vIssuer"), d.issuer, addrUrl(d.issuer));
  setLink($("vHolder"), d.holder, addrUrl(d.holder));
  $("vIssueDate").textContent = fmtDate(d.issueDate);
  $("vRevokeDate").textContent = fmtDate(d.revokeDate);
  $("vSigner").textContent = `${offSigner} ${sameAddr(offSigner, S.info.wallet) ? "(= institution)" : "(≠ institution)"}`;

  const sigOk = sameAddr(offSigner, S.info.wallet) && sameAddr(onSigner, S.info.wallet);
  if (!computed) setVerdict("warn", "Credential exists. Enter the full credential data to check integrity.");
  else if (!hashMatches) setVerdict("bad", "TAMPERED: the presented data does not match the hash the institution recorded.");
  else if (!isValid) setVerdict("bad", `REVOKED on ${fmtDate(d.revokeDate)}. The data is genuine but the credential is no longer valid.`);
  else if (!sigOk) setVerdict("bad", "Signature does not belong to the institution wallet.");
  else setVerdict("ok", "AUTHENTIC AND VALID: issued and signed by the institution, active, and unaltered.");

  log(`Verify ${data.credentialId}: exists=${exists}, valid=${isValid}, hashMatches=${hashMatches}, signer=${offSigner}`, hashMatches && isValid ? "ok" : "warn");
  await loadHistory(data.credentialId);
}

function setVerdict(kind, text) {
  $("verdict").className = `verdict ${kind}`;
  $("verdict").textContent = text;
}

async function loadHistory(id) {
  const ul = $("history");
  ul.innerHTML = '<li class="hint">Loading events ...</li>';
  try {
    const from = S.info.deployBlock;
    const [iss, rev, req] = await Promise.all([
      S.contract.queryFilter(S.contract.filters.CredentialIssued(id), from),
      S.contract.queryFilter(S.contract.filters.CredentialRevoked(id), from),
      S.contract.queryFilter(S.contract.filters.VerificationRequested(id), from),
    ]);
    const events = [...iss, ...rev, ...req].sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index);
    ul.innerHTML = "";
    if (!events.length) {
      ul.innerHTML = '<li class="hint">No events for this ID.</li>';
      return;
    }
    for (const ev of events) {
      const blk = await ev.getBlock();
      const li = document.createElement("li");
      let text;
      if (ev.eventName === "CredentialIssued") text = `Issued to ${ev.args.holder} by ${ev.args.issuer}`;
      else if (ev.eventName === "CredentialRevoked") text = `Revoked by ${ev.args.revokedBy}`;
      else
        text = `Paid verification by ${ev.args.verifier}: valid=${ev.args.isValid}, hashMatches=${ev.args.hashMatches}, fee ${ethers.formatEther(ev.args.feePaid)} ETH`;
      li.innerHTML = `<b>${new Date(blk.timestamp * 1000).toLocaleString()}</b> · block ${ev.blockNumber}<br/>`;
      li.appendChild(document.createTextNode(text + " "));
      const href = txUrl(ev.transactionHash);
      const a = document.createElement(href ? "a" : "span");
      if (href) {
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener";
      }
      a.className = "mono small";
      a.textContent = ev.transactionHash.slice(0, 18) + "...";
      li.appendChild(a);
      ul.appendChild(li);
    }
  } catch (e) {
    ul.innerHTML = `<li class="hint">Could not load events: ${describeError(e)}</li>`;
  }
}

async function onPaidVerify() {
  needContract();
  const data = verifierData();
  if (!data.credentialId) throw new Error("Enter a credential ID");
  const computed = credentialHash(ethers, S.info.code, data);
  const fee = await S.contract.verificationFee();
  log(`Paid verification: fee ${ethers.formatEther(fee)} ETH goes to the institution wallet`);
  const { tx, receipt } = await sendTx("Paid verification", "requestVerification", [data.credentialId, computed], { value: fee });
  setLink($("vPaidTx"), tx.hash, txUrl(tx.hash));
  for (const l of receipt.logs) {
    try {
      const p = S.contract.interface.parseLog(l);
      if (p?.name === "VerificationRequested") {
        log(`On-chain record: exists=${p.args.exists}, valid=${p.args.isValid}, hashMatches=${p.args.hashMatches}`, "ok");
      }
    } catch (_) {}
  }
  await onVerify();
}

// ---------------------------------------------------------------------------
// QR codes
// ---------------------------------------------------------------------------
function applyScannedPayload(text) {
  const { institutionName, credentialId } = parseQrPayload(text);
  $("hPayload").value = text;
  if (S.info && institutionName !== S.info.name) {
    $("qrInfo").innerHTML = `<span class="errc">QR belongs to ${institutionName}, not ${S.info.name}.</span>`;
    log(`Scanned QR from another institution (${institutionName})`, "err");
    return;
  }
  $("vId").value = credentialId;
  $("qrInfo").innerHTML = `<span class="okc">QR scanned: ${institutionName} · ${credentialId}</span>`;
  log(`QR scanned: ${text}`, "ok");
}

async function scanCamera() {
  if (!window.Html5Qrcode) throw new Error("QR scanner library failed to load");
  const box = $("qrReader");
  if (S.scanner) {
    await S.scanner.stop().catch(() => {});
    S.scanner = null;
    box.classList.add("hidden");
    $("btnScanCam").textContent = "Scan QR (camera)";
    return;
  }
  box.classList.remove("hidden");
  S.scanner = new Html5Qrcode("qrReader");
  $("btnScanCam").textContent = "Stop camera";
  await S.scanner.start({ facingMode: "environment" }, { fps: 10, qrbox: 220 }, async (text) => {
    await S.scanner.stop().catch(() => {});
    S.scanner = null;
    box.classList.add("hidden");
    $("btnScanCam").textContent = "Scan QR (camera)";
    guard(async () => applyScannedPayload(text));
  });
}

async function scanImage(file) {
  if (!window.Html5Qrcode) throw new Error("QR scanner library failed to load");
  const tmp = new Html5Qrcode("qrReader");
  const text = await tmp.scanFile(file, false);
  tmp.clear();
  applyScannedPayload(text);
}

async function makeQr() {
  const id = $("hId").value.trim();
  if (!id) throw new Error("Enter a credential ID");
  const name = S.info?.name || S.group.institutionName;
  const payload = qrPayload(name, id);
  $("qrPayloadOut").textContent = payload;
  $("hPayload").value = payload;
  const canvas = document.createElement("canvas");
  await QRCode.toCanvas(canvas, payload, { width: 260, margin: 2 });
  $("qrCanvasWrap").innerHTML = "";
  $("qrCanvasWrap").appendChild(canvas);
  log(`QR generated for ${payload}`);
}

async function qrOnchain() {
  needContract();
  const payload = $("hPayload").value.trim();
  let hash = ethers.ZeroHash;
  try {
    hash = credentialHash(ethers, S.info.code, verifierData());
  } catch (_) {}
  const r = await S.contract.verifyByQRCode(payload, hash);
  $("qrOnchainOut").textContent = JSON.stringify(
    { credentialId: r.credentialId, exists: r.exists, isValid: r.isValid, hashMatches: r.hashMatches, presentedHash: hash },
    null,
    2
  );
  log(`verifyByQRCode("${payload}") → id=${r.credentialId}, exists=${r.exists}, valid=${r.isValid}, match=${r.hashMatches}`, "ok");
}

async function loadCredFile(file) {
  const j = JSON.parse(await file.text());
  if (!j.credentialId || !j.data) throw new Error("Not a credential file");
  $("vId").value = j.credentialId;
  writeForm("verifyForm", j.data);
  if (S.info && j.institutionName && j.institutionName !== S.info.name) {
    log(`Credential file names ${j.institutionName}, loaded contract is ${S.info.name}`, "warn");
  }
  log(`Loaded holder credential file for ${j.credentialId}`, "ok");
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------
function on(id, ev, fn) {
  $(id).addEventListener(ev, (e) => guard(() => fn(e)));
}

async function main() {
  [S.artifact, S.group] = await Promise.all([
    fetch("contract.json").then((r) => r.json()),
    fetch("group.json").then((r) => r.json()),
  ]);
  S.dataset = await fetch("sample-dataset.json")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  if (S.group.placeholder) $("placeholderWarn").classList.remove("hidden");
  $("pIds").value = (S.group.kfupmIds || []).join(", ");
  $("pGroup").value = S.group.groupNumber ?? "";
  $("pFee").value = S.group.verificationFeeEth ?? "0";
  $("hdrInstName").textContent = `${S.group.institutionName} · ${S.group.assignedProgram}`;
  renderParams();

  document.querySelectorAll(".tab").forEach((b) =>
    b.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === b));
      document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("hidden", p.id !== `tab-${b.dataset.tab}`));
    })
  );

  on("btnConnect", "click", () => connect(true));
  on("btnLoadContract", "click", () => loadContract($("contractAddress").value.trim()));
  on("btnDeploy", "click", deploy);
  $("pIds").addEventListener("input", renderParams);
  $("pGroup").addEventListener("input", renderParams);

  on("btnFillSample", "click", fillSample);
  on("btnHash", "click", onHash);
  on("btnSign", "click", onSign);
  on("btnIssue", "click", onIssue);
  on("btnDownloadCred", "click", () => {
    const f = holderFile();
    download(`${f.credentialId}.json`, new Blob([JSON.stringify(f, null, 2)], { type: "application/json" }));
  });
  on("btnRevoke", "click", onRevoke);
  on("btnSetFee", "click", onSetFee);
  on("btnListIds", "click", onListIds);

  on("btnVerify", "click", onVerify);
  on("btnPaidVerify", "click", onPaidVerify);
  on("btnScanCam", "click", scanCamera);
  on("qrImage", "change", (e) => e.target.files[0] && scanImage(e.target.files[0]).finally(() => (e.target.value = "")));
  on("credFile", "change", (e) => e.target.files[0] && loadCredFile(e.target.files[0]).finally(() => (e.target.value = "")));

  on("btnMakeQr", "click", makeQr);
  on("btnDownloadQr", "click", () => {
    const c = $("qrCanvasWrap").querySelector("canvas");
    if (!c) throw new Error("Generate a QR first");
    c.toBlob((b) => download(`${$("hId").value.trim() || "credential"}-qr.png`, b));
  });
  on("btnQrOnchain", "click", qrOnchain);
  $("btnClearLog").addEventListener("click", () => ($("log").innerHTML = ""));

  await guard(initReadOnly);
  autoLoadContract();
}

// Errors already reported by sendTx are not logged twice.
window.addEventListener("unhandledrejection", (e) => {
  if (!e.reason?.handled) log(describeError(e.reason), "err");
});

main().catch((e) => log(describeError(e), "err"));

// Expose for debugging in the browser console.
window.__cred = { S, ethers, FIELDS };
