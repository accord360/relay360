import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// Same allowlisted proxy in development and the production host; no build-time secrets.
import { handleApi } from "./server/proxy.mjs";
export default defineConfig({
  plugins: [
    react(),
    {
      name: "relay-api-bridge",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url?.startsWith("/api/")) void handleApi(req, res);
          else next();
        });
      },
    },
  ],
  server: { strictPort: true },
});
