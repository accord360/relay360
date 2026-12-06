// Import a release artifact; never copy source/CSS from Auth360 or the shared sibling.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { resolve, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
const root = fileURLToPath(new URL("../", import.meta.url));
const artifact = process.argv[2];
if (!artifact)
  throw Error(
    "Usage: npm run update:ui -- /absolute/path/to/accord360-ui-VERSION.tgz",
  );
const source = resolve(artifact);
const metadata = JSON.parse(
  execFileSync("tar", ["-xOf", source, "package/package.json"], {
    encoding: "utf8",
  }),
);
if (
  metadata.name !== "@accord360/ui" ||
  !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(metadata.version)
)
  throw Error("Expected a versioned @accord360/ui release artifact");
const name = `accord360-ui-${metadata.version}.tgz`;
const target = resolve(root, "vendor", name);
mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
const packagePath = resolve(root, "package.json");
const packageJSON = JSON.parse(readFileSync(packagePath, "utf8"));
packageJSON.dependencies["@accord360/ui"] = `file:vendor/${name}`;
writeFileSync(packagePath, JSON.stringify(packageJSON, null, 2) + "\n");
const sha256 = createHash("sha256").update(readFileSync(target)).digest("hex");
writeFileSync(
  resolve(root, "vendor/provenance.json"),
  JSON.stringify(
    {
      name: metadata.name,
      version: metadata.version,
      artifact: name,
      sha256,
      sourceProject: "Accord360 UI",
      sourceArtifact: basename(source),
    },
    null,
    2,
  ) + "\n",
);
execFileSync(
  "npm",
  [
    "install",
    `./vendor/${name}`,
    "--save",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
  ],
  { cwd: root, stdio: "inherit" },
);
console.log(
  `Imported ${metadata.name}@${metadata.version}: ${sha256}. Rebuild and rerun browser/Compose checks before use.`,
);
