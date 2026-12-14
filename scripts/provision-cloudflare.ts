import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

console.log("🚀 Starting Cloudflare infrastructure provisioning for ServeFlow...");

function runCommand(command: string, description: string): string {
  console.log(`\n📦 [Provision] ${description}`);
  console.log(`$ ${command}`);
  try {
    const output = execSync(command, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    console.log(`✅ Success: ${description}`);
    return output;
  } catch (error: any) {
    const stderr = error.stderr || error.message || "";
    console.warn(`⚠️ Warning during: ${description}`);
    console.warn(stderr);
    return "";
  }
}

// 1. Check / Create R2 Buckets
console.log("\n--- Checking R2 Storage Buckets ---");
const r2ListOutput = runCommand("npx wrangler r2 bucket list", "Listing existing R2 buckets");

const productionBucket = "serveflow-uploads";
const stagingBucket = "serveflow-uploads-staging";

if (r2ListOutput.includes(productionBucket)) {
  console.log(`✨ R2 bucket '${productionBucket}' already exists.`);
} else {
  console.log(`⚙️ R2 bucket '${productionBucket}' not found. Creating...`);
  runCommand(`npx wrangler r2 bucket create ${productionBucket}`, `Creating production R2 bucket ${productionBucket}`);
}

if (r2ListOutput.includes(stagingBucket)) {
  console.log(`✨ R2 bucket '${stagingBucket}' already exists.`);
} else {
  console.log(`⚙️ R2 bucket '${stagingBucket}' not found. Creating...`);
  runCommand(`npx wrangler r2 bucket create ${stagingBucket}`, `Creating staging R2 bucket ${stagingBucket}`);
}

// 2. Check D1 Databases (Without resetting or deleting existing ones)
console.log("\n--- Checking D1 Databases ---");
const d1ListOutput = runCommand("npx wrangler d1 list", "Listing existing D1 databases");

const productionDb = "serveflow-db";
const stagingDb = "serveflow-db-staging";

if (d1ListOutput.includes(productionDb)) {
  console.log(`✨ D1 database '${productionDb}' already exists (preserved).`);
} else {
  console.log(`⚙️ D1 database '${productionDb}' not found in list. Creating D1 database...`);
  runCommand(`npx wrangler d1 create ${productionDb}`, `Creating D1 database ${productionDb}`);
}

if (d1ListOutput.includes(stagingDb)) {
  console.log(`✨ D1 database '${stagingDb}' already exists (preserved).`);
} else {
  console.log(`⚙️ D1 database '${stagingDb}' not found in list. Creating D1 staging database...`);
  runCommand(`npx wrangler d1 create ${stagingDb}`, `Creating D1 database ${stagingDb}`);
}

console.log("\n🎉 Cloudflare infrastructure provisioning check completed successfully!\n");
