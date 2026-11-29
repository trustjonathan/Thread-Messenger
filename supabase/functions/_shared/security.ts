// Shared constant-time secret comparison for server-to-service Edge Function calls.

function sha256(value: string): Promise<Uint8Array> {
  return crypto.subtle
    .digest('SHA-256', new TextEncoder().encode(value))
    .then((digest) => new Uint8Array(digest));
}

/**
 * Compares two secrets without short-circuiting on the first differing byte.
 * SHA-256 makes both operands the same fixed length before comparison.
 */
export async function timingSafeEqual(left: string, right: string): Promise<boolean> {
  const [leftHash, rightHash] = await Promise.all([sha256(left), sha256(right)]);
  let difference = 0;
  for (let index = 0; index < leftHash.length; index += 1) {
    difference |= leftHash[index] ^ rightHash[index];
  }
  return difference === 0;
}
