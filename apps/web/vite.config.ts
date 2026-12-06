import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// Same allowlisted proxy in development and the production host; no build-time secrets.
import { guardFrontend } from "./server/routes.mjs";
import { dashboardAuth } from "./server/auth.mjs";
import { handleApi } from "./server/proxy.mjs";
export default defineConfig({
  plugins: [
    react(),
    {
      name: "relay-api-bridge",
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (/^\/(?:src\/|@|node_modules\/)/.test(req.url || ""))
            return next();
          if (await dashboardAuth.handle(req, res)) return;
          if (req.url?.startsWith("/api/")) void handleApi(req, res);
          else if (!(await guardFrontend(req, res, dashboardAuth))) next();
        });
      },
    },
  ],
  server: { strictPort: true },
});
