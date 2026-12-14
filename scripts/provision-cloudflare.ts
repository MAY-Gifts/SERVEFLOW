import { execSync } from "node:child_process";

console.log("🚀 Starting ServeFlow Production Cloudflare Infrastructure Provisioning...");

// 1. Security check: CLOUDFLARE_API_TOKEN is mandatory for production provisioning
const apiToken = process.env.CLOUDFLARE_API_TOKEN;
if (!apiToken || apiToken.trim() === "") {
  console.error("❌ Authentication Error: CLOUDFLARE_API_TOKEN environment variable is missing or empty.");
  console.error("   Production provisioning requires a valid Cloudflare API token with R2 and D1 edit permissions.");
  process.exit(1);
}

interface CommandResult {
  success: boolean;
  output: string;
  error: string;
}

function executeCommand(command: string, description: string): CommandResult {
  console.log(`\n📦 [Provisioning] ${description}`);
  console.log(`$ ${command.replace(apiToken!, "[REDACTED]")}`);
  try {
    const output = execSync(command, {
      encoding: "utf8",
      env: { ...process.env, CLOUDFLARE_API_TOKEN: apiToken },
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { success: true, output: output.trim(), error: "" };
  } catch (error: any) {
    const stdout = (error.stdout || "").toString();
    const stderr = (error.stderr || error.message || "").toString();
    return { success: false, output: stdout.trim(), error: stderr.trim() };
  }
}

function classifyError(stderr: string): {
  isNotFound: boolean;
  isAuth: boolean;
  isPermission: boolean;
  isNetwork: boolean;
} {
  const lower = stderr.toLowerCase();
  const isNotFound =
    lower.includes("does not exist") ||
    lower.includes("not found") ||
    lower.includes("10006") ||
    lower.includes("10085") ||
    lower.includes("404");
  const isAuth =
    lower.includes("unauthorized") ||
    lower.includes("authentication") ||
    lower.includes("invalid token") ||
    lower.includes("expired") ||
    lower.includes("login") ||
    lower.includes("10000") ||
    lower.includes("9109");
  const isPermission =
    lower.includes("permission") ||
    lower.includes("forbidden") ||
    lower.includes("access denied") ||
    lower.includes("scopes") ||
    lower.includes("403");
  const isNetwork =
    lower.includes("network") ||
    lower.includes("timeout") ||
    lower.includes("econnrefused") ||
    lower.includes("enotfound") ||
    lower.includes("dns");
  return { isNotFound, isAuth, isPermission, isNetwork };
}

function failWithError(message: string, rawError: string): never {
  console.error(`❌ ${message}`);
  if (rawError) {
    console.error(rawError.replace(apiToken!, "[REDACTED]"));
  }
  const classified = classifyError(rawError);
  if (classified.isAuth) {
    console.error("🔑 Cause: Cloudflare authentication failed. Verify CLOUDFLARE_API_TOKEN.");
  } else if (classified.isPermission) {
    console.error("🔒 Cause: Insufficient API token permissions. Ensure 'Workers R2 Storage: Edit' and 'Workers D1: Edit' are granted.");
  } else if (classified.isNetwork) {
    console.error("🌐 Cause: Network or Cloudflare API connectivity failure.");
  }
  process.exit(1);
}

function parseJsonPayload<T = unknown>(raw: string): T | null {
  const trimmed = raw.trim();
  const startBracket = trimmed.indexOf("[");
  const startBrace = trimmed.indexOf("{");
  const start =
    startBracket === -1
      ? startBrace
      : startBrace === -1
        ? startBracket
        : Math.min(startBracket, startBrace);
  if (start === -1) return null;
  try {
    return JSON.parse(trimmed.slice(start)) as T;
  } catch {
    return null;
  }
}

// 2. Production R2 Bucket: serveflow-uploads
const productionBucket = "serveflow-uploads";
console.log(`\n--- Inspecting Production R2 Bucket: '${productionBucket}' ---`);

const r2InfoResult = executeCommand(
  `bunx wrangler r2 bucket info ${productionBucket} --json`,
  `Checking whether R2 bucket '${productionBucket}' exists`
);

let bucketExists = false;
if (r2InfoResult.success) {
  const info = parseJsonPayload<{ name?: string; bucket_name?: string }>(r2InfoResult.output);
  bucketExists = info ? (info.name === productionBucket || info.bucket_name === productionBucket) : true;
} else {
  const classified = classifyError(r2InfoResult.error);
  if (classified.isNotFound && !classified.isAuth && !classified.isPermission) {
    bucketExists = false;
  } else {
    failWithError(`Failed to inspect R2 bucket '${productionBucket}'.`, r2InfoResult.error);
  }
}

if (bucketExists) {
  console.log(`✨ Production R2 bucket '${productionBucket}' exists and is verified (left untouched).`);
} else {
  console.log(`⚙️ Production R2 bucket '${productionBucket}' does not exist. Creating now...`);
  const createResult = executeCommand(
    `bunx wrangler r2 bucket create ${productionBucket}`,
    `Creating R2 bucket '${productionBucket}'`
  );

  if (!createResult.success) {
    failWithError(`Failed to create R2 bucket '${productionBucket}'.`, createResult.error);
  }

  console.log(`🔍 Verifying creation of R2 bucket '${productionBucket}'...`);
  const verifyResult = executeCommand(
    `bunx wrangler r2 bucket info ${productionBucket} --json`,
    `Verifying R2 bucket '${productionBucket}'`
  );
  const verifiedInfo = verifyResult.success
    ? parseJsonPayload<{ name?: string; bucket_name?: string }>(verifyResult.output)
    : null;
  const verified =
    verifyResult.success &&
    (!verifiedInfo || verifiedInfo.name === productionBucket || verifiedInfo.bucket_name === productionBucket);

  if (!verified) {
    failWithError(`Verification failed: R2 bucket '${productionBucket}' was not found after creation.`, verifyResult.error);
  }
  console.log(`✨ Production R2 bucket '${productionBucket}' successfully created and verified.`);
}

// 3. Production D1 Database: serveflow-db
const productionDb = "serveflow-db";
console.log(`\n--- Inspecting Production D1 Database: '${productionDb}' ---`);

const d1ListResult = executeCommand(
  "bunx wrangler d1 list --json",
  "Checking existing production D1 databases"
);

if (!d1ListResult.success) {
  failWithError("Failed to list D1 databases.", d1ListResult.error);
}

const d1Items = parseJsonPayload<Array<{ name?: string; database_name?: string }>>(d1ListResult.output);
if (!Array.isArray(d1Items)) {
  failWithError("Unexpected non-JSON response while listing D1 databases.", d1ListResult.output);
}

const dbExists = d1Items.some((db) => (db.name || db.database_name) === productionDb);

if (dbExists) {
  console.log(`✨ Production D1 database '${productionDb}' exists (preserved, no reset performed).`);
} else {
  console.log(`⚙️ Production D1 database '${productionDb}' does not exist. Creating now...`);
  const createDbResult = executeCommand(
    `bunx wrangler d1 create ${productionDb}`,
    `Creating D1 database '${productionDb}'`
  );

  if (!createDbResult.success) {
    failWithError(`Failed to create D1 database '${productionDb}'.`, createDbResult.error);
  }

  console.log(`🔍 Verifying creation of D1 database '${productionDb}'...`);
  const verifyDbResult = executeCommand("bunx wrangler d1 list --json", "Verifying D1 database creation");
  const verifyDbItems = verifyDbResult.success
    ? parseJsonPayload<Array<{ name?: string; database_name?: string }>>(verifyDbResult.output)
    : null;
  const dbVerified =
    Array.isArray(verifyDbItems) && verifyDbItems.some((db) => (db.name || db.database_name) === productionDb);

  if (!dbVerified) {
    failWithError(`Verification failed: D1 database '${productionDb}' was not found after creation.`, verifyDbResult.error);
  }
  console.log(`✨ Production D1 database '${productionDb}' successfully created and verified.`);
}

console.log("\n🎉 ServeFlow production Cloudflare infrastructure provisioning completed successfully!\n");
