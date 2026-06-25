// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title OCOPDigitalPassport
 * @dev Standalone prototype contract for the graduation thesis.
 * It keeps large data off-chain and stores only DID, CID, Merkle Root,
 * signatures and the NFT passport state on-chain.
 */
contract OCOPDigitalPassport {
    enum Role {
        NONE,
        FARMER,
        HTX,
        LAB,
        CUSTOMS,
        ADMIN
    }

    enum BatchStatus {
        NONE,
        CREATED,
        VERIFIED,
        CERTIFIED,
        MINTED,
        REJECTED,
        IMPORTED
    }

    struct Identity {
        string did;
        Role role;
        bool active;
    }

    struct SignatureState {
        bool farmerSigned;
        bool htxSigned;
        bool labSigned;
        bool customsSigned;
    }

    struct Batch {
        string batchId;
        string productName;
        string plantingAreaCode;
        uint256 weightKg;
        uint256 harvestTime;
        uint256 lastPesticideTime;
        uint256 requiredPhiDays;
        bytes32 merkleRoot;
        string farmingDiaryCID;
        string labCredentialCID;
        BatchStatus status;
        address farmer;
        address htx;
        address lab;
        uint256 tokenId;
    }

    string public constant name = "OCOP Digital Passport";
    string public constant symbol = "OCOP";

    address public owner;
    uint256 public nextTokenId = 1;

    mapping(address => Identity) public identities;
    mapping(string => Batch) private batches;
    mapping(string => SignatureState) public signatures;
    mapping(uint256 => string) public tokenBatchId;
    mapping(uint256 => address) public ownerOf;
    mapping(address => uint256) public balanceOf;

    event IdentityRegistered(address indexed account, string did, Role role);
    event BatchCreated(string indexed batchId, address indexed farmer, bytes32 merkleRoot, string cid);
    event BatchVerified(string indexed batchId, address indexed htx);
    event LabCredentialAttached(string indexed batchId, address indexed lab, string cid);
    event PassportRejected(string indexed batchId, string reason);
    event PassportMinted(string indexed batchId, uint256 indexed tokenId, address indexed owner);
    event ImportConfirmed(string indexed batchId, address indexed customs);
    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);

    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner");
        _;
    }

    modifier onlyRole(Role requiredRole) {
        require(identities[msg.sender].active, "Identity inactive");
        require(identities[msg.sender].role == requiredRole, "Invalid role");
        _;
    }

    constructor() {
        owner = msg.sender;
        identities[msg.sender] = Identity("did:ocop:admin", Role.ADMIN, true);
        emit IdentityRegistered(msg.sender, "did:ocop:admin", Role.ADMIN);
    }

    function registerIdentity(address account, string calldata did, Role role) external onlyOwner {
        require(account != address(0), "Invalid account");
        require(role != Role.NONE, "Invalid role");
        identities[account] = Identity(did, role, true);
        emit IdentityRegistered(account, did, role);
    }

    function createBatch(
        string calldata batchId,
        string calldata productName,
        string calldata plantingAreaCode,
        uint256 weightKg,
        uint256 harvestTime,
        uint256 lastPesticideTime,
        uint256 requiredPhiDays,
        bytes32 merkleRoot,
        string calldata farmingDiaryCID
    ) external onlyRole(Role.FARMER) {
        require(bytes(batches[batchId].batchId).length == 0, "Batch exists");
        require(merkleRoot != bytes32(0), "Missing Merkle Root");
        require(bytes(farmingDiaryCID).length > 0, "Missing CID");

        batches[batchId] = Batch({
            batchId: batchId,
            productName: productName,
            plantingAreaCode: plantingAreaCode,
            weightKg: weightKg,
            harvestTime: harvestTime,
            lastPesticideTime: lastPesticideTime,
            requiredPhiDays: requiredPhiDays,
            merkleRoot: merkleRoot,
            farmingDiaryCID: farmingDiaryCID,
            labCredentialCID: "",
            status: BatchStatus.CREATED,
            farmer: msg.sender,
            htx: address(0),
            lab: address(0),
            tokenId: 0
        });

        signatures[batchId].farmerSigned = true;
        emit BatchCreated(batchId, msg.sender, merkleRoot, farmingDiaryCID);
    }

    function verifyByHTX(string calldata batchId) external onlyRole(Role.HTX) {
        Batch storage batch = batches[batchId];
        require(batch.status == BatchStatus.CREATED, "Batch not ready");

        batch.htx = msg.sender;
        batch.status = BatchStatus.VERIFIED;
        signatures[batchId].htxSigned = true;

        emit BatchVerified(batchId, msg.sender);
    }

    function attachLabCredential(
        string calldata batchId,
        string calldata labCredentialCID
    ) external onlyRole(Role.LAB) {
        Batch storage batch = batches[batchId];
        require(batch.status == BatchStatus.VERIFIED, "HTX verification required");
        require(bytes(labCredentialCID).length > 0, "Missing VC CID");

        batch.lab = msg.sender;
        batch.labCredentialCID = labCredentialCID;
        batch.status = BatchStatus.CERTIFIED;
        signatures[batchId].labSigned = true;

        emit LabCredentialAttached(batchId, msg.sender, labCredentialCID);
    }

    function mintPassport(string calldata batchId) external {
        Batch storage batch = batches[batchId];
        SignatureState memory sig = signatures[batchId];
        require(batch.status == BatchStatus.CERTIFIED, "Batch not certified");
        require(sig.farmerSigned && sig.htxSigned && sig.labSigned, "Missing signatures");

        uint256 elapsedDays = (batch.harvestTime - batch.lastPesticideTime) / 1 days;
        if (elapsedDays < batch.requiredPhiDays) {
            batch.status = BatchStatus.REJECTED;
            emit PassportRejected(batchId, "PHI violation");
            return;
        }

        uint256 tokenId = nextTokenId;
        nextTokenId += 1;

        batch.status = BatchStatus.MINTED;
        batch.tokenId = tokenId;
        tokenBatchId[tokenId] = batchId;
        ownerOf[tokenId] = batch.farmer;
        balanceOf[batch.farmer] += 1;

        emit Transfer(address(0), batch.farmer, tokenId);
        emit PassportMinted(batchId, tokenId, batch.farmer);
    }

    function confirmImport(string calldata batchId) external onlyRole(Role.CUSTOMS) {
        Batch storage batch = batches[batchId];
        require(batch.status == BatchStatus.MINTED, "Passport not minted");

        batch.status = BatchStatus.IMPORTED;
        signatures[batchId].customsSigned = true;

        emit ImportConfirmed(batchId, msg.sender);
    }

    function getBatchIntegrity(
        string calldata batchId
    )
        external
        view
        returns (
            bytes32 merkleRoot,
            string memory farmingDiaryCID,
            string memory labCredentialCID,
            BatchStatus status,
            uint256 tokenId
        )
    {
        Batch storage batch = batches[batchId];
        return (
            batch.merkleRoot,
            batch.farmingDiaryCID,
            batch.labCredentialCID,
            batch.status,
            batch.tokenId
        );
    }

    function tokenURI(uint256 tokenId) external view returns (string memory) {
        string memory batchId = tokenBatchId[tokenId];
        require(bytes(batchId).length > 0, "Token does not exist");
        return batches[batchId].labCredentialCID;
    }
}
