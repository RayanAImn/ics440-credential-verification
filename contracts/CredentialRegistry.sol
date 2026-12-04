// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title  CredentialRegistry
 * @notice Decentralized Academic Credential Verification (ICS 440, Term 261).
 *
 *         The issuing institution (the deployer) records a cryptographic proof of
 *         each credential: a salted keccak256 hash of the credential data plus the
 *         institution's ECDSA signature over that hash. Raw student data never
 *         goes on-chain. Anyone can later check that a credential exists, is still
 *         active, and that the data they were shown hashes to the stored value.
 *
 *         Hash format (computed off-chain, see frontend/credential.js):
 *           keccak256( instCode | credentialID | studentName | studentId |
 *                      program | degree | graduationDate | gpa )
 *         where "|" is a literal separator and instCode is this contract's salt.
 *
 *         Signature: EIP-191 personal_sign of the 32-byte hash (what MetaMask
 *         produces for signMessage(bytes32)). It is checked on-chain at issue time
 *         and can be re-checked by any verifier off-chain or via recoverSigner().
 *
 *         Extensions (bonus):
 *           - verifyByQRCode: resolves a QR payload "KFUPM-<instCode>|<credentialID>".
 *           - requestVerification: paid, on-chain-recorded verification; the fee is
 *             transferred straight to the institution wallet.
 */
contract CredentialRegistry {
    // ------------------------------------------------------------------
    // Types
    // ------------------------------------------------------------------

    enum Status {
        None, // never issued
        Active,
        Revoked
    }

    struct Credential {
        bytes32 credentialHash;
        address holder;
        address issuer;
        uint64 issueDate;
        uint64 revokeDate;
        Status status;
        bytes signature;
    }

    // ------------------------------------------------------------------
    // Group-specific parameters (Section 5 of the project brief)
    // ------------------------------------------------------------------

    /// @notice Registered institution name, "KFUPM-" + instCode.
    string public institutionName;
    /// @notice First 8 hex chars of keccak256(sorted concatenated KFUPM IDs).
    string public instCode;
    /// @notice Degree program assigned to this group (group number mod 5).
    string public assignedProgram;

    /// @notice The institution (registrar) wallet. Only it may issue or revoke.
    address public immutable institution;
    /// @notice Block the contract was deployed in (lets the frontend scan events).
    uint256 public immutable deployBlock;

    /// @notice Fee in wei for an on-chain recorded verification request.
    uint256 public verificationFee;

    uint256 public totalIssued;
    uint256 public totalRevoked;
    uint256 public totalPaidVerifications;

    mapping(string => Credential) private credentials;
    string[] private credentialIds;

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    event CredentialIssued(
        string indexed credentialIdIndex,
        string credentialId,
        bytes32 credentialHash,
        address indexed holder,
        address indexed issuer,
        uint256 issueDate
    );

    event CredentialRevoked(
        string indexed credentialIdIndex,
        string credentialId,
        address indexed revokedBy,
        uint256 revokeDate
    );

    event VerificationRequested(
        string indexed credentialIdIndex,
        string credentialId,
        address indexed verifier,
        bool exists,
        bool isValid,
        bool hashMatches,
        uint256 feePaid
    );

    event VerificationFeeChanged(uint256 oldFee, uint256 newFee);

    // ------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------

    error NotInstitution(address caller);
    error EmptyCredentialId();
    error ZeroHash();
    error ZeroHolder();
    error CredentialAlreadyExists(string credentialId);
    error CredentialNotFound(string credentialId);
    error CredentialAlreadyRevoked(string credentialId);
    error InvalidSignature(address recovered);
    error InvalidQRPayload();
    error WrongInstitutionInQR();
    error IncorrectFee(uint256 sent, uint256 required);
    error FeeTransferFailed();
    error BadParameters();

    // ------------------------------------------------------------------
    // Constructor and access control
    // ------------------------------------------------------------------

    /**
     * @param _institutionName must equal "KFUPM-" + _instCode
     * @param _instCode        8 lowercase hex characters, no 0x prefix
     * @param _assignedProgram the group's assigned program from Appendix A
     * @param _verificationFee fee in wei for requestVerification (0 to disable charging)
     */
    constructor(
        string memory _institutionName,
        string memory _instCode,
        string memory _assignedProgram,
        uint256 _verificationFee
    ) {
        if (bytes(_instCode).length != 8) revert BadParameters();
        if (keccak256(bytes(_institutionName)) != keccak256(bytes(string.concat("KFUPM-", _instCode)))) {
            revert BadParameters();
        }
        if (bytes(_assignedProgram).length == 0) revert BadParameters();

        institutionName = _institutionName;
        instCode = _instCode;
        assignedProgram = _assignedProgram;
        verificationFee = _verificationFee;
        institution = msg.sender;
        deployBlock = block.number;
    }

    modifier onlyInstitution() {
        if (msg.sender != institution) revert NotInstitution(msg.sender);
        _;
    }

    // ------------------------------------------------------------------
    // Core functions
    // ------------------------------------------------------------------

    /**
     * @notice Record a new credential. Institution only.
     * @param credentialId   public identifier the holder shares with verifiers
     * @param credentialHash salted keccak256 hash of the credential data
     * @param holder         the student's wallet address
     * @param signature      institution's personal_sign signature over credentialHash
     */
    function issueCredential(
        string calldata credentialId,
        bytes32 credentialHash,
        address holder,
        bytes calldata signature
    ) external onlyInstitution {
        if (bytes(credentialId).length == 0) revert EmptyCredentialId();
        if (credentialHash == bytes32(0)) revert ZeroHash();
        if (holder == address(0)) revert ZeroHolder();
        if (credentials[credentialId].status != Status.None) revert CredentialAlreadyExists(credentialId);

        address signer = recoverSigner(credentialHash, signature);
        if (signer != institution) revert InvalidSignature(signer);

        credentials[credentialId] = Credential({
            credentialHash: credentialHash,
            holder: holder,
            issuer: msg.sender,
            issueDate: uint64(block.timestamp),
            revokeDate: 0,
            status: Status.Active,
            signature: signature
        });
        credentialIds.push(credentialId);
        totalIssued++;

        emit CredentialIssued(credentialId, credentialId, credentialHash, holder, msg.sender, block.timestamp);
    }

    /**
     * @notice Mark a credential as revoked. The record stays on-chain. Institution only.
     */
    function revokeCredential(string calldata credentialId) external onlyInstitution {
        Credential storage c = credentials[credentialId];
        if (c.status == Status.None) revert CredentialNotFound(credentialId);
        if (c.status == Status.Revoked) revert CredentialAlreadyRevoked(credentialId);

        c.status = Status.Revoked;
        c.revokeDate = uint64(block.timestamp);
        totalRevoked++;

        emit CredentialRevoked(credentialId, credentialId, msg.sender, block.timestamp);
    }

    /**
     * @notice Free, read-only verification. Callable by anyone.
     * @return exists      a credential with this ID was ever issued
     * @return isValid     it exists and has not been revoked
     * @return hashMatches presentedHash equals the stored hash
     */
    function verifyCredential(string memory credentialId, bytes32 presentedHash)
        public
        view
        returns (bool exists, bool isValid, bool hashMatches)
    {
        Credential storage c = credentials[credentialId];
        exists = c.status != Status.None;
        isValid = c.status == Status.Active;
        hashMatches = exists && c.credentialHash == presentedHash;
    }

    /**
     * @notice Metadata of a credential. Returns zero values and "NotFound" for unknown IDs.
     */
    function getCredentialDetails(string calldata credentialId)
        external
        view
        returns (
            bytes32 credentialHash,
            address holder,
            address issuer,
            uint256 issueDate,
            uint256 revokeDate,
            string memory status,
            bytes memory signature
        )
    {
        Credential storage c = credentials[credentialId];
        return (
            c.credentialHash,
            c.holder,
            c.issuer,
            c.issueDate,
            c.revokeDate,
            _statusName(c.status),
            c.signature
        );
    }

    // ------------------------------------------------------------------
    // Extension 1: QR code lookup
    // ------------------------------------------------------------------

    /**
     * @notice Resolve a scanned QR payload of the form "KFUPM-<instCode>|<credentialId>"
     *         and run verifyCredential on it. Rejects QR codes from another institution.
     */
    function verifyByQRCode(string calldata qrPayload, bytes32 presentedHash)
        external
        view
        returns (string memory credentialId, bool exists, bool isValid, bool hashMatches)
    {
        credentialId = resolveQRCode(qrPayload);
        (exists, isValid, hashMatches) = verifyCredential(credentialId, presentedHash);
    }

    /// @notice Extract the credential ID from a QR payload issued by this institution.
    function resolveQRCode(string calldata qrPayload) public view returns (string memory credentialId) {
        bytes calldata p = bytes(qrPayload);
        uint256 sep = type(uint256).max;
        for (uint256 i = 0; i < p.length; i++) {
            if (p[i] == "|") {
                sep = i;
                break;
            }
        }
        if (sep == type(uint256).max || sep == 0 || sep + 1 >= p.length) revert InvalidQRPayload();
        if (keccak256(p[:sep]) != keccak256(bytes(institutionName))) revert WrongInstitutionInQR();
        credentialId = string(p[sep + 1:]);
    }

    // ------------------------------------------------------------------
    // Extension 2: paid verification request (balance transfer to institution)
    // ------------------------------------------------------------------

    /**
     * @notice A verifier pays exactly verificationFee to get an on-chain, timestamped
     *         record of the check (an audit receipt). The fee is forwarded directly
     *         to the institution wallet in the same transaction.
     */
    function requestVerification(string calldata credentialId, bytes32 presentedHash)
        external
        payable
        returns (bool exists, bool isValid, bool hashMatches)
    {
        if (msg.value != verificationFee) revert IncorrectFee(msg.value, verificationFee);

        (exists, isValid, hashMatches) = verifyCredential(credentialId, presentedHash);
        totalPaidVerifications++;

        emit VerificationRequested(credentialId, credentialId, msg.sender, exists, isValid, hashMatches, msg.value);

        if (msg.value > 0) {
            (bool ok, ) = payable(institution).call{value: msg.value}("");
            if (!ok) revert FeeTransferFailed();
        }
    }

    function setVerificationFee(uint256 newFee) external onlyInstitution {
        emit VerificationFeeChanged(verificationFee, newFee);
        verificationFee = newFee;
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    /**
     * @notice Recover the address that produced an EIP-191 personal_sign signature
     *         over a 32-byte hash. Returns address(0) for malformed signatures.
     */
    function recoverSigner(bytes32 hash, bytes memory signature) public pure returns (address) {
        if (signature.length != 65) return address(0);
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := mload(add(signature, 0x20))
            s := mload(add(signature, 0x40))
            v := byte(0, mload(add(signature, 0x60)))
        }
        if (v < 27) v += 27;
        if (v != 27 && v != 28) return address(0);
        // Reject high-s (malleable) signatures, as in OpenZeppelin ECDSA.
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) return address(0);

        bytes32 ethSigned = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", hash));
        return ecrecover(ethSigned, v, r, s);
    }

    /// @notice Convenience: salted hash of an already-joined data string (instCode + "|" + data).
    function computeCredentialHash(string calldata data) external view returns (bytes32) {
        return keccak256(abi.encodePacked(instCode, "|", data));
    }

    function getAllCredentialIds() external view returns (string[] memory) {
        return credentialIds;
    }

    function getInstitutionInfo()
        external
        view
        returns (
            string memory name,
            string memory code,
            string memory program,
            address wallet,
            uint256 fee,
            uint256 issued,
            uint256 revoked
        )
    {
        return (institutionName, instCode, assignedProgram, institution, verificationFee, totalIssued, totalRevoked);
    }

    function _statusName(Status s) private pure returns (string memory) {
        if (s == Status.Active) return "Active";
        if (s == Status.Revoked) return "Revoked";
        return "NotFound";
    }
}
