import { useState } from "react";
import { Archive, ChevronDown, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { copyTextToClipboard, createCurrentShareUrl } from "@/features/share/share-link";
import { BackupDialog } from "@/features/backup/BackupDialog";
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
  const [backupOpen, setBackupOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState("");
  const { t } = useChartT();

  const copyShareLink = async () => {
    try {
      const url = createCurrentShareUrl(window.location.href);
      if (!url || !(await copyTextToClipboard(url))) throw new Error("clipboard unavailable");
      setShareFeedback(t("share.copied", { defaultValue: "Share link copied." }));
    } catch {
      setShareFeedback(t("share.copyFailed", { defaultValue: "The share link could not be copied." }));
    }
    window.setTimeout(() => setShareFeedback(""), 2_500);
  };

  return (
    <>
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
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={(event) => {
            event.preventDefault();
            void copyShareLink();
          }}
        >
          <Share2 className="size-4" /> {t("share.copyLink", { defaultValue: "Copy share link" })}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setBackupOpen(true)}>
          <Archive className="size-4" /> {t("backup.menuItem", { defaultValue: "Backup & restore" })}
        </DropdownMenuItem>
        {shareFeedback && (
          <div role="status" className="px-2 py-1.5 text-xs text-muted-foreground">
            {shareFeedback}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
    <BackupDialog open={backupOpen} onOpenChange={setBackupOpen} />
    </>
  );
}
