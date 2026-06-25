/**
 * Merkle Tree Service
 * Implements SHA-256 based Merkle Tree as described in Chapter 3 of thesis.
 * Used to compute a single 32-byte root hash from farming diary logs,
 * enabling UC-06 Independent Verification (Hải quan quét QR và rebuild tree).
 */

/** Hash a string using SHA-256, return hex */
export async function sha256Hex(data: string): Promise<string> {
  const buf = await window.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(data)
  );
  return Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Hash two hex strings (concat then hash) — internal Merkle node */
async function hashPair(left: string, right: string): Promise<string> {
  return sha256Hex(left + right);
}

export interface MerkleTree {
  root: string;
  layers: string[][];   // layers[0] = leaves, layers[n-1] = [root]
  leaves: string[];
}

/**
 * Build a Merkle tree from a list of log objects.
 * Each log is stringified and hashed to form leaves.
 */
export async function buildMerkleTree(logs: any[]): Promise<MerkleTree> {
  if (logs.length === 0) {
    const empty = await sha256Hex('EMPTY');
    return { root: empty, layers: [[empty]], leaves: [empty] };
  }

  // Compute leaf hashes
  const leaves: string[] = [];
  for (const log of logs) {
    leaves.push(await sha256Hex(JSON.stringify(log)));
  }

  const layers: string[][] = [leaves];
  let current = [...leaves];

  // If odd number, duplicate last
  while (current.length > 1) {
    if (current.length % 2 !== 0) current.push(current[current.length - 1]);
    const next: string[] = [];
    for (let i = 0; i < current.length; i += 2) {
      next.push(await hashPair(current[i], current[i + 1]));
    }
    layers.push(next);
    current = next;
  }

  return { root: current[0], layers, leaves };
}

/**
 * Generate a Merkle proof (sibling path) for a leaf at leafIndex.
 */
export async function generateMerkleProof(
  tree: MerkleTree,
  leafIndex: number
): Promise<{ sibling: string; direction: 'left' | 'right' }[]> {
  const proof: { sibling: string; direction: 'left' | 'right' }[] = [];
  let idx = leafIndex;
  for (let layer = 0; layer < tree.layers.length - 1; layer++) {
    const isRight = idx % 2 === 1;
    const siblingIdx = isRight ? idx - 1 : idx + 1;
    const layerArr = tree.layers[layer];
    const sibling = layerArr[siblingIdx] ?? layerArr[layerArr.length - 1];
    proof.push({ sibling, direction: isRight ? 'left' : 'right' });
    idx = Math.floor(idx / 2);
  }
  return proof;
}

/**
 * Verify a Merkle proof. Returns true if localRoot == merkleRoot.
 */
export async function verifyMerkleProof(
  leaf: string,
  proof: { sibling: string; direction: 'left' | 'right' }[],
  root: string
): Promise<boolean> {
  let computed = leaf;
  for (const step of proof) {
    if (step.direction === 'left') {
      computed = await hashPair(step.sibling, computed);
    } else {
      computed = await hashPair(computed, step.sibling);
    }
  }
  return computed === root;
}
