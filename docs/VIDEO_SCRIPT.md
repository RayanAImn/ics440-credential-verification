# Video script: ICS440_Group08_DemoPresentation.mp4

Target length **11–12 minutes**: Part A (slides) about 4.5 minutes, Part B (demo) about 7 minutes.
Slides: `report/ICS440_Group08_Slides.pdf`. **F** = Faisal Bayounis (202267880), **R** = Rayan Mudhayiq (202249320).
Each speaker says their name the first time they speak. The report's run used IDs `-0001`/`-0002`; on the same contract, **Fill sample** moves on to the next unused IDs, so the video uses new ones (A and B below). Rewrite lines in your own words: the brief grades each
member's understanding.

Before recording:
- Run `npm run serve` and open http://localhost:8080 in Chrome with MetaMask on **Sepolia**.
- In MetaMask, Account 1 = institution, Account 2 = holder / unauthorized wallet (both have test ETH).
- Zoom Chrome to about 125% so the screen text is readable. Hide bookmarks and other tabs.
- Never show the MetaMask recovery phrase or private key.
- You may cut the waiting time for each transaction, but keep the order of the steps.

---

## Part A: slides (about 4.5 min)

| Slide | Speaker | Time | What to say |
| --- | --- | --- | --- |
| 1 Title | F | 0:30 | "Hi, I'm Faisal Bayounis, 202267880." Then R: "I'm Rayan Mudhayiq, 202249320." F: "We're Group 8, and our project is a decentralized academic credential verification system on the Sepolia testnet. Rayan built the smart contract, the web frontend, and the hashing and signing module. I derived our group parameters, built the sample dataset, deployed and tested on Sepolia, and wrote the report and security analysis." |
| 2 Problem | F | 0:30 | Checking a degree today means emailing the registrar and waiting, and forged certificates are cheap. There are three parties who don't trust each other. Our system lets anyone check, in seconds, that a credential is authentic, still valid and unaltered, without putting student data on-chain. |
| 3 Architecture | R | 0:45 | Walk through the diagram: the registrar uses MetaMask Account 1, our HTML/JS page uses ethers.js, and the contract lives on Sepolia. The holder keeps the raw data in a JSON file plus a QR code. The verifier needs no wallet for a free check. Read the on-chain vs off-chain table. |
| 4 Contract | R | 0:45 | issueCredential and revokeCredential are institution-only, using the onlyInstitution modifier and the immutable deployer address. verifyCredential is free and returns exists, isValid and hashMatches. getCredentialDetails gives the metadata. Revocation keeps the record. Events let us rebuild the history. |
| 5 Crypto | R | 0:45 | Fixed field order and normalised GPA and date, so the bytes are always identical. instCode is prepended, then keccak256. The registrar signs the 32-byte hash with MetaMask (EIP-191), and the contract runs ecrecover and rejects any signer that isn't the institution. Changing one character gives a totally different hash. |
| 6 Parameters | F | 0:40 | Sort our IDs, concatenate them to 202249320202267880, take keccak256, and the first 8 hex characters give 5c20fe92. The name is KFUPM-5c20fe92. 8 mod 5 = 3, which is Software Engineering, used in all our sample credentials. The constructor rejects any name that doesn't match. |
| 7 Results | F | 0:30 | 27 automated tests pass. Name the challenges on the slide (byte-exact encoding, signing the raw 32 bytes, decoding custom errors). |
| 8 Security | F | 0:40 | Trust assumption: we prove the registrar's key issued the record, not that the record is true, and a stolen key is the main risk. Public salt: it separates groups but doesn't hide data, because GPA and dates are guessable. A secret nonce per credential would fix that. Mention one limitation. |
| 9 Demo | R | 0:05 | "Now the live demo on Sepolia." |

## Part B: demo (about 7 min)

| Step | Speaker | What to do on screen | What to say it proves |
| --- | --- | --- | --- |
| 1 Identify deployment | R | Deployment tab: point at network Sepolia (11155111), contract address, institution wallet, name `KFUPM-5c20fe92`, instCode, program, and the green "matches" line. Click the contract link to open Etherscan (Read Contract shows institutionName and instCode). | The values are read from the deployed contract and match our derived parameters. |
| 2 Issue | R | Institution tab, Account 1: **Fill sample** (next fictional student from the dataset, Software Engineering). Call this ID **A**. Paste Account 2 as the holder. **1. Compute salted hash**: show the preimage starting `5c20fe92|`. **2. Sign hash**: MetaMask signature, "Recovered signer = institution". **3. Issue on-chain**: confirm, wait, and show the tx link, stored hash, issuer, holder, issue date and **Active**. Click **Download holder credential file**. | Only the hash and signature go on-chain, and the issuer is the institution wallet. |
| 3 Verify | F | Verifier tab: **Load holder file**, then **Verify**. Show **AUTHENTIC AND VALID** and the six checks, including "signature signer = institution" (off-chain and on-chain). Open the issue tx from the history list on Etherscan. | Exists, active, hash matches; the signature check and the issue confirmation are separate pieces of evidence. |
| 4 Tamper | F | Change the GPA (e.g. +0.20, same ID), then **Verify**. The computed hash differs from the stored one: **TAMPERED**. Change it back. | A one-field change breaks integrity. |
| 5 Unknown ID | F | Change the ID to `KFUPM-5c20fe92-2026-9999`, then **Verify**: **NOT FOUND**. Put ID A back. | Never-issued IDs are reported as such. |
| 6 Access control | R | Switch MetaMask to Account 2 (the badge shows "Not institution"). Institution tab: **Fill sample** (an unused ID, call it **B**), hash, then **Issue**: `NotInstitution(0x...)`. Revoke ID A: `NotInstitution`. Tick "send even if it will revert" to get the failed tx on Etherscan. Deployment tab: the issued/revoked counters are unchanged. | Only the institution can write; nothing was created or changed. |
| 7 Revoke | R | Switch back to Account 1, revoke ID A, and confirm. Verifier tab with the original data: **REVOKED**, the hash still matches, and the history shows issued + revoked. | Revocation invalidates the credential but keeps the record. |
| 8 Extensions | F | Issue ID B (Account 1). Holder QR tab: **Generate QR**, download it. Verifier tab: **Scan QR (image)**, which fills the ID. Holder tab: **Resolve and verify on-chain** (`verifyByQRCode`). Then Account 2: **Paid verification**, confirm 0.0001 ETH, and show on Etherscan that the fee went to the institution wallet. | QR lookup resolved on-chain; the verification fee is a real balance transfer. |
| Close | F + R | Back to the slides, or say one line each. | |

Export as MP4 named **ICS440_Group08_DemoPresentation.mp4**, upload it, and share a link that lets the instructor view **and
download** it. Test the link in a private window.
