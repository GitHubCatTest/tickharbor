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
          manualChunks(id) {
            const moduleId = id.replace(/\\/g, "/")

            if (
              moduleId.includes("/src/core/headless/overlays/") ||
              moduleId.includes("/src/core/headless/indicators/")
            ) {
              return "chart-extensions"
            }
            if (moduleId.includes("/src/features/chart/datafeed/")) return "datafeed"
            if (moduleId.includes("/src/core/")) return "chart-core"

            if (!moduleId.includes("/node_modules/")) return undefined

            if (moduleId.includes("/node_modules/klinecharts/")) return "klinecharts"
            if (
              [
                "/node_modules/react/",
                "/node_modules/react-dom/",
                "/node_modules/react-router/",
                "/node_modules/react-router-dom/",
                "/node_modules/scheduler/",
              ].some((dependency) => moduleId.includes(dependency))
            ) {
              return "react"
            }
            if (
              [
                "/node_modules/i18next/",
                "/node_modules/react-i18next/",
                "/node_modules/i18next-browser-languagedetector/",
                "/node_modules/i18next-http-backend/",
              ].some((dependency) => moduleId.includes(dependency))
            ) {
              return "i18n"
            }

            return undefined
          },
        },
      },
    },
  }
})
