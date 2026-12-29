import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptToken, encryptToken } from "@/lib/tokens/crypto";

const ACCOUNT = "11111111-1111-4111-8111-111111111111";

describe("stored token encryption", () => {
  beforeEach(() => vi.stubEnv("TOKEN_ENCRYPTION_KEY", "k".repeat(64)));
  afterEach(() => vi.unstubAllEnvs());

  it("round-trips without storing the plain token", async () => {
    const sealed = await encryptToken("provider-token-value", ACCOUNT, "access");
    expect(sealed).not.toContain("provider-token-value");
    expect(await decryptToken(sealed, ACCOUNT, "access")).toBe("provider-token-value");
  });

  it("is bound to its account and kind", async () => {
    const sealed = await encryptToken("provider-token-value", ACCOUNT, "access");
    await expect(decryptToken(sealed, ACCOUNT, "refresh")).rejects.toThrow();
    await expect(
      decryptToken(sealed, "22222222-2222-4222-8222-222222222222", "access"),
    ).rejects.toThrow();
  });

  it("refuses a short or missing key", async () => {
    vi.stubEnv("TOKEN_ENCRYPTION_KEY", "short");
    await expect(encryptToken("provider-token-value", ACCOUNT, "access")).rejects.toThrow(
      /TOKEN_ENCRYPTION_KEY/,
    );
  });
});
