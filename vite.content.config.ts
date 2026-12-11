import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// content build: one classic script plus one stylesheet, both at fixed paths.
// MV3 content scripts are always classic scripts (the manifest has no `type` key for them),
// so an iife bundle is the only shape that works without a module loader.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: fileURLToPath(new URL("./dist", import.meta.url)),
    // the popup build already cleaned dist, don't wipe its output
    emptyOutDir: false,
    target: "chrome120",
    sourcemap: false,
    cssCodeSplit: false,
    lib: {
      entry: fileURLToPath(new URL("./src/content/index.ts", import.meta.url)),
      formats: ["iife"],
      name: "FaceitSidebarRail",
      fileName: () => "content.js",
      cssFileName: "content",
    },
  },
});
