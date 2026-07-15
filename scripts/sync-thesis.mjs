import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "..");
const repoRoot = path.resolve(appRoot, "..");
const source = path.join(repoRoot, "docs", "thesis", "main.pdf");
const targetDir = path.join(appRoot, "public", "library");
const target = path.join(targetDir, "main.pdf");

fs.mkdirSync(targetDir, { recursive: true });

if (!fs.existsSync(source)) {
  console.warn(`[sync:thesis] No existe ${source}. El lector arrancara sin PDF inicial.`);
  process.exit(0);
}

fs.copyFileSync(source, target);
const stats = fs.statSync(target);
console.log(`[sync:thesis] Copiado main.pdf (${stats.size} bytes) a ${target}`);
