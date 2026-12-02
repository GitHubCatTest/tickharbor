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
              moduleId.includes("/src/core/headless/indicators/") ||
              moduleId.includes("/src/core/headless/utils/TA.ts")
            ) {
              return "chart-extensions"
            }
            if (moduleId.includes("/src/features/chart/datafeed/")) return "datafeed"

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

            const deferredRadixPackages = [
              "/node_modules/@radix-ui/react-dialog/",
              "/node_modules/@radix-ui/react-select/",
              "/node_modules/@radix-ui/react-switch/",
              "/node_modules/@radix-ui/react-tabs/",
              "/node_modules/@radix-ui/react-label/",
            ]
            if (deferredRadixPackages.some((dependency) => moduleId.includes(dependency))) {
              return undefined
            }
            if (
              moduleId.includes("/node_modules/@radix-ui/") ||
              moduleId.includes("/node_modules/@floating-ui/") ||
              [
                "/node_modules/aria-hidden/",
                "/node_modules/react-remove-scroll/",
                "/node_modules/react-remove-scroll-bar/",
                "/node_modules/react-style-singleton/",
                "/node_modules/use-sidecar/",
                "/node_modules/use-callback-ref/",
                "/node_modules/class-variance-authority/",
                "/node_modules/clsx/",
                "/node_modules/tailwind-merge/",
              ].some((dependency) => moduleId.includes(dependency))
            ) {
              return "ui-core"
            }

            return undefined
          },
        },
      },
    },
  }
})
