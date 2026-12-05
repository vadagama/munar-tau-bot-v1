import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({ envDir: "../admin", plugins: [react()] });
