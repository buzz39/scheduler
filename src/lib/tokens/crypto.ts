/**
 * Encryption for stored provider tokens (AES-256-GCM).
 *
 * The database only ever holds ciphertext. The key lives in the
 * TOKEN_ENCRYPTION_KEY secret, which the app and the publisher share. The
 * account id is authenticated with each value, so a ciphertext copied to another
 * row does not decrypt. Web Crypto only: runs in Next.js and in Lambda.
 */
export type TokenKind = "access" | "refresh";

const encoder = new TextEncoder();

export function isTokenKeyConfigured() {
  return (process.env.TOKEN_ENCRYPTION_KEY?.trim().length ?? 0) >= 32;
}

async function key() {
  const secret = process.env.TOKEN_ENCRYPTION_KEY?.trim() ?? "";
  if (secret.length < 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY must be set to at least 32 random characters.");
  }
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const fromBase64 = (text: string) => new Uint8Array(Buffer.from(text, "base64url"));

export async function encryptToken(token: string, accountId: string, kind: TokenKind) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(`${accountId}:${kind}`) },
    await key(),
    encoder.encode(token),
  );
  return `v1.${toBase64(iv)}.${toBase64(new Uint8Array(sealed))}`;
}

export async function decryptToken(value: string, accountId: string, kind: TokenKind) {
  const [version, iv, sealed] = value.split(".");
  if (version !== "v1" || !iv || !sealed) throw new Error("Unrecognised stored token format.");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(iv), additionalData: encoder.encode(`${accountId}:${kind}`) },
    await key(),
    fromBase64(sealed),
  );
  return new TextDecoder().decode(plain);
}
