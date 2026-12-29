import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Static sanity checks for the pieces that cannot be executed in unit tests:
 * the publisher Lambda, its template, and the env template.
 */

const root = process.cwd();

function read(path: string) {
  return readFileSync(join(root, path), "utf8");
}

const publisher = read("functions/publisher/index.ts");
const template = read("functions/template.yaml");
const amplify = read("amplify.jsonc");
const envExample = read(".env.example");
const gitignore = read(".gitignore");

describe("publisher safety", () => {
  it("requires the shared secret on the public function URL", () => {
    expect(publisher).toContain('timingSafeEqual(event.headers?.["x-cron-secret"] ?? "", secret)');
    expect(publisher).toContain('return json({ error: "Unauthorized" }, 401)');
  });

  it("only publishes on direct invocations", () => {
    const urlBranch = publisher.slice(
      publisher.indexOf("if (event.requestContext?.http)"),
      publisher.indexOf("const summary = await publishDuePosts"),
    );
    expect(urlBranch).toContain("return json(");
    expect(urlBranch).not.toContain("publishDuePosts(");
  });

  it("refuses mock publishing in production", () => {
    expect(publisher).toContain('env("LINKFLOW_ENV") === "production"');
    expect(publisher).toContain("Refusing to run");
  });

  it("keeps a periodic sweep and never echoes secrets", () => {
    expect(template).toContain("ScheduleExpression: rate(6 hours)");
    expect(template).toContain("Name: !Sub 'linkflow-${EnvironmentName}-sweep'");
    for (const name of ["TokenEncryptionKey", "CronSecret", "LinkedInClientSecret", "FacebookAppSecret"]) {
      expect(template).toMatch(new RegExp(`${name}:\\n    Type: String\\n    NoEcho: true`));
    }
  });

  it("requires a verified email before anyone can sign in", () => {
    expect(amplify).toContain('"requireEmailVerification": true');
  });
});

describe("environment template and secret hygiene", () => {
  it("documents the exact LinkedIn callback path and HTTPS override", () => {
    expect(envExample).toContain("/api/linkedin/callback");
    expect(envExample).toMatch(/# LINKEDIN_REDIRECT_URI=https:\/\/<tunnel-host>\/api\/linkedin\/callback/);
  });

  it("keeps the LinkedIn app credentials out of NEXT_PUBLIC_ variables", () => {
    expect(envExample).not.toMatch(/NEXT_PUBLIC_LINKEDIN_CLIENT_SECRET/);
    expect(envExample).not.toMatch(/NEXT_PUBLIC_TOKEN_ENCRYPTION_KEY/);
  });

  it("contains only placeholders, never a real-looking secret", () => {
    expect(envExample).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/); // JWT
    expect(envExample).not.toMatch(/AKIA[0-9A-Z]{16}/); // AWS access key
  });

  it("ignores env files except the committed template", () => {
    expect(gitignore).toMatch(/^\.env\*$/m);
    expect(gitignore).toMatch(/^!\.env\.example$/m);
  });
});
