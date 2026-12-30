#!/usr/bin/env node
// Copies axe-core into the E2E-only web build so CSP `script-src 'self'` allows it.
import { copyFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = require.resolve("axe-core/axe.min.js");
const target = join(root, "apps", "web", "dist", "axe.min.js");
copyFileSync(source, target);
console.log(`copied axe-core to ${target}`);
