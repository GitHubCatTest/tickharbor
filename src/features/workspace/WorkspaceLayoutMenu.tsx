import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  WORKSPACE_LAYOUTS,
  getWorkspaceLayout,
  normalizeWorkspaceLayoutId,
  type WorkspaceLayoutDefinition,
  type WorkspaceLayoutId,
} from "./workspace-layout";

function LayoutGlyph({ layout, className }: {
  layout: WorkspaceLayoutDefinition;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("grid h-4 w-5 shrink-0 gap-0.5", className)}
      style={{
        gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${layout.rows}, minmax(0, 1fr))`,
      }}
    >
      {layout.cellIds.map((id) => (
        <span
          key={id}
          className="rounded-[1px] border border-current bg-current/20"
        />
      ))}
    </span>
  );
}

export interface WorkspaceLayoutMenuProps {
  value: WorkspaceLayoutId;
  onValueChange: (layout: WorkspaceLayoutId) => void;
  align?: "start" | "center" | "end";
  triggerClassName?: string;
}

/** Accessible layout picker shared by the full terminal and workspace shell. */
export function WorkspaceLayoutMenu({
  value,
  onValueChange,
  align = "start",
  triggerClassName,
}: WorkspaceLayoutMenuProps) {
  const activeLayout = getWorkspaceLayout(value);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Chart layout: ${activeLayout.label}`}
          title="Chart layout"
          className={cn("h-7 shrink-0 gap-1.5 px-2", triggerClassName)}
        >
          <LayoutGlyph layout={activeLayout} />
          <span className="hidden whitespace-nowrap xl:inline">
            {activeLayout.shortLabel}
          </span>
          <ChevronDown className="hidden size-3 text-muted-foreground lg:inline" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-64">
        <DropdownMenuLabel>Chart layout</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => onValueChange(normalizeWorkspaceLayoutId(next))}
        >
          {WORKSPACE_LAYOUTS.map((layout) => (
            <DropdownMenuRadioItem
              key={layout.id}
              value={layout.id}
              className="gap-3 py-2"
            >
              <LayoutGlyph layout={layout} className="h-5 w-6" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{layout.label}</span>
                <span className="block text-xs text-muted-foreground">
                  {layout.description}
                </span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
