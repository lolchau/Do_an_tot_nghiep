/**
 * IPFS Service.
 * Uses Pinata when VITE_PINATA_JWT is configured, then keeps a local
 * browser cache so the app can still render uploaded objects quickly.
 * Falls back to a mock content-addressable store when Pinata is not configured.
 */

// Simple Base58 encoder for IPFS CID simulation
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function toBase58(buffer: Uint8Array): string {
  let digits = [0];
  for (let i = 0; i < buffer.length; i++) {
    for (let j = 0; j < digits.length; j++) {
      digits[j] <<= 8;
    }
    digits[0] += buffer[i];
    let carry = 0;
    for (let j = 0; j < digits.length; j++) {
      digits[j] += carry;
      carry = (digits[j] / 58) | 0;
      digits[j] %= 58;
    }
    while (carry) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  
  // deal with leading zeros
  for (let i = 0; i < buffer.length && buffer[i] === 0; i++) {
    digits.push(0);
  }
  
  return digits.reverse().map(digit => BASE58_ALPHABET[digit]).join("");
}

const PINATA_JWT = import.meta.env.VITE_PINATA_JWT as string | undefined;
const PINATA_GATEWAY =
  (import.meta.env.VITE_PINATA_GATEWAY as string | undefined) || "https://gateway.pinata.cloud";

// In-memory mock/cache IPFS registry
const ipfsRegistry: Record<string, string> = JSON.parse(
  localStorage.getItem("mock_ipfs_registry") || "{}"
);

function saveRegistry() {
  localStorage.setItem("mock_ipfs_registry", JSON.stringify(ipfsRegistry));
}

/**
 * Uploads an object or string to the mock IPFS.
 * Returns a Content Identifier (CID) starting with 'Qm'
 */
export async function uploadToIPFS(data: any): Promise<string> {
  const serialized = typeof data === "string" ? data : JSON.stringify(data);

  if (PINATA_JWT) {
    const blob = new Blob([serialized], { type: "application/json" });
    const form = new FormData();
    form.append("file", blob, `ocop-${Date.now()}.json`);
    form.append(
      "pinataMetadata",
      JSON.stringify({ name: `OCOP JSON ${new Date().toISOString()}` }),
    );

    const response = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
      method: "POST",
      headers: { Authorization: `Bearer ${PINATA_JWT}` },
      body: form,
    });

    if (!response.ok) {
      throw new Error(`Pinata upload failed: ${await response.text()}`);
    }

    const result = await response.json();
    ipfsRegistry[result.IpfsHash] = serialized;
    saveRegistry();
    return result.IpfsHash;
  }
  
  // Calculate SHA-256
  const encoder = new TextEncoder();
  const dataBuffer = encoder.encode(serialized);
  const hashBuffer = await window.crypto.subtle.digest("SHA-256", dataBuffer);
  
  // IPFS hash prefix for SHA-256 (0x12 0x20 in hex -> 18 32 in decimal)
  // 0x12 = SHA2-256 multihash code, 0x20 = 32 bytes length
  const multihashBytes = new Uint8Array(2 + hashBuffer.byteLength);
  multihashBytes[0] = 0x12;
  multihashBytes[1] = 0x20;
  multihashBytes.set(new Uint8Array(hashBuffer), 2);
  
  const cid = toBase58(multihashBytes);
  
  // Save to our mock registry
  ipfsRegistry[cid] = serialized;
  saveRegistry();
  
  return cid;
}

export async function uploadFileToIPFS(file: File): Promise<string> {
  if (PINATA_JWT) {
    const form = new FormData();
    form.append("file", file);
    form.append("pinataMetadata", JSON.stringify({ name: file.name }));

    const response = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
      method: "POST",
      headers: { Authorization: `Bearer ${PINATA_JWT}` },
      body: form,
    });

    if (!response.ok) {
      throw new Error(`Pinata file upload failed: ${await response.text()}`);
    }

    const result = await response.json();
    ipfsRegistry[result.IpfsHash] = JSON.stringify({
      name: file.name,
      type: file.type,
      size: file.size,
      gatewayUrl: getIPFSGatewayUrl(result.IpfsHash),
    });
    saveRegistry();
    return result.IpfsHash;
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const hashBuffer = await window.crypto.subtle.digest("SHA-256", bytes);
  const multihashBytes = new Uint8Array(2 + hashBuffer.byteLength);
  multihashBytes[0] = 0x12;
  multihashBytes[1] = 0x20;
  multihashBytes.set(new Uint8Array(hashBuffer), 2);
  const cid = toBase58(multihashBytes);
  ipfsRegistry[cid] = JSON.stringify({
    name: file.name,
    type: file.type,
    size: file.size,
    gatewayUrl: "",
    simulated: true,
  });
  saveRegistry();
  return cid;
}

/**
 * Retrieves data from mock IPFS by its CID
 */
export function getFromIPFS<T = any>(cid: string): T | null {
  const dataStr = ipfsRegistry[cid];
  if (!dataStr) return null;
  
  try {
    return JSON.parse(dataStr) as T;
  } catch {
    return dataStr as any;
  }
}

export async function getJSONFromIPFS<T = any>(cid: string): Promise<T | null> {
  const cached = getFromIPFS<T>(cid);
  if (cached) return cached;

  const response = await fetch(getIPFSGatewayUrl(cid));
  if (!response.ok) return null;
  return (await response.json()) as T;
}

export function getIPFSGatewayUrl(cid: string): string {
  return `${PINATA_GATEWAY.replace(/\/$/, "")}/ipfs/${cid}`;
}

export function isRealIPFSEnabled(): boolean {
  return Boolean(PINATA_JWT);
}

/**
 * Gets the raw size in bytes of an IPFS record
 */
export function getIPFSRecordSize(cid: string): number {
  const dataStr = ipfsRegistry[cid];
  return dataStr ? new TextEncoder().encode(dataStr).length : 0;
}
