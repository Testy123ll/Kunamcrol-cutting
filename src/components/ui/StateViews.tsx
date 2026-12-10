import { AlertCircle, Inbox, Loader2 } from "lucide-react";
import { Button } from "./Button";
import { Card } from "./Card";

export function LoadingState({ message = "Loading..." }: { message?: string }) {
  return (
    <Card className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <Loader2 className="h-6 w-6 animate-spin text-[#0F62FE]" />
      <p className="text-sm font-medium text-[#5A6475]">{message}</p>
    </Card>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Card className="flex flex-col items-center justify-center gap-3 border-[#FECACA] bg-[#FEF2F2] py-10 text-center">
      <AlertCircle className="h-6 w-6 text-[#991B1B]" />
      <p className="text-sm font-medium text-[#991B1B]">{message}</p>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try Again
        </Button>
      ) : null}
    </Card>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <Card className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <Inbox className="h-7 w-7 text-[#8B95A5]" />
      <h3 className="text-base font-semibold text-[#151922]">{title}</h3>
      <p className="max-w-sm text-sm text-[#5A6475]">{description}</p>
      {actionLabel && onAction ? (
        <Button size="sm" className="mt-2" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </Card>
  );
}
