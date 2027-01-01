import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { isSingleParishDeployment } from "@/lib/deployment";

const greenBadgeClass =
  "border-transparent bg-emerald-600 text-white shadow-none hover:bg-emerald-600";

export function RegistrationOriginBadges({
  paper,
  selfRegistered,
  showSeedOnly = false,
}: {
  paper: boolean;
  selfRegistered: boolean;
  /** Neutral badge for Excel rows that were never paper-entered or signed up. */
  showSeedOnly?: boolean;
}) {
  // Paper / self-registered green badges are a Kijitonyama (single-parish) list aid.
  if (!isSingleParishDeployment()) return null;

  if (!paper && !selfRegistered) {
    if (!showSeedOnly) return <span className="text-muted-foreground">—</span>;
    return (
      <Badge variant="outline" className="font-medium text-muted-foreground">
        Uploaded only
      </Badge>
    );
  }

  return (
    <span className="inline-flex flex-wrap gap-1">
      {paper ? (
        <Badge className={cn(greenBadgeClass)}>Paper</Badge>
      ) : null}
      {selfRegistered ? (
        <Badge className={cn(greenBadgeClass)}>Self registered</Badge>
      ) : null}
    </span>
  );
}
