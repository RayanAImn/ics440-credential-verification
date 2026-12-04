// Copies the compiled ABI and bytecode into frontend/contract.json so the web page
// can talk to (and deploy) the contract. Run after `npx hardhat compile`.
const fs = require("fs");
const path = require("path");

const artifact = require("../artifacts/contracts/CredentialRegistry.sol/CredentialRegistry.json");
const out = path.join(__dirname, "..", "frontend", "contract.json");
fs.writeFileSync(
  out,
  JSON.stringify({ contractName: artifact.contractName, abi: artifact.abi, bytecode: artifact.bytecode }, null, 2)
);
console.log("Wrote", out);
