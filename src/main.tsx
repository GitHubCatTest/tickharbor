import React from "react"
import ReactDOM from "react-dom/client"
import { BrowserRouter } from "react-router-dom"
import App from "./App"
import { ErrorBoundary } from "@/components/ErrorBoundary"
import { PwaStatus } from "@/pwa"
import "@/i18n"
import "@/styles/index.css"
import { consumeShareStateFromLocation } from "@/features/share/share-link"

const shareStateErrors = consumeShareStateFromLocation()
if (shareStateErrors.length > 0) {
  console.warn("Ignored invalid shared chart state", shareStateErrors)
}

const rootElement = document.getElementById("root")
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <ErrorBoundary>
          <App />
          <PwaStatus />
        </ErrorBoundary>
      </BrowserRouter>
    </React.StrictMode>
  )
}
