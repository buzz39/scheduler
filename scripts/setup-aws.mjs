/**
 * Creates or updates one environment's AWS resources: the media bucket, its
 * Amplify integration, the app's variables and the publisher Lambda.
 *
 *   node scripts/setup-aws.mjs --env preview --app-url https://<environment-url>
 *
 * Needs the AWS CLI (with `amplifygen3`), signed in. Safe to run again. Secrets
 * are generated on the first run, never printed, and kept by CloudFormation and
 * the app's secret variables afterwards. LINKEDIN_CLIENT_ID/SECRET and
 * FACEBOOK_APP_ID/SECRET and
 * INSTAGRAM_ENABLED are picked up from the shell when set.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
  options: {
    env: { type: "string", default: "preview" },
    "app-url": { type: "string" },
    app: { type: "string", default: "scheduler" },
    region: { type: "string", default: "ap-south-1" },
  },
});
const { env, app, region } = args;
const appUrl = args["app-url"]?.replace(/\/$/, "");
if (!["preview", "production"].includes(env) || !appUrl?.startsWith("https://")) {
  console.error("Usage: node scripts/setup-aws.mjs --env preview|production --app-url https://…");
  process.exit(1);
}

const aws = (argv, options = {}) =>
  execFileSync("aws", [...argv, "--region", region], {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    ...options,
  });
const json = (argv) => JSON.parse(aws([...argv, "--output", "json"]));
const succeeds = (argv) => {
  try {
    aws(argv);
    return true;
  } catch {
    return false;
  }
};
const setVar = (name, value, secret = false) =>
  secret
    ? aws(["amplifygen3", "var", "set", name, "--secret", "--app", app, "--env", env], {
        input: value,
      })
    : aws(["amplifygen3", "var", "set", name, value, "--app", app, "--env", env]);

const account = json(["sts", "get-caller-identity"]).Account;
const bucket = `linkflow-media-${env}-${account}-${region}`;
const stack = `linkflow-publisher-${env}`;
const integration = `linkflow-media-${env}`;
const work = mkdtempSync(join(tmpdir(), "linkflow-"));

try {
  console.log(`Media bucket ${bucket}`);
  if (!succeeds(["s3api", "head-bucket", "--bucket", bucket])) {
    aws([
      "s3api", "create-bucket", "--bucket", bucket,
      ...(region === "us-east-1"
        ? []
        : ["--create-bucket-configuration", `LocationConstraint=${region}`]),
    ]);
  }
  // Browsers upload straight to the bucket with a presigned POST.
  aws([
    "s3api", "put-bucket-cors", "--bucket", bucket, "--cors-configuration",
    JSON.stringify({
      CORSRules: [{ AllowedOrigins: [appUrl], AllowedMethods: ["POST", "GET"], AllowedHeaders: ["*"] }],
    }),
  ]);

  if (!succeeds(["amplifygen3", "integration", "get", "--name", integration])) {
    console.log(`Connecting the bucket to ${app} (${env})`);
    aws([
      "amplifygen3", "integration", "connect", "s3",
      "--name", integration, "--id", bucket, "--app", app, "--env", env,
    ]);
  }

  const backend = json(["amplifygen3", "backend", "info", "--app", app, "--env", env]);
  // A first deploy that failed leaves an empty stack in review: still a first run.
  const firstRun =
    !succeeds(["cloudformation", "describe-stacks", "--stack-name", stack]) ||
    json(["cloudformation", "describe-stacks", "--stack-name", stack]).Stacks[0].StackStatus ===
      "REVIEW_IN_PROGRESS";
  const parameters = {
    BackendUrl: backend.BackendUrl,
    BranchArn: backend.BranchArn,
    BucketName: bucket,
    EnvironmentName: env,
  };
  if (firstRun) {
    parameters.TokenEncryptionKey = randomBytes(32).toString("hex");
    parameters.CronSecret = randomBytes(32).toString("hex");
    setVar("TOKEN_ENCRYPTION_KEY", parameters.TokenEncryptionKey, true);
    setVar("CRON_SECRET", parameters.CronSecret, true);
  }
  for (const [name, parameter, secret] of [
    ["LINKEDIN_CLIENT_ID", "LinkedInClientId", false],
    ["LINKEDIN_CLIENT_SECRET", "LinkedInClientSecret", true],
    ["LINKEDIN_PAGES_CLIENT_ID", "LinkedInPagesClientId", false],
    ["LINKEDIN_PAGES_CLIENT_SECRET", "LinkedInPagesClientSecret", true],
    ["FACEBOOK_APP_ID", "FacebookAppId", false],
    ["FACEBOOK_APP_SECRET", "FacebookAppSecret", true],
    ["YOUTUBE_CLIENT_ID", "YouTubeClientId", false],
    ["YOUTUBE_CLIENT_SECRET", "YouTubeClientSecret", true],
  ]) {
    const value = process.env[name]?.trim();
    if (!value) continue;
    parameters[parameter] = value;
    setVar(name, value, secret);
  }

  // Read by the app only: it decides what the Facebook connect asks for.
  if (process.env.INSTAGRAM_ENABLED?.trim()) {
    setVar("INSTAGRAM_ENABLED", process.env.INSTAGRAM_ENABLED.trim());
  }

  // Shown on /privacy, which stays hidden until both of the first two are set.
  for (const name of ["LEGAL_ENTITY_NAME", "PRIVACY_CONTACT_EMAIL", "LEGAL_ADDRESS"]) {
    const value = process.env[name]?.trim();
    if (value) setVar(name, value);
  }

  console.log(`Deploying ${stack}`);
  execFileSync("npm", ["run", "build:publisher"], { stdio: "inherit" });
  const packaged = join(work, "packaged.yaml");
  aws([
    "cloudformation", "package", "--template-file", "functions/template.yaml",
    "--s3-bucket", bucket, "--s3-prefix", "_deploy", "--output-template-file", packaged,
  ]);
  // Parameters left out keep their current value on an update.
  const overrides = join(work, "parameters.json");
  writeFileSync(
    overrides,
    JSON.stringify(Object.entries(parameters).map(([key, value]) => `${key}=${value}`)),
    { mode: 0o600 },
  );
  aws([
    "cloudformation", "deploy", "--template-file", packaged, "--stack-name", stack,
    "--parameter-overrides", `file://${overrides}`,
    "--capabilities", "CAPABILITY_IAM", "CAPABILITY_AUTO_EXPAND", "--no-fail-on-empty-changeset",
  ]);

  const outputs = json(["cloudformation", "describe-stacks", "--stack-name", stack]).Stacks[0].Outputs;
  setVar("PUBLISHER_URL", outputs.find((output) => output.OutputKey === "FunctionUrl").OutputValue);
  setVar("NEXT_PUBLIC_APP_URL", appUrl);
  console.log("Done. Redeploy the app so it picks up the new variables.");
} finally {
  rmSync(work, { recursive: true, force: true });
}
