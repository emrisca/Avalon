#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rawArg = process.argv[2]?.trim();
if (!rawArg) {
  console.error("Usage: node scripts/release/bump-version.mjs <semver>");
  process.exit(1);
}

const version = rawArg.replace(/^v/, "");
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`Invalid semver version: "${rawArg}"`);
  process.exit(1);
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// 1. apps/desktop/src-tauri/tauri.conf.json
const tauriConfPath = path.join(repoRoot, "apps/desktop/src-tauri/tauri.conf.json");
const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, "utf8"));
tauriConf.version = version;
fs.writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 2) + "\n", "utf8");

// 2. apps/desktop/src-tauri/Cargo.toml
const cargoTomlPath = path.join(repoRoot, "apps/desktop/src-tauri/Cargo.toml");
const cargoToml = fs.readFileSync(cargoTomlPath, "utf8");
const nextCargoToml = cargoToml.replace(
  /^version\s*=\s*"[^"]+"/m,
  `version = "${version}"`,
);
if (nextCargoToml === cargoToml && !cargoToml.includes(`version = "${version}"`)) {
  console.error("Failed to update version in apps/desktop/src-tauri/Cargo.toml");
  process.exit(1);
}
fs.writeFileSync(cargoTomlPath, nextCargoToml, "utf8");

// 3. apps/desktop/package.json
const desktopPkgPath = path.join(repoRoot, "apps/desktop/package.json");
const desktopPkg = JSON.parse(fs.readFileSync(desktopPkgPath, "utf8"));
desktopPkg.version = version;
fs.writeFileSync(desktopPkgPath, JSON.stringify(desktopPkg, null, 2) + "\n", "utf8");

console.log(`Synced Allegedly desktop release version to ${version} across tauri.conf.json, Cargo.toml, and apps/desktop/package.json.`);
