type EthereumProvider = {
  request<T = any>(args: { method: string; params?: any[] }): Promise<T>;
};

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }
}

const AMOY_CHAIN_ID = "0x13882";
const CONTRACT_ADDRESS = import.meta.env.VITE_OCOP_CONTRACT_ADDRESS as string | undefined;

const SELECTORS = {
  createBatch: "0x21af0710",
  verifyByHTX: "0x17483bb0",
  attachLabCredential: "0x0d0ae4bc",
  mintPassport: "0xaaf8dc64",
  confirmImport: "0xe82b6400",
} as const;

export function isTestnetConfigured(): boolean {
  return Boolean(CONTRACT_ADDRESS);
}

export async function connectWallet(): Promise<string> {
  const ethereum = getProvider();
  const accounts = await ethereum.request<string[]>({ method: "eth_requestAccounts" });
  await ensureAmoyNetwork();
  return accounts[0];
}

export async function createBatchOnTestnet(params: {
  batchId: string;
  productName: string;
  plantingAreaCode: string;
  weightKg: number;
  harvestTime: number;
  lastPesticideTime: number;
  requiredPhiDays: number;
  merkleRoot: string;
  farmingDiaryCID: string;
}) {
  return sendContractTx(
    SELECTORS.createBatch +
      encodeParams([
        encodeString(params.batchId),
        encodeString(params.productName),
        encodeString(params.plantingAreaCode),
        encodeUint(params.weightKg),
        encodeUint(params.harvestTime),
        encodeUint(params.lastPesticideTime),
        encodeUint(params.requiredPhiDays),
        encodeBytes32(params.merkleRoot),
        encodeString(params.farmingDiaryCID),
      ]),
  );
}

export async function verifyByHTXOnTestnet(batchId: string) {
  return sendContractTx(SELECTORS.verifyByHTX + encodeParams([encodeString(batchId)]));
}

export async function attachLabCredentialOnTestnet(batchId: string, labCredentialCID: string) {
  return sendContractTx(
    SELECTORS.attachLabCredential + encodeParams([encodeString(batchId), encodeString(labCredentialCID)]),
  );
}

export async function mintPassportOnTestnet(batchId: string) {
  return sendContractTx(SELECTORS.mintPassport + encodeParams([encodeString(batchId)]));
}

export async function confirmImportOnTestnet(batchId: string) {
  return sendContractTx(SELECTORS.confirmImport + encodeParams([encodeString(batchId)]));
}

async function sendContractTx(data: string): Promise<string> {
  const ethereum = getProvider();
  if (!CONTRACT_ADDRESS) throw new Error("Thiếu VITE_OCOP_CONTRACT_ADDRESS");
  const [from] = await ethereum.request<string[]>({ method: "eth_requestAccounts" });
  await ensureAmoyNetwork();
  return ethereum.request<string>({
    method: "eth_sendTransaction",
    params: [{ from, to: CONTRACT_ADDRESS, data }],
  });
}

async function ensureAmoyNetwork() {
  const ethereum = getProvider();
  const current = await ethereum.request<string>({ method: "eth_chainId" });
  if (current === AMOY_CHAIN_ID) return;

  try {
    await ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: AMOY_CHAIN_ID }],
    });
  } catch {
    await ethereum.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: AMOY_CHAIN_ID,
          chainName: "Polygon Amoy",
          nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 },
          rpcUrls: ["https://rpc-amoy.polygon.technology"],
          blockExplorerUrls: ["https://amoy.polygonscan.com"],
        },
      ],
    });
  }
}

function getProvider(): EthereumProvider {
  if (!window.ethereum) {
    throw new Error("Chưa có MetaMask hoặc ví EVM trong trình duyệt");
  }
  return window.ethereum;
}

type EncodedValue = {
  head: string;
  tail?: string;
};

function encodeParams(values: EncodedValue[]): string {
  const headWords = values.length;
  let dynamicOffset = headWords * 32;
  let head = "";
  let tail = "";

  for (const value of values) {
    if (value.tail) {
      head += uintWord(dynamicOffset);
      tail += value.tail;
      dynamicOffset += value.tail.length / 2;
    } else {
      head += value.head;
    }
  }

  return head + tail;
}

function encodeUint(value: number): EncodedValue {
  return { head: uintWord(value) };
}

function encodeBytes32(value: string): EncodedValue {
  return { head: strip0x(value).padStart(64, "0").slice(0, 64) };
}

function encodeString(value: string): EncodedValue {
  const hex = textToHex(value);
  const length = uintWord(hex.length / 2);
  const paddedLength = Math.ceil(hex.length / 64) * 64;
  return { head: "", tail: length + hex.padEnd(paddedLength, "0") };
}

function uintWord(value: number): string {
  return BigInt(value).toString(16).padStart(64, "0");
}

function textToHex(value: string): string {
  return Array.from(new TextEncoder().encode(value))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function strip0x(value: string): string {
  return value.startsWith("0x") ? value.slice(2) : value;
}
