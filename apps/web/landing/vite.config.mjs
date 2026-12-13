import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Keep console-only copy, including simulation instructions, out of public assets.
const sources = ["landing.tsx", "public-site.tsx", "i18n.tsx"]
  .map((file) =>
    readFileSync(new URL("../src/" + file, import.meta.url), "utf8"),
  )
  .join("\n");

export default defineConfig({
  publicDir: "../public",
  plugins: [
    react(),
    {
      name: "public-catalog",
      enforce: "pre",
      transform(code, id) {
        if (!/\/src\/locales\/(en|hi)\.json$/.test(id)) return;
        const entries = Object.entries(JSON.parse(code)).filter(([key]) =>
          sources.includes(JSON.stringify(key)),
        );
        return JSON.stringify(Object.fromEntries(entries));
      },
    },
  ],
});
