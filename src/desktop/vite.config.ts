import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  root: "renderer",
  base: "./",
  plugins: [solid(), tailwindcss()],
  resolve: {
    dedupe: ["solid-js"],
    alias: {
      "lucide-solid": fileURLToPath(import.meta.resolve("lucide-solid")),
    },
  },
  build: {
    outDir: "../dist/renderer",
    emptyOutDir: true,
  },
});
