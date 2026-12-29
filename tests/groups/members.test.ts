import { describe, expect, it } from "vitest";
import { memberTargets } from "@/lib/data/groups";
import type { PublishTargetOption } from "@/lib/types";

const target = (accountId: string, pageId: string | null) =>
  ({ value: pageId ? `${accountId}|${pageId}` : accountId, accountId, pageId }) as PublishTargetOption;

describe("memberTargets", () => {
  const targets = [target("li", null), target("li", "company"), target("fb2", "page")];

  it("keeps a profile separate from its company page", () => {
    expect(
      memberTargets([{ social_account_id: "li", social_page_id: null }], targets),
    ).toEqual(["li"]);
  });

  it("follows a Page that moved to another login", () => {
    expect(
      memberTargets([{ social_account_id: "fb1", social_page_id: "page" }], targets),
    ).toEqual(["fb2|page"]);
  });
});
