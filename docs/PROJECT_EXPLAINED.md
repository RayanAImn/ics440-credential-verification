# The Project Explained From Scratch

A plain-language explanation of the Decentralized Academic Credential Verification project: what a blockchain is,
what Sepolia is, and how the pieces of this project fit together.

---

## 1. The problem

A student says, "I graduated from KFUPM with a 3.7 GPA," and shows a paper. The employer has no easy way to know
it's real. Today they have to email the university and wait days. Fake degrees are easy to make.

**Goal:** let anyone check a degree in seconds, without trusting the student and without calling the university.

---

## 2. What a blockchain is

Picture a **notebook** with three rules:

- **Thousands of copies** of it sit on computers around the world.
- Anyone can **read** it.
- You can **add** a new line, but **nobody can erase or change** old lines. If someone edits their copy, it no
  longer matches the thousands of others, so everyone ignores it.

That notebook is a blockchain. Its value is that **nobody controls it**: not the student, not the employer, not even
the university. Everyone can trust what's written in it.

---

## 3. Ethereum and smart contracts

**Ethereum** is one such notebook, with a special feature: you can put a **program** inside it. That program is a
**smart contract**.

Once a smart contract is placed in the notebook:

- Its rules **run exactly as written**, every time, and nobody can secretly change them.
- It can **store data**.

Our contract has rules like:

- "Only the university's wallet may add a degree."
- "Anyone may check a degree."

The language for writing smart contracts is **Solidity**. That's the `contracts/CredentialRegistry.sol` file.

---

## 4. Sepolia

The real Ethereum uses **real money**: every write costs a fee in ETH, which is worth real dollars.

**Sepolia is a practice copy of Ethereum.** It works the same way, but its ETH is free from "faucets" and worth
nothing. Students and developers use it for testing.

Is Sepolia the "backend"? Roughly, yes:

| A normal backend (a server) | Sepolia (a blockchain) |
| --- | --- |
| Holds the data and the logic | Same: our contract holds the data and the rules |
| Owned by one company, which can change or delete data | Nobody owns it, nothing can be secretly changed |
| You rent it or host it yourself | You don't host anything. You "deploy" (upload) the contract once, and it lives there permanently |
| Writes are free | Every write costs a small fee ("gas"), paid in test ETH |
| Private | Everyone can see everything, on Etherscan |

**Etherscan** (https://sepolia.etherscan.io) is a website for looking inside that notebook: every contract, every
transaction. That's where the instructor will check your work.

---

## 5. MetaMask, the wallet

**MetaMask** is a browser extension that works like your **ID card plus a stamp**:

- It gives you an **address** (like `0xf39F...2266`). That's your identity on the blockchain.
- It holds a secret **private key** that only you have. With it, you can **sign** things, like stamping a document
  with a stamp only you own.
- Every time the website wants to write to the blockchain, MetaMask pops up and asks you to **confirm**.

In the project, the **university's wallet** is the MetaMask account that deploys the contract. Only that account
can issue or revoke degrees.

---

## 6. The hash, a fingerprint

A **hash** turns any text into a fixed-length code:

```
"Lina | Software Engineering | GPA 3.72"  ->  0x7577cc55...
"Lina | Software Engineering | GPA 3.92"  ->  0xeb8666d8...   (completely different)
```

- The same input always gives the same fingerprint.
- Change **one character** and the fingerprint is totally different.
- You **can't go backwards** from the fingerprint to the data.

So we store **only the fingerprint** on the blockchain, never the student's name or GPA. That keeps the data private
while still letting anyone check it.

The project uses the **keccak256** hash function, and adds your group's **instCode** to the start of the data
before hashing (a "salt"), so your fingerprints can never match another group's.

---

## 7. The full story: student Lina

### Step 1: the university issues her degree

1. The registrar opens our website and types Lina's data.
2. The website computes the **fingerprint** of that data.
3. The registrar's MetaMask **signs** the fingerprint (the university's stamp).
4. The website sends the fingerprint and signature to the **smart contract on Sepolia**. MetaMask asks to confirm,
   and a small test fee is paid.
5. The contract checks that the sender is the university wallet and that the stamp is real, then saves it
   permanently.
6. Lina gets a file containing her data (like a digital diploma) and a **QR code**.

### Step 2: an employer checks it

1. Lina gives the employer her file, or the employer scans her QR code.
2. The employer opens our website, which computes the fingerprint **again** from the data Lina showed.
3. The website asks the contract: "Does this ID exist? Is it still active? Does this fingerprint match yours?"
4. The result:

| Situation | Result |
| --- | --- |
| Everything matches | **AUTHENTIC** |
| Lina changed her GPA | The fingerprint is different, so **TAMPERED** |
| The university cancelled the degree | **REVOKED** |
| The ID was never issued | **NOT FOUND** |

Nobody had to call the university.

---

## 8. How the pieces connect

```
 You (in the browser)
        |
        v
 +-----------------+   "please sign / send"   +----------+
 |  Our website    | -----------------------> | MetaMask |  (your identity + stamp)
 |  (HTML/JS)      |                          +----+-----+
 +-----------------+                               | signed transaction
                                                   v
                                  +--------------------------------+
                                  |  Sepolia blockchain            |
                                  |   +- Our smart contract        |  <- the "backend"
                                  |      (stores fingerprints,     |
                                  |       enforces the rules)      |
                                  +--------------------------------+
                                                   ^
                                  Etherscan: anyone can look inside
```

The **website** can run on your own PC (`localhost`) or be hosted somewhere like Vercel. Either way, it talks to the
same contract on Sepolia. Hosting the website is optional; deploying the contract to Sepolia is required.

---

## 9. What was built, mapped to this

| What was made | Its role in the story |
| --- | --- |
| **Smart contract** (`contracts/CredentialRegistry.sol`) | The rules and storage that live on Sepolia |
| **Website** (`frontend/`) | The screens the registrar and employer use |
| **Hash and signature code** (`frontend/credential.js`) | Makes the fingerprint and checks the stamp |
| **Parameter script** (`scripts/derive-params.mjs`) | Turns your KFUPM IDs into your unique group code (instCode), which the brief requires so no two groups have the same contract |
| **Tests** (`test/CredentialRegistry.test.js`) | 27 automatic checks proving every rule works |
| **README** and **DEPLOYMENT.md** | Setup steps, deployment steps, and the demo script for the video |

### The website's four tabs

| Tab | Who uses it | What it does |
| --- | --- | --- |
| **1. Deployment** | Everyone | Shows the contract, network, university wallet and group parameters; can deploy the contract |
| **2. Institution** | University | Fill student data, compute the hash, sign it, issue, revoke |
| **3. Verifier** | Employer | Enter or scan an ID, enter the data, get AUTHENTIC / TAMPERED / REVOKED / NOT FOUND, plus the history |
| **4. Holder QR** | Student | Makes the QR code to share |

### The contract's main functions

| Function | Who can call it | What it does |
| --- | --- | --- |
| `issueCredential` | University only | Stores a new credential after checking the signature |
| `revokeCredential` | University only | Cancels a credential but keeps its record |
| `verifyCredential` | Anyone, free | Answers: exists? still active? data matches? |
| `getCredentialDetails` | Anyone | Shows issue date, issuer, holder, status |
| `verifyByQRCode` | Anyone | Bonus: checks a credential from its QR code |
| `requestVerification` | Anyone, pays a small fee | Bonus: permanent on-chain record of the check; fee goes to the university |

---

## 10. Where things stand

So far, everything was tested on a **fake blockchain on your own PC** (Hardhat, chain ID 31337), and every demo step
worked. The next step is to put the contract on **Sepolia**, the real public test network, so the instructor can see
it. Follow `DEPLOYMENT.md` for that.
