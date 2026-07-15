import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./" produces relative asset paths that work on both Vercel (root)
// and GitHub Pages (served from /<repo>/) without further config.
export default defineConfig({
  base: "./",
  plugins: [react()],
});
