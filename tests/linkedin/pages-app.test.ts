import { afterEach, describe, expect, it, vi } from "vitest";
import { buildTargets } from "@/lib/data/accounts";
import { buildAuthorizationUrl } from "@/lib/linkedin/oauth";
import { isPagesAuthorization, LINKEDIN_PAGES_SCOPES } from "@/lib/linkedin/scopes";
import type { SocialAccount, SocialPage } from "@/lib/types";

const account = {
  id: "a1",
  provider: "linkedin",
  provider_account_id: "pages:abc",
  display_name: "Admin",
  avatar_url: null,
  status: "connected",
  scopes: LINKEDIN_PAGES_SCOPES.split(" "),
} as SocialAccount;
const page = {
  id: "p1",
  social_account_id: "a1",
  provider: "linkedin",
  name: "Company",
  logo_url: null,
  role: "ADMINISTRATOR",
  can_publish: true,
} as SocialPage;

afterEach(() => vi.unstubAllEnvs());

describe("LinkedIn Pages app", () => {
  it("offers only the company page as a target", () => {
    const targets = buildTargets([account], [page]);
    expect(targets.map((target) => [target.label, target.canPublish])).toEqual([["Company", true]]);
  });

  it("asks for consent with the Pages app's client id and scopes", () => {
    vi.stubEnv("LINKEDIN_CLIENT_ID", "main-id");
    vi.stubEnv("LINKEDIN_PAGES_CLIENT_ID", "pages-id");
    const url = new URL(
      buildAuthorizationUrl("s", "https://x.test/api/linkedin/callback", LINKEDIN_PAGES_SCOPES, "pages"),
    );
    expect(url.searchParams.get("client_id")).toBe("pages-id");
    expect(isPagesAuthorization(url.searchParams.get("scope"))).toBe(true);
    expect(isPagesAuthorization("openid profile email w_member_social")).toBe(false);
    // What LinkedIn lists for a Community Management app: the read-write admin
    // scope, without r_organization_admin.
    expect(url.searchParams.get("scope")?.split(" ")).toEqual([
      "r_basicprofile",
      "rw_organization_admin",
      "r_organization_social",
      "w_organization_social",
    ]);
  });
});
