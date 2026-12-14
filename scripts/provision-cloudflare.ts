import { execSync } from "node:child_process";

console.log("🚀 Starting ServeFlow Production Cloudflare Infrastructure Provisioning...");

// 1. Security check: CLOUDFLARE_API_TOKEN is mandatory for production provisioning
const apiToken = process.env.CLOUDFLARE_API_TOKEN;
if (!apiToken || apiToken.trim() === "") {
  console.error("❌ Authentication Error: CLOUDFLARE_API_TOKEN environment variable is missing or empty.");
  console.error("   Production provisioning requires a valid Cloudflare API token with R2 and D1 edit permissions.");
  process.exit(1);
}

function executeCommand(command: string, description: string): { success: boolean; output: string; error: string } {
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
    const stderr = (error.stderr || error.message || "").toString();
    return { success: false, output: "", error: stderr };
  }
}

// Helper to analyze error causes
function classifyError(stderr: string): { isAuth: boolean; isPermission: boolean; isNetwork: boolean } {
  const lower = stderr.toLowerCase();
  const isAuth = lower.includes("unauthorized") || lower.includes("authentication") || lower.includes("token") || lower.includes("expired") || lower.includes("login");
  const isPermission = lower.includes("permission") || lower.includes("forbidden") || lower.includes("access denied") || lower.includes("scopes");
  const isNetwork = lower.includes("network") || lower.includes("timeout") || lower.includes("connect") || lower.includes("dns");
  return { isAuth, isPermission, isNetwork };
}

// 2. Production R2 Bucket: serveflow-uploads
const productionBucket = "serveflow-uploads";
console.log(`\n--- Inspecting Production R2 Bucket: '${productionBucket}' ---`);

const r2ListResult = executeCommand("npx wrangler r2 bucket list", "Checking existing R2 buckets");

if (!r2ListResult.success) {
  const classified = classifyError(r2ListResult.error);
  console.error(`❌ Failed to list R2 buckets.`);
  console.error(r2ListResult.error);
  if (classified.isAuth) {
    console.error("🔑 Cause: Cloudflare Authentication Failed. Please verify CLOUDFLARE_API_TOKEN.");
  } else if (classified.isPermission) {
    console.error("🔒 Cause: Insufficient API Token Permissions. Ensure token has 'Workers R2 Storage: Edit'.");
  } else if (classified.isNetwork) {
    console.error("🌐 Cause: Network or API connectivity failure.");
  }
  process.exit(1);
}

// Check existence robustly from output (checking lines or JSON if output contains JSON)
let bucketExists = false;
try {
  // Try parsing as JSON if wrangler supports or outputs json lines
  if (r2ListResult.output.startsWith("[") || r2ListResult.output.startsWith("{")) {
    const parsed = JSON.parse(r2ListResult.output);
    const items = Array.isArray(parsed) ? parsed : parsed.result || [];
    bucketExists = items.some((b: any) => (b.name || b.bucket_name || b) === productionBucket);
  } else {
    // Check line-by-line or word boundary
    const lines = r2ListResult.output.split("\n").map(l => l.trim());
    bucketExists = lines.some(line => line === productionBucket || line.includes(`name: ${productionBucket}`) || line.includes(`"${productionBucket}"`));
  }
} catch {
  bucketExists = r2ListResult.output.includes(productionBucket);
}

if (bucketExists) {
  console.log(`✨ Production R2 bucket '${productionBucket}' exists and is verified.`);
} else {
  console.log(`⚙️ Production R2 bucket '${productionBucket}' does not exist. Creating now...`);
  const createResult = executeCommand(`npx wrangler r2 bucket create ${productionBucket}`, `Creating R2 bucket '${productionBucket}'`);
  
  if (!createResult.success) {
    console.error(`❌ Failed to create R2 bucket '${productionBucket}'.`);
    console.error(createResult.error);
    const classified = classifyError(createResult.error);
    if (classified.isPermission) {
      console.error("🔒 Cause: API Token lacks R2 Edit permissions.");
    }
    process.exit(1);
  }
  
  // Verify after creation
  console.log(`🔍 Verifying creation of R2 bucket '${productionBucket}'...`);
  const verifyResult = executeCommand("npx wrangler r2 bucket list", "Verifying R2 bucket creation");
  if (!verifyResult.success || !verifyResult.output.includes(productionBucket)) {
    console.error(`❌ Verification failed: R2 bucket '${productionBucket}' was not found after creation attempt.`);
    process.exit(1);
  }
  console.log(`✨ Production R2 bucket '${productionBucket}' successfully created and verified.`);
}

// 3. Production D1 Database: serveflow-db
const productionDb = "serveflow-db";
console.log(`\n--- Inspecting Production D1 Database: '${productionDb}' ---`);

const d1ListResult = executeCommand("npx wrangler d1 list", "Checking existing D1 databases");

if (!d1ListResult.success) {
  const classified = classifyError(d1ListResult.error);
  console.error(`❌ Failed to list D1 databases.`);
  console.error(d1ListResult.error);
  if (classified.isAuth) {
    console.error("🔑 Cause: Cloudflare Authentication Failed.");
  } else if (classified.isPermission) {
    console.error("🔒 Cause: Insufficient API Token Permissions. Ensure token has 'Workers D1: Edit'.");
  }
  process.exit(1);
}

let dbExists = false;
try {
  if (d1ListResult.output.startsWith("[") || d1ListResult.output.startsWith("{")) {
    const parsed = JSON.parse(d1ListResult.output);
    const items = Array.isArray(parsed) ? parsed : parsed.result || [];
    dbExists = items.some((db: any) => (db.name || db.database_name || db) === productionDb);
  } else {
    dbExists = d1ListResult.output.includes(productionDb);
  }
} catch {
  dbExists = d1ListResult.output.includes(productionDb);
}

if (dbExists) {
  console.log(`✨ Production D1 database '${productionDb}' exists (preserved, no reset performed).`);
} else {
  console.log(`⚙️ Production D1 database '${productionDb}' does not exist. Creating now...`);
  const createDbResult = executeCommand(`npx wrangler d1 create ${productionDb}`, `Creating D1 database '${productionDb}'`);
  
  if (!createDbResult.success) {
    console.error(`❌ Failed to create D1 database '${productionDb}'.`);
    console.error(createDbResult.error);
    process.exit(1);
  }
  
  // Verify after creation
  console.log(`🔍 Verifying creation of D1 database '${productionDb}'...`);
  const verifyDbResult = executeCommand("npx wrangler d1 list", "Verifying D1 database creation");
  if (!verifyDbResult.success || !verifyDbResult.output.includes(productionDb)) {
    console.error(`❌ Verification failed: D1 database '${productionDb}' was not found after creation attempt.`);
    process.exit(1);
  }
  console.log(`✨ Production D1 database '${productionDb}' successfully created and verified.`);
}

console.log("\n🎉 ServeFlow production Cloudflare infrastructure provisioning completed successfully!\n");
