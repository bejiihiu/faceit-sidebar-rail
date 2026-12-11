import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// popup build: a plain page build, so React and Tailwind behave like on any website.
export default defineConfig({
  root: fileURLToPath(new URL("./src/popup", import.meta.url)),
  publicDir: fileURLToPath(new URL("./public", import.meta.url)),
  plugins: [react(), tailwindcss()],
  base: "./",
  build: {
    outDir: fileURLToPath(new URL("./dist", import.meta.url)),
    // first of the two builds, so it owns the initial clean
    emptyOutDir: true,
    target: "chrome120",
    sourcemap: false,
    rollupOptions: {
      input: {
        popup: fileURLToPath(
          new URL("./src/popup/popup.html", import.meta.url),
        ),
      },
    },
  },
});
