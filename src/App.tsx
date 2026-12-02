import { TradingTerminal } from "@/features/chart/components/TradingTerminal"
import { usePersistentState } from "@/features/chart/hooks/use-persistent-state"
import { WorkspaceShell } from "@/features/workspace/WorkspaceShell"
import {
  normalizeWorkspaceLayoutId,
  type WorkspaceLayoutId,
} from "@/features/workspace/workspace-layout"
import "@/features/chart/chart.css"

export function App() {
  const [storedLayout, setStoredLayout] = usePersistentState<unknown>(
    "workspace.layout",
    "1x1",
  )
  const layout = normalizeWorkspaceLayoutId(storedLayout)
  const setWorkspaceLayout = (next: WorkspaceLayoutId) => setStoredLayout(next)

  return (
    <div className="chart-app h-svh w-screen overflow-hidden">
      {layout === "1x1" ? (
        <TradingTerminal
          className="h-full w-full"
          workspaceLayout={layout}
          onWorkspaceLayoutChange={setWorkspaceLayout}
        />
      ) : (
        <WorkspaceShell
          layout={layout}
          onLayoutChange={setWorkspaceLayout}
          className="h-full w-full"
        />
      )}
    </div>
  )
}

export default App
