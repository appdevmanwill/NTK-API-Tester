import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  define: {
    // Version awareness: stamp each build so stale-bundle issues are visible
    // in the UI (My Profile footer) and acceptance can verify freshness.
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      // Use /api/ (with trailing slash) so /api-keys is NOT proxied
      "/api/": {
        target: mode === "verification" ? "http://127.0.0.1:43001" : "http://127.0.0.1:3001",
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
  },
}));
