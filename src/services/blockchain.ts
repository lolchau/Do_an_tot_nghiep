import { getFromIPFS } from "./ipfs";

export type ActorRole = "farmer" | "htx" | "lab" | "customs" | "relayer";

export type BatchStatus =
  | "CREATED"
  | "VERIFIED"
  | "CERTIFIED"
  | "MINTED"
  | "REJECTED"
  | "IMPORTED";

export type ContractAction =
  | "REGISTER_BATCH"
  | "CO_SIGN_BATCH"
  | "ATTACH_LAB_VC"
  | "MINT_PASSPORT"
  | "CONFIRM_IMPORT";

export interface SignatureRecord {
  signerDid: string;
  signature: string;
  role: ActorRole;
}

export interface Transaction {
  txId: string;
  timestamp: number;
  sender: string;
  action: ContractAction;
  batchId: string;
  ipfsHash: string;
  signatures: SignatureRecord[];
}

export interface Block {
  index: number;
  timestamp: number;
  transactions: Transaction[];
  previousHash: string;
  hash: string;
  nonce: number;
}

export interface PassportState {
  tokenId?: number;
  batchId: string;
  productName: string;
  plantingAreaCode: string;
  weightKg: number;
  harvestDate: string;
  ipfsHash: string;
  labCredentialCID?: string;
  merkleRoot: string;
  status: BatchStatus;
  farmerDid: string;
  htxDid?: string;
  labDid?: string;
  customsDid?: string;
  signatures: SignatureRecord[];
  phiViolations: string[];
  createdAt: number;
  updatedAt: number;
  history: {
    timestamp: number;
    action: ContractAction | "PHI_REJECTED" | "PASSPORT_MINTED";
    operatorDid: string;
    ipfsHash: string;
    note: string;
  }[];
}

let blockchain: Block[] = [];
let pendingTransactions: Transaction[] = [];
let passportStateMap: Record<string, PassportState> = {};
let nextTokenId = 1;

const CHAIN_KEY = "ocop_blockchain_v2";
const STATE_KEY = "ocop_passport_states_v2";
const TOKEN_KEY = "ocop_next_token_v2";

export function initBlockchain() {
  const savedChain = localStorage.getItem(CHAIN_KEY);
  const savedState = localStorage.getItem(STATE_KEY);
  const savedToken = localStorage.getItem(TOKEN_KEY);

  if (savedChain && savedState) {
    blockchain = JSON.parse(savedChain);
    passportStateMap = JSON.parse(savedState);
    nextTokenId = savedToken ? Number(savedToken) : 1;
    return;
  }

  blockchain = [
    {
      index: 0,
      timestamp: Date.now(),
      transactions: [],
      previousHash: "0".repeat(64),
      hash: "0000c0ffee00000000000000000000000000000000000000000000000000abcd",
      nonce: 0,
    },
  ];
  passportStateMap = {};
  nextTokenId = 1;
  saveBlockchain();
}

function saveBlockchain() {
  localStorage.setItem(CHAIN_KEY, JSON.stringify(blockchain));
  localStorage.setItem(STATE_KEY, JSON.stringify(passportStateMap));
  localStorage.setItem(TOKEN_KEY, String(nextTokenId));
}

export function getBlockchain(): Block[] {
  if (!blockchain.length) initBlockchain();
  return blockchain;
}

export function getPendingTransactions(): Transaction[] {
  return pendingTransactions;
}

export function getPassportState(batchId: string): PassportState | null {
  return passportStateMap[batchId] ?? null;
}

export function getAllPassports(): PassportState[] {
  return Object.values(passportStateMap).sort((a, b) => b.updatedAt - a.updatedAt);
}

async function calculateHash(block: Omit<Block, "hash">): Promise<string> {
  const encoded = new TextEncoder().encode(JSON.stringify(block));
  const buffer = await window.crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function submitTransaction(
  tx: Omit<Transaction, "txId" | "timestamp">,
): Promise<Transaction> {
  const timestamp = Date.now();
  const encoded = new TextEncoder().encode(JSON.stringify(tx) + timestamp);
  const buffer = await window.crypto.subtle.digest("SHA-256", encoded);
  const txId = Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

  const fullTransaction = { ...tx, txId, timestamp };
  pendingTransactions.push(fullTransaction);
  return fullTransaction;
}

export async function minePendingTransactions(): Promise<Block> {
  if (!blockchain.length) initBlockchain();

  const previous = blockchain[blockchain.length - 1];
  const blockDraft: Omit<Block, "hash"> = {
    index: previous.index + 1,
    timestamp: Date.now(),
    transactions: [...pendingTransactions],
    previousHash: previous.hash,
    nonce: 0,
  };

  for (const transaction of pendingTransactions) {
    applySmartContractTransaction(transaction);
  }

  let nonce = 0;
  let hash = "";
  while (true) {
    blockDraft.nonce = nonce;
    hash = await calculateHash(blockDraft);
    if (hash.startsWith("00")) break;
    nonce += 1;
  }

  const mined = { ...blockDraft, hash };
  blockchain.push(mined);
  pendingTransactions = [];
  saveBlockchain();
  return mined;
}

function appendHistory(
  state: PassportState,
  tx: Transaction,
  note: string,
  action: PassportState["history"][number]["action"] = tx.action,
) {
  state.history.push({
    timestamp: Date.now(),
    action,
    operatorDid: tx.sender,
    ipfsHash: tx.ipfsHash,
    note,
  });
  state.updatedAt = Date.now();
}

function getPhiViolations(payload: any): string[] {
  const violations: string[] = [];
  const logs = Array.isArray(payload?.logs) ? payload.logs : [];

  for (const log of logs) {
    if (log.category !== "pesticide") continue;

    const sprayDate = new Date(log.eventTime).getTime();
    const harvestDate = new Date(payload.harvestDate).getTime();
    const diffDays = Math.floor((harvestDate - sprayDate) / 86_400_000);
    const requiredDays = Number(log.phiDays ?? 0);

    if (diffDays < requiredDays) {
      violations.push(
        `${log.inputName}: cách ly ${diffDays}/${requiredDays} ngày, không đạt yêu cầu PHI`,
      );
    }
  }

  return violations;
}

function applySmartContractTransaction(tx: Transaction) {
  const payload = getFromIPFS<any>(tx.ipfsHash);
  if (!payload) return;

  if (tx.action === "REGISTER_BATCH") {
    passportStateMap[tx.batchId] = {
      batchId: payload.batchId,
      productName: payload.productName,
      plantingAreaCode: payload.plantingAreaCode,
      weightKg: payload.weightKg,
      harvestDate: payload.harvestDate,
      ipfsHash: tx.ipfsHash,
      merkleRoot: payload.merkleRoot,
      status: "CREATED",
      farmerDid: payload.farmerDid,
      signatures: tx.signatures,
      phiViolations: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      history: [],
    };
    appendHistory(passportStateMap[tx.batchId], tx, "Nông dân ký nhật ký canh tác và đăng ký lô.");
    return;
  }

  const state = passportStateMap[tx.batchId];
  if (!state) return;

  if (tx.action === "CO_SIGN_BATCH") {
    state.status = "VERIFIED";
    state.htxDid = tx.sender;
    state.signatures = mergeSignatures(state.signatures, tx.signatures);
    appendHistory(state, tx, "Cán bộ HTX kiểm duyệt thực địa và đồng ký.");
    return;
  }

  if (tx.action === "ATTACH_LAB_VC") {
    state.status = "CERTIFIED";
    state.labDid = tx.sender;
    state.labCredentialCID = payload.labCredentialCID ?? tx.ipfsHash;
    state.ipfsHash = tx.ipfsHash;
    state.signatures = mergeSignatures(state.signatures, tx.signatures);
    appendHistory(state, tx, "Phòng Lab cấp Verifiable Credential và neo CID lên IPFS.");
    return;
  }

  if (tx.action === "MINT_PASSPORT") {
    const violations = getPhiViolations(payload);
    const hasFarmer = state.signatures.some((signature) => signature.role === "farmer");
    const hasHtx = state.signatures.some((signature) => signature.role === "htx");
    const hasLab = state.signatures.some((signature) => signature.role === "lab");

    state.ipfsHash = tx.ipfsHash;
    state.merkleRoot = payload.merkleRoot;
    state.phiViolations = violations;

    if (!hasFarmer || !hasHtx || !hasLab || violations.length > 0) {
      state.status = "REJECTED";
      appendHistory(
        state,
        tx,
        violations.length > 0
          ? violations.join("; ")
          : "Thiếu chữ ký bắt buộc của nông dân, HTX hoặc phòng Lab.",
        "PHI_REJECTED",
      );
      return;
    }

    state.status = "MINTED";
    state.tokenId = nextTokenId;
    nextTokenId += 1;
    appendHistory(state, tx, "Smart Contract đúc NFT hộ chiếu số.", "PASSPORT_MINTED");
    return;
  }

  if (tx.action === "CONFIRM_IMPORT") {
    state.status = "IMPORTED";
    state.customsDid = tx.sender;
    appendHistory(state, tx, "Hải quan xác nhận lô hàng đã được thông quan.");
  }
}

function mergeSignatures(existing: SignatureRecord[], incoming: SignatureRecord[]) {
  const map = new Map<string, SignatureRecord>();
  for (const signature of [...existing, ...incoming]) {
    map.set(`${signature.role}:${signature.signerDid}`, signature);
  }
  return Array.from(map.values());
}

export function clearLedger() {
  localStorage.removeItem(CHAIN_KEY);
  localStorage.removeItem(STATE_KEY);
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem("mock_ipfs_registry");
  localStorage.removeItem("ocop_keypairs_v2");
  blockchain = [];
  pendingTransactions = [];
  passportStateMap = {};
  nextTokenId = 1;
  initBlockchain();
}
