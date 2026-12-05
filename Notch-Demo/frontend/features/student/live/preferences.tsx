"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/services/api-client";
import type { Me } from "@/services/api-types";
import { ApiFeedback, useLiveSession } from "./workspace";

type Preferences = NonNullable<Me["preferences"]>;

export function LiveStudentPreferences({ firstAccess = false }: { firstAccess?: boolean }) {
  const { me, setMe, t } = useLiveSession();
  const [draft, setDraft] = useState<Preferences>(me.preferences ?? {});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"saved" | "editing">("editing");
  const [error, setError] = useState<unknown>(null);

  function setField<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    setDraft(previous => ({ ...previous, [key]: value }));
    setStatus("editing");
  }

  const selectClass = "min-h-11 w-full rounded-xl border bg-background px-3";
  const noPreference = <option value="">{t("No preference", "لا تفضيل")}</option>;
  return <Card className="mx-auto max-w-xl space-y-5 p-5 sm:p-6">
    <h1 className="text-2xl font-semibold">{t("Learning preferences", "تفضيلات التعلّم")}</h1>
    <form className="space-y-4" onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      setStatus("editing");
      setError(null);
      try {
        const preferences = await api.savePreferences(draft);
        setDraft(preferences);
        setMe({ ...me, preferences });
        setStatus("saved");
      } catch (failure) {
        setError(failure);
      } finally {
        setBusy(false);
      }
    }}>
      <fieldset className="space-y-4" disabled={busy}>
        <label className="block space-y-1">
          <span>{t("Preferred presentation", "طريقة العرض المفضّلة")}</span>
          <select className={selectClass} value={draft.presentation ?? ""} onChange={event =>
            setField("presentation", (event.target.value || undefined) as Preferences["presentation"])}>
            {noPreference}
            <option value="short">{t("Concise", "مختصر")}</option>
            <option value="detailed">{t("Detailed", "مفصّل")}</option>
            <option value="steps">{t("Step by step", "خطوة بخطوة")}</option>
            <option value="example">{t("Worked examples", "أمثلة محلولة")}</option>
          </select>
        </label>
      </fieldset>
      <ApiFeedback error={error} t={t} />
      {status === "saved" && <p role="status">{t("Preferences saved.", "تم حفظ التفضيلات.")}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy}>{busy ? t("Saving…", "جارٍ الحفظ…") : t("Save preferences", "حفظ التفضيلات")}</Button>
        {firstAccess && <Button asChild variant="outline"><Link href="/student">{t("Continue to home", "المتابعة إلى الصفحة الرئيسية")}</Link></Button>}
      </div>
    </form>
  </Card>;
}
