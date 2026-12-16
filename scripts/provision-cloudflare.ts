import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

console.log("Starting ServeFlow Cloudflare infrastructure provisioning...");

const apiToken = process.env.CLOUDFLARE_API_TOKEN;
if (!apiToken?.trim()) {
  console.error("CLOUDFLARE_API_TOKEN is missing. Provisioning requires a Cloudflare API token with D1 and R2 edit permissions.");
  process.exit(1);
}

type CommandResult = { success: boolean; output: string; error: string };

function run(command: string, description: string): CommandResult {
  console.log("\n" + description);
  try {
    const output = execSync(command, {
      encoding: "utf8",
      env: { ...process.env, CLOUDFLARE_API_TOKEN: apiToken },
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { success: true, output: output.trim(), error: "" };
  } catch (error: any) {
    return {
      success: false,
      output: String(error?.stdout || "").trim(),
      error: String(error?.stderr || error?.message || "").trim(),
    };
  }
}

function fail(message: string, detail = ""): never {
  console.error("Provisioning failed: " + message);
  if (detail) console.error(detail.replaceAll(apiToken!, "[REDACTED]"));
  process.exit(1);
}

function parseJson(raw: string): any {
  const start = raw.search(/[\\[{]/);
  if (start < 0) return null;
  try { return JSON.parse(raw.slice(start)); } catch { return null; }
}

function databaseRows(raw: string): any[] {
  const parsed = parseJson(raw);
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.result)) return parsed.result;
  if (Array.isArray(parsed?.databases)) return parsed.databases;
  return [];
}

function databaseName(row: any): string | undefined {
  return row?.name || row?.database_name;
}

function databaseId(row: any): string | undefined {
  return row?.uuid || row?.database_id || row?.id;
}

// Ensure the production R2 bucket exists. Existing buckets and their contents are preserved.
const bucket = "serveflow-uploads";
const bucketInfo = run(`bunx wrangler r2 bucket info ${bucket} --json`, `Checking R2 bucket ${bucket}`);
if (!bucketInfo.success) {
  const err = bucketInfo.error.toLowerCase();
  const missing = err.includes("not found") || err.includes("does not exist") || err.includes("10006") || err.includes("404");
  if (!missing) fail("Could not inspect the R2 bucket. Check the API token permissions.", bucketInfo.error);
  const created = run(`bunx wrangler r2 bucket create ${bucket}`, `Creating R2 bucket ${bucket}`);
  if (!created.success) fail("Could not create the R2 bucket.", created.error);
} else {
  console.log(`R2 bucket ${bucket} already exists; leaving it untouched.`);
}

// Ensure the production D1 database exists and obtain its real UUID.
const listBefore = run("bunx wrangler d1 list --json", "Listing existing D1 databases");
if (!listBefore.success) fail("Could not list D1 databases. Check the API token permissions.", listBefore.error);

let db = databaseRows(listBefore.output).find((row) => databaseName(row) === "serveflow-db");
if (!db) {
  const created = run("bunx wrangler d1 create serveflow-db", "Creating D1 database serveflow-db");
  if (!created.success) fail("Could not create D1 database serveflow-db.", created.error);
  const listAfter = run("bunx wrangler d1 list --json", "Verifying the new D1 database");
  if (!listAfter.success) fail("Database creation ran, but verification failed.", listAfter.error);
  db = databaseRows(listAfter.output).find((row) => databaseName(row) === "serveflow-db");
}

const id = databaseId(db);
if (!id || !/^[0-9a-f-]{32,36}$/i.test(id)) {
  fail("The D1 database was found, but Wrangler did not return a usable database UUID. No deployment was attempted.");
}

// Write the real production database ID into Wrangler config before deployment.
const configPath = "wrangler.jsonc";
let config: any;
try {
  config = JSON.parse(readFileSync(configPath, "utf8"));
} catch (error: any) {
  fail(`Could not parse ${configPath}; it must be valid JSONC without unsupported comments for this provisioning step.`, error?.message || "");
}

const productionBinding = config.d1_databases?.find((item: any) => item.binding === "DB");
if (!productionBinding) fail("No production D1 binding named DB exists in wrangler.jsonc.");
if (productionBinding.database_id !== id) {
  productionBinding.database_id = id;
  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
  console.log("Updated wrangler.jsonc with the verified production D1 database ID.");
} else {
  console.log("wrangler.jsonc already contains the correct production D1 database ID.");
}

console.log("Cloudflare infrastructure is ready. Existing resources were preserved.");
