import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  return {
    base: process.env.BASE_PATH ?? "/",
    plugins: [react(), tailwindcss()],
    define:
      mode === "development"
        ? { "process.env.NODE_ENV": JSON.stringify("production") }
        : undefined,
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            klinecharts: ["klinecharts"],
            react: ["react", "react-dom", "react-router-dom"],
            ui: ["radix-ui", "lucide-react", "class-variance-authority", "clsx", "tailwind-merge"],
            i18n: ["i18next", "react-i18next", "i18next-browser-languagedetector", "i18next-http-backend"],
          },
        },
      },
    },
  }
})
