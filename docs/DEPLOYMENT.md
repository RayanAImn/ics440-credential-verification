# Deployment Guide (Sepolia)

Step-by-step instructions for putting the `CredentialRegistry` contract on the Sepolia test network and running the
website against it. Total time: about 20 minutes, most of it waiting for the faucet.

> **Never** type, paste, screenshot or record your MetaMask recovery phrase or private key. Nothing in these steps
> needs them.

---

## What you need

| Item | Notes |
| --- | --- |
| Google Chrome (or Edge/Brave) | MetaMask runs as a browser extension |
| MetaMask extension | https://metamask.io |
| Node.js 18 or newer | Check with `node -v` |
| This repository | https://github.com/RayanAImn/ics440-credential-verification |
| Both members' KFUPM IDs and the group number | For the group parameters (Section 5 of the brief) |

---

## Step 1: Set up MetaMask

1. Install MetaMask in Chrome and create a wallet (or open your existing one).
2. Click the **network selector** (top left) and turn on **Show test networks**.
3. Select **Sepolia**.
4. You should now have **Account 1**. This will be the **institution (registrar) wallet**: whoever deploys the
   contract is the only account allowed to issue and revoke credentials.
5. Click the account menu, then **Add account**, to create **Account 2**. You will use it as:
   - the **credential holder** (the student's wallet address), and
   - the **unauthorized wallet** in demo step 6 (access control test).

---

## Step 2: Get free Sepolia test ETH

1. Copy the address of **Account 1** (click the account name in MetaMask).
2. Open the Google Cloud faucet: https://cloud.google.com/application/web3/faucet/ethereum/sepolia
3. Paste the address and request ETH. Wait until it appears in MetaMask (usually under a minute).
4. If that faucet refuses, try another one, for example:
   - https://www.alchemy.com/faucets/ethereum-sepolia
   - https://www.infura.io/faucet/sepolia
5. From Account 1, **send about 0.01 Sepolia ETH to Account 2**, so Account 2 can pay gas for the access-control
   test and the paid verification.

About **0.05 Sepolia ETH** in Account 1 is more than enough for deploying and the whole demo.

---

## Step 3: Install and test the project

Open PowerShell in the project folder:

```powershell
cd ics440-credential-verification
```

```powershell
npm install
```

```powershell
npm run compile
```

```powershell
npm test
```

You should see **27 passing**.

---

## Step 4: Set your group parameters

Group 8 (already done, `frontend/group.json` holds these values):

```powershell
node scripts/derive-params.mjs 8 202267880 202249320
```

Example output:

```
Sorted IDs        : 202249320, 202267880
Hashed string     : "202249320202267880"
keccak256         : 0x5c20fe9224dfeeafe53559fdb81b29331c11732061a9bfbdf9722d5af1500acb
instCode          : 5c20fe92
Institution name  : KFUPM-5c20fe92
Assigned program  : 8 mod 5 = 3 -> Software Engineering
Wrote ...\frontend\group.json
```

**Save this output** (copy it or take a screenshot). The report and the video both need these values and how they
were derived.

---

## Step 5: Start the website

```powershell
npm run serve
```

Leave this window open. Open **http://localhost:8080** in Chrome (the browser with MetaMask).

Check that:
- the yellow "placeholder IDs" banner is **gone** (if it is still there, redo Step 4 and refresh), and
- the **Deployment** tab, "Group parameters" card, shows **your** instCode, institution name and program.

---

## Step 6: Deploy the contract

1. In MetaMask, make sure **Sepolia** and **Account 1** are selected.
2. On the page, click **Connect MetaMask** (top right) and approve the connection.
   The top bar should show **Sepolia (11155111)**.
3. On the **Deployment** tab, check the **Verification fee (ETH)** box (default `0.0001`).
4. Click **Deploy new contract with these parameters**.
5. MetaMask opens: check that the network is Sepolia and click **Confirm**.
6. Wait 15 to 30 seconds. The activity log at the bottom shows:
   - `Deployment sent: 0x...` (with an **explorer** link), then
   - `Contract deployed at 0x...`
7. The "Deployed contract" card now fills in: network, contract address, institution name, instCode, assigned
   program, institution wallet (= Account 1), fee, and a green line saying
   **"Matches the parameters derived from the group's IDs."**

**Copy the contract address.**

---

## Step 7: Save the contract address in the project

The page remembers the address in this browser only. To make it permanent (other browsers, your partner, a hosted
copy), put it in `frontend/group.json`:

```json
"11155111": {
  "name": "Sepolia",
  "explorer": "https://sepolia.etherscan.io",
  "rpcUrl": "https://ethereum-sepolia-rpc.publicnode.com",
  "contractAddress": "0xYOUR_CONTRACT_ADDRESS"
}
```

Then commit and push:

```powershell
git add frontend/group.json
```

```powershell
git commit -m "Set group parameters and Sepolia contract address"
```

```powershell
git push
```

---

## Step 8: Check the contract on Etherscan

1. Click the contract address link on the Deployment tab, or open
   `https://sepolia.etherscan.io/address/0xYOUR_CONTRACT_ADDRESS`.
2. You should see the **Contract Creation** transaction from Account 1.

### Recommended: verify the source code on Etherscan

This makes the **Contract** tab readable, so the instructor can see `institutionName`, `instCode` and
`assignedProgram` directly on Etherscan (useful for the report screenshot required by Section 5).

1. On the contract page, open the **Contract** tab and click **Verify and Publish**.
2. Choose:
   - Compiler type: **Solidity (Single file)**
   - Compiler version: **v0.8.24**
   - License: **MIT**
3. Paste the full contents of `contracts/CredentialRegistry.sol`.
4. Settings (these must match how the page's bytecode was compiled):
   - Optimization: **Yes**, runs **200**
   - EVM version: **paris**
5. Constructor arguments are usually detected automatically. If Etherscan asks for them, they are the
   ABI-encoded values of `(institutionName, instCode, assignedProgram, fee in wei)`.
6. Submit. Afterwards, **Contract > Read Contract** shows `institutionName`, `instCode`, `assignedProgram`,
   `institution` and the other values.

---

## Step 9: Issue the first real credential (smoke test)

1. **Institution** tab, with **Account 1** selected in MetaMask.
2. Click **Fill sample** (fictional data, already using your assigned program).
3. Paste **Account 2's address** into **Holder wallet address**.
4. Click **1. Compute salted hash**, then **2. Sign hash (MetaMask)** and approve the signature request.
   "Recovered signer" should say **= institution**.
5. Click **3. Issue on-chain** and confirm in MetaMask. Wait for "confirmed in block ...".
6. Click **Download holder credential file (.json)**.
7. **Verifier** tab: **Load holder file (.json)**, then **Verify (free, read-only)**.
   Expected: **AUTHENTIC AND VALID** with six green checks.

If this works, the deployment is done. The full demo sequence (tampering, unknown ID, access control, revoke, QR,
fee) is in the "Demo script" table of `README.md`.

---

## Alternative: deploy with Remix instead of the page

Use this only if the page's Deploy button does not work for you.

1. Open https://remix.ethereum.org and create `CredentialRegistry.sol` with the contents of
   `contracts/CredentialRegistry.sol`.
2. **Solidity compiler** tab: version **0.8.24**, open **Advanced configurations**, enable optimization
   (**200** runs), EVM version **paris**, then **Compile**.
3. **Deploy & run** tab: Environment **Injected Provider - MetaMask** (Sepolia, Account 1).
4. Next to **Deploy**, enter the constructor arguments from Step 4, for example:
   - `_institutionName`: `KFUPM-5c20fe92`
   - `_instCode`: `5c20fe92`
   - `_assignedProgram`: `Software Engineering`
   - `_verificationFee`: `100000000000000` (0.0001 ETH in wei)
5. Click **Deploy**, confirm in MetaMask, copy the deployed address, and continue from **Step 7**.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Page shows "MetaMask not found" | Open the page in the browser where MetaMask is installed, through `http://localhost:8080` (not by double-clicking the HTML file) |
| Top bar shows the wrong network | Switch MetaMask to Sepolia; the page reloads automatically |
| Deploy fails with `BadParameters` | The institution name must be exactly `KFUPM-` + instCode, and instCode must be 8 characters. Redo Step 4 |
| "insufficient funds" | Get more test ETH (Step 2) |
| Transaction pending for a long time | Sepolia is sometimes slow; wait, or use MetaMask's **Speed up** |
| `NotInstitution(0x...)` when issuing | You are on Account 2. Switch MetaMask back to Account 1 (the deployer) |
| `InvalidSignature(0x...)` when issuing | The hash was signed by a different account than the one sending. Sign and issue from Account 1 |
| "Sign the current data first" | You edited the form after signing. Click **2. Sign hash** again |
| Old contract still loads | Paste the new address into **Contract address** and click **Load** |
| Changes to the page do not show | Hard refresh with Ctrl+F5 |

---

## Checklist

- [ ] MetaMask on Sepolia, with Account 1 (institution) and Account 2 (holder / unauthorized)
- [ ] Both accounts have Sepolia ETH
- [ ] `npm test` shows 27 passing
- [ ] `derive-params.mjs` run with the real IDs and group number, output saved
- [ ] Contract deployed from Account 1, address copied
- [ ] Address saved in `frontend/group.json`, committed and pushed
- [ ] Contract opened on Sepolia Etherscan (source verified, recommended)
- [ ] First credential issued and verified as AUTHENTIC AND VALID
