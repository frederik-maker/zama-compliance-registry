import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The Zama relayer SDK uses WASM and Node-targeting APIs in some paths.
// Polyfill globalThis.global for browsers and ensure top-level await is allowed.
export default defineConfig({
  plugins: [react()],
  define: {
    global: "globalThis",
  },
  optimizeDeps: {
    exclude: ["@zama-fhe/relayer-sdk"],
  },
  server: {
    port: 5173,
    host: true,
  },
  build: {
    target: "es2022",
  },
});
