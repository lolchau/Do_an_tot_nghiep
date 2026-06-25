/**
 * DID Protocol Service
 * Uses native Web Crypto API (ECDSA P-256) to handle keys, sign logs, and verify signatures.
 */

export interface KeyPairData {
  publicKeyJwk: JsonWebKey;
  privateKeyJwk: JsonWebKey;
  did: string;
}

export interface DIDDocument {
  "@context": string[];
  id: string;
  verificationMethod: {
    id: string;
    type: string;
    controller: string;
    publicKeyJwk: JsonWebKey;
  }[];
  authentication: string[];
}

// Generate an ECDSA key pair and create a DID document
export async function generateDID(actorType: 'farmer' | 'tech' | 'inspector' | 'importer', actorId: string): Promise<KeyPairData> {
  const keyPair = await window.crypto.subtle.generateKey(
    {
      name: "ECDSA",
      namedCurve: "P-256"
    },
    true, // extractable
    ["sign", "verify"]
  );

  const publicKeyJwk = await window.crypto.subtle.exportKey("jwk", keyPair.publicKey);
  const privateKeyJwk = await window.crypto.subtle.exportKey("jwk", keyPair.privateKey);
  const did = `did:ocop:thanhha:${actorType}:${actorId}`;

  return {
    publicKeyJwk,
    privateKeyJwk,
    did
  };
}

// Create W3C compliant DID Document
export function createDIDDocument(did: string, publicKeyJwk: JsonWebKey): DIDDocument {
  return {
    "@context": [
      "https://www.w3.org/ns/did/v1",
      "https://w3id.org/security/suites/jws-2020/v1"
    ],
    id: did,
    verificationMethod: [
      {
        id: `${did}#key-1`,
        type: "JsonWebKey2020",
        controller: did,
        publicKeyJwk: publicKeyJwk
      }
    ],
    authentication: [
      `${did}#key-1`
    ]
  };
}

// Helper to convert string to Uint8Array
function stringToArrayBuffer(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

// Sign data using a JWK private key
export async function signData(data: object, privateKeyJwk: JsonWebKey): Promise<string> {
  const privateKey = await window.crypto.subtle.importKey(
    "jwk",
    privateKeyJwk,
    {
      name: "ECDSA",
      namedCurve: "P-256"
    },
    true,
    ["sign"]
  );

  // Normalize/stringize data
  const dataStr = JSON.stringify(data);
  const dataBuffer = stringToArrayBuffer(dataStr);

  const signatureBuffer = await window.crypto.subtle.sign(
    {
      name: "ECDSA",
      hash: { name: "SHA-256" }
    },
    privateKey,
    dataBuffer as any
  );

  // Convert signature to base64
  const bytes = new Uint8Array(signatureBuffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

// Verify signature using a JWK public key
export async function verifySignature(data: object, signatureBase64: string, publicKeyJwk: JsonWebKey): Promise<boolean> {
  try {
    const publicKey = await window.crypto.subtle.importKey(
      "jwk",
      publicKeyJwk,
      {
        name: "ECDSA",
        namedCurve: "P-256"
      },
      true,
      ["verify"]
    );

    const dataStr = JSON.stringify(data);
    const dataBuffer = stringToArrayBuffer(dataStr);

    // Convert base64 signature to ArrayBuffer
    const binary = window.atob(signatureBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    return await window.crypto.subtle.verify(
      {
        name: "ECDSA",
        hash: { name: "SHA-256" }
      },
      publicKey,
      bytes.buffer as any,
      dataBuffer as any
    );
  } catch (err) {
    console.error("Signature verification failed", err);
    return false;
  }
}
