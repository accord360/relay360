// Install an exact published release. Package authentication belongs in per-user npm config/CI.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(version))
  throw Error(
    "Usage: npm run update:ui -- VERSION (an exact published version)",
  );
const metadata = JSON.parse(
  execFileSync(
    "npm",
    [
      "view",
      `@accord360/ui@${version}`,
      "--json",
      "--registry=https://npm.pkg.github.com",
    ],
    { cwd: root, encoding: "utf8" },
  ),
);
if (
  metadata.name !== "@accord360/ui" ||
  metadata.version !== version ||
  !metadata.dist?.integrity
)
  throw Error("Expected the exact published Accord360 UI release");
execFileSync(
  "npm",
  [
    "install",
    "--save-exact",
    `@accord360/ui@${version}`,
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
  ],
  { cwd: root, stdio: "inherit" },
);
console.log(
  `Installed published @accord360/ui@${version}. Rebuild and run browser checks before use.`,
);
