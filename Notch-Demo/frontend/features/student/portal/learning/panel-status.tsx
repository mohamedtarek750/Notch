"use client";

import { WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { UI } from "./strings";
import { ApiFeedback, useLearningSession as useLiveSession } from "./session";

/** Shared loading / error / offline / empty line for one panel. Renders nothing when the panel has data. */
export function PanelStatus({ loading, error, empty, emptyText, onRetry }: {
  loading: boolean; error: unknown; empty?: boolean; emptyText?: string; onRetry?: () => void;
}) {
  const { t, tp } = useLiveSession();
  if (error) return <div className="space-y-2">
    <ApiFeedback error={error} t={t} />
    {onRetry && <Button size="sm" variant="outline" onClick={onRetry}>{t("Retry", "حاول مجدداً")}</Button>}
  </div>;
  if (loading) return <p role="status" className="text-base text-muted-foreground">{t("Loading…", "جارٍ التحميل…")}</p>;
  if (empty) return <p role="status" className="text-base text-muted-foreground">{emptyText ?? tp(UI.chooseConcept)}</p>;
  return null;
}

export function OfflineNotice() {
  const { tp } = useLiveSession();
  return <p role="status" data-testid="offline-notice" className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning-soft p-3 text-base text-warning-ink">
    <WifiOff className="size-4 shrink-0" aria-hidden="true" />{tp(UI.offline)}
  </p>;
}
