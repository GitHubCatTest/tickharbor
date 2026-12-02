import { useChartT } from "@/features/chart/hooks/use-chart-t";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { AlertCenter } from "@/features/alerts/AlertCenter";

interface AlertsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPrice?: number | null;
}

export function AlertsDialog({ open, onOpenChange, initialPrice }: AlertsDialogProps) {
  const { t } = useChartT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-[min(96vw,72rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("al.title")}</DialogTitle>
          <DialogDescription>{t("al.desc")}</DialogDescription>
        </DialogHeader>
        <AlertCenter initialPrice={initialPrice} />
      </DialogContent>
    </Dialog>
  );
}
