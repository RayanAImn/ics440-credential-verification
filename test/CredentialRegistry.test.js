// Tests follow the demo sequence in "ICS440_Project_Demo_and_Presentation.pdf", Part B.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const path = require("path");
const { pathToFileURL } = require("url");

const SAMPLE_IDS = ["202267880", "202249320"]; // Group 8 members (unsorted on purpose)
const SAMPLE_GROUP = 8; // 8 mod 5 = 3 = Software Engineering
const FEE = ethers.parseEther("0.001");

describe("CredentialRegistry", function () {
  let C; // shared credential helpers (frontend/credential.js)
  let params, registry, institution, student, verifier, attacker;
  let data, hash, signature;

  before(async function () {
    C = await import(pathToFileURL(path.join(__dirname, "..", "frontend", "credential.js")).href);
  });

  beforeEach(async function () {
    [institution, student, verifier, attacker] = await ethers.getSigners();
    params = C.deriveParams(ethers, SAMPLE_IDS, SAMPLE_GROUP);

    const Factory = await ethers.getContractFactory("CredentialRegistry", institution);
    registry = await Factory.deploy(params.institutionName, params.instCode, params.assignedProgram, FEE);
    await registry.waitForDeployment();

    data = {
      credentialId: `${params.institutionName}-2026-0001`,
      studentName: "Sara Example",
      studentId: "S-0001",
      program: params.assignedProgram,
      degree: "BSc",
      graduationDate: "2026-06-15",
      gpa: "3.72",
    };
    hash = C.credentialHash(ethers, params.instCode, data);
    signature = await C.signCredentialHash(ethers, institution, hash);
  });

  async function issue(d = data, h = hash, sig = signature) {
    return registry.connect(institution).issueCredential(d.credentialId, h, student.address, sig);
  }

  describe("Group-specific parameters (Section 5)", function () {
    it("derives instCode, name and program deterministically", function () {
      const expectedFull = ethers.keccak256(ethers.toUtf8Bytes("202249320202267880"));
      expect(params.instCode).to.equal(expectedFull.slice(2, 10));
      expect(params.instCode).to.equal("5c20fe92");
      expect(params.institutionName).to.equal("KFUPM-" + params.instCode);
      expect(params.assignedProgram).to.equal("Software Engineering");
      // ID order given does not matter: IDs are sorted first
      expect(C.deriveParams(ethers, [...SAMPLE_IDS].reverse(), SAMPLE_GROUP).instCode).to.equal(params.instCode);
    });

    it("stores the parameters in the deployed contract", async function () {
      expect(await registry.institutionName()).to.equal(params.institutionName);
      expect(await registry.instCode()).to.equal(params.instCode);
      expect(await registry.assignedProgram()).to.equal("Software Engineering");
      expect(await registry.institution()).to.equal(institution.address);
    });

    it("rejects a name that does not match KFUPM-<instCode>", async function () {
      const Factory = await ethers.getContractFactory("CredentialRegistry");
      await expect(Factory.deploy("KFUPM-deadbeef", params.instCode, "Computer Science", 0)).to.be.revertedWithCustomError(
        Factory,
        "BadParameters"
      );
      await expect(Factory.deploy("KFUPM-abc", "abc", "Computer Science", 0)).to.be.revertedWithCustomError(
        Factory,
        "BadParameters"
      );
    });

    it("salts the hash with instCode: same data, other group, different hash", function () {
      const other = C.deriveParams(ethers, ["201900001", "201900002"], SAMPLE_GROUP);
      expect(C.credentialHash(ethers, other.instCode, data)).to.not.equal(hash);
      expect(C.credentialPreimage(params.instCode, data).startsWith(params.instCode + "|")).to.equal(true);
    });

    it("on-chain computeCredentialHash matches the off-chain hash", async function () {
      const preimage = C.credentialPreimage(params.instCode, data);
      const rest = preimage.slice(params.instCode.length + 1);
      expect(await registry.computeCredentialHash(rest)).to.equal(hash);
    });
  });

  describe("Issue a credential", function () {
    it("records hash, issuer, holder, issue date and Active status, and emits an event", async function () {
      const tx = await issue();
      const receipt = await tx.wait();
      const block = await ethers.provider.getBlock(receipt.blockNumber);

      await expect(tx)
        .to.emit(registry, "CredentialIssued")
        .withArgs(data.credentialId, data.credentialId, hash, student.address, institution.address, block.timestamp);

      const d = await registry.getCredentialDetails(data.credentialId);
      expect(d.credentialHash).to.equal(hash);
      expect(d.holder).to.equal(student.address);
      expect(d.issuer).to.equal(institution.address);
      expect(d.issueDate).to.equal(block.timestamp);
      expect(d.revokeDate).to.equal(0);
      expect(d.status).to.equal("Active");
      expect(d.signature).to.equal(signature);
      expect(await registry.totalIssued()).to.equal(1);
    });

    it("rejects a duplicate credential ID", async function () {
      await issue();
      await expect(issue()).to.be.revertedWithCustomError(registry, "CredentialAlreadyExists");
    });

    it("rejects a signature that was not made by the institution wallet", async function () {
      const badSig = await C.signCredentialHash(ethers, attacker, hash);
      await expect(issue(data, hash, badSig))
        .to.be.revertedWithCustomError(registry, "InvalidSignature")
        .withArgs(attacker.address);
    });

    it("rejects a signature over a different hash", async function () {
      const otherHash = C.credentialHash(ethers, params.instCode, { ...data, gpa: "4.00" });
      await expect(issue(data, otherHash, signature)).to.be.revertedWithCustomError(registry, "InvalidSignature");
    });

    it("rejects empty ID, zero hash and zero holder", async function () {
      await expect(registry.issueCredential("", hash, student.address, signature)).to.be.revertedWithCustomError(
        registry,
        "EmptyCredentialId"
      );
      await expect(
        registry.issueCredential("X", ethers.ZeroHash, student.address, signature)
      ).to.be.revertedWithCustomError(registry, "ZeroHash");
      await expect(registry.issueCredential("X", hash, ethers.ZeroAddress, signature)).to.be.revertedWithCustomError(
        registry,
        "ZeroHolder"
      );
    });
  });

  describe("Verify", function () {
    beforeEach(async function () {
      await issue();
    });

    it("succeeds for the original data", async function () {
      const presented = C.credentialHash(ethers, params.instCode, data);
      const [exists, isValid, hashMatches] = await registry.connect(verifier).verifyCredential(data.credentialId, presented);
      expect([exists, isValid, hashMatches]).to.deep.equal([true, true, true]);
    });

    it("the stored signature recovers to the registered institution (off-chain and on-chain)", async function () {
      const d = await registry.getCredentialDetails(data.credentialId);
      expect(C.recoverCredentialSigner(ethers, d.credentialHash, d.signature)).to.equal(institution.address);
      expect(await registry.recoverSigner(d.credentialHash, d.signature)).to.equal(await registry.institution());
    });

    it("detects tampering with one field (GPA, then graduation date)", async function () {
      for (const change of [{ gpa: "3.92" }, { graduationDate: "2025-06-15" }]) {
        const tampered = C.credentialHash(ethers, params.instCode, { ...data, ...change });
        const [exists, isValid, hashMatches] = await registry.verifyCredential(data.credentialId, tampered);
        expect([exists, isValid, hashMatches]).to.deep.equal([true, true, false]);
      }
    });

    it("normalises GPA formatting so 3.7 and 3.70 hash the same", function () {
      const a = C.credentialHash(ethers, params.instCode, { ...data, gpa: "3.7" });
      const b = C.credentialHash(ethers, params.instCode, { ...data, gpa: "3.70" });
      expect(a).to.equal(b);
    });

    it("reports an unknown ID as not existing", async function () {
      const [exists, isValid, hashMatches] = await registry.verifyCredential("NO-SUCH-ID", hash);
      expect([exists, isValid, hashMatches]).to.deep.equal([false, false, false]);
      const d = await registry.getCredentialDetails("NO-SUCH-ID");
      expect(d.status).to.equal("NotFound");
      expect(d.issuer).to.equal(ethers.ZeroAddress);
    });
  });

  describe("Access control", function () {
    beforeEach(async function () {
      await issue();
    });

    it("an unauthorized wallet cannot issue a new credential", async function () {
      const newData = { ...data, credentialId: `${params.institutionName}-2026-0099` };
      const h = C.credentialHash(ethers, params.instCode, newData);
      const sig = await C.signCredentialHash(ethers, attacker, h);
      await expect(registry.connect(attacker).issueCredential(newData.credentialId, h, attacker.address, sig))
        .to.be.revertedWithCustomError(registry, "NotInstitution")
        .withArgs(attacker.address);
      expect((await registry.getCredentialDetails(newData.credentialId)).status).to.equal("NotFound");
      expect(await registry.totalIssued()).to.equal(1);
    });

    it("an unauthorized wallet cannot revoke an active credential", async function () {
      await expect(registry.connect(attacker).revokeCredential(data.credentialId))
        .to.be.revertedWithCustomError(registry, "NotInstitution")
        .withArgs(attacker.address);
      expect((await registry.getCredentialDetails(data.credentialId)).status).to.equal("Active");
    });

    it("an unauthorized wallet cannot change the fee", async function () {
      await expect(registry.connect(attacker).setVerificationFee(0)).to.be.revertedWithCustomError(
        registry,
        "NotInstitution"
      );
    });
  });

  describe("Revoke", function () {
    beforeEach(async function () {
      await issue();
    });

    it("invalidates the credential while keeping its history", async function () {
      const tx = await registry.connect(institution).revokeCredential(data.credentialId);
      const block = await ethers.provider.getBlock((await tx.wait()).blockNumber);
      await expect(tx)
        .to.emit(registry, "CredentialRevoked")
        .withArgs(data.credentialId, data.credentialId, institution.address, block.timestamp);

      const [exists, isValid, hashMatches] = await registry.verifyCredential(data.credentialId, hash);
      expect([exists, isValid, hashMatches]).to.deep.equal([true, false, true]);

      const d = await registry.getCredentialDetails(data.credentialId);
      expect(d.status).to.equal("Revoked");
      expect(d.credentialHash).to.equal(hash);
      expect(d.issuer).to.equal(institution.address);
      expect(d.revokeDate).to.equal(block.timestamp);
      expect(await registry.totalRevoked()).to.equal(1);
    });

    it("cannot revoke twice or revoke an unknown ID", async function () {
      await registry.revokeCredential(data.credentialId);
      await expect(registry.revokeCredential(data.credentialId)).to.be.revertedWithCustomError(
        registry,
        "CredentialAlreadyRevoked"
      );
      await expect(registry.revokeCredential("NO-SUCH-ID")).to.be.revertedWithCustomError(registry, "CredentialNotFound");
    });

    it("a revoked ID cannot be re-issued", async function () {
      await registry.revokeCredential(data.credentialId);
      await expect(issue()).to.be.revertedWithCustomError(registry, "CredentialAlreadyExists");
    });
  });

  describe("Extension: QR code verification", function () {
    beforeEach(async function () {
      await issue();
    });

    it("resolves a QR payload and verifies it", async function () {
      const payload = C.qrPayload(params.institutionName, data.credentialId);
      expect(C.parseQrPayload(payload).credentialId).to.equal(data.credentialId);
      const r = await registry.verifyByQRCode(payload, hash);
      expect(r.credentialId).to.equal(data.credentialId);
      expect([r.exists, r.isValid, r.hashMatches]).to.deep.equal([true, true, true]);
    });

    it("rejects a QR code from another institution", async function () {
      await expect(registry.verifyByQRCode(`KFUPM-00000000|${data.credentialId}`, hash)).to.be.revertedWithCustomError(
        registry,
        "WrongInstitutionInQR"
      );
    });

    it("rejects malformed QR payloads", async function () {
      for (const bad of ["no-separator", "|onlyid", `${params.institutionName}|`]) {
        await expect(registry.verifyByQRCode(bad, hash)).to.be.revertedWithCustomError(registry, "InvalidQRPayload");
      }
    });
  });

  describe("Extension: paid verification request", function () {
    beforeEach(async function () {
      await issue();
    });

    it("transfers the fee to the institution and records the check on-chain", async function () {
      const tx = registry.connect(verifier).requestVerification(data.credentialId, hash, { value: FEE });
      await expect(tx).to.changeEtherBalances([verifier, institution, registry], [-FEE, FEE, 0]);
      await expect(tx)
        .to.emit(registry, "VerificationRequested")
        .withArgs(data.credentialId, data.credentialId, verifier.address, true, true, true, FEE);
      expect(await registry.totalPaidVerifications()).to.equal(1);
    });

    it("rejects a wrong fee", async function () {
      await expect(
        registry.connect(verifier).requestVerification(data.credentialId, hash, { value: FEE - 1n })
      ).to.be.revertedWithCustomError(registry, "IncorrectFee");
      await expect(registry.connect(verifier).requestVerification(data.credentialId, hash)).to.be.revertedWithCustomError(
        registry,
        "IncorrectFee"
      );
    });

    it("the institution can change the fee", async function () {
      await expect(registry.setVerificationFee(0)).to.emit(registry, "VerificationFeeChanged").withArgs(FEE, 0);
      await expect(registry.connect(verifier).requestVerification(data.credentialId, hash)).to.not.be.reverted;
    });
  });
});
