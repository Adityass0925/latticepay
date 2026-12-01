import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// LatticePay only talks to QoreChain's EVM JSON-RPC (and the QoreX extension),
// which browsers may call directly, so the build is a plain static site.
// `base: "./"` makes every asset path relative, so the same build works at
// the root (`vite preview`) and under a sub-path such as GitHub Pages'
// https://<user>.github.io/latticepay/. Tabs live in the URL hash (#qday),
// so no server-side routing is needed.
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { port: 5173 },
});
