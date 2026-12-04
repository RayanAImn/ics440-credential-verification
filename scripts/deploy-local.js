// Deploys to the local Hardhat node with the parameters in frontend/group.json
// and stores the address there. Usage: npx hardhat run scripts/deploy-local.js --network localhost
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

async function main() {
  const groupPath = path.join(__dirname, "..", "frontend", "group.json");
  const g = JSON.parse(fs.readFileSync(groupPath, "utf8"));
  const [institution] = await ethers.getSigners();
  const F = await ethers.getContractFactory("CredentialRegistry", institution);
  const c = await F.deploy(g.institutionName, g.instCode, g.assignedProgram, ethers.parseEther(g.verificationFeeEth || "0"));
  await c.waitForDeployment();
  const addr = await c.getAddress();
  const chainId = String((await ethers.provider.getNetwork()).chainId);
  g.networks[chainId] = { ...(g.networks[chainId] || {}), contractAddress: addr };
  fs.writeFileSync(groupPath, JSON.stringify(g, null, 2));
  console.log(`Deployed ${g.institutionName} to ${addr} on ${network.name} (chainId ${chainId}); institution ${institution.address}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
