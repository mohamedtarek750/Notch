"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, ApiError, type ApiClient } from "@/services/api-client";
import { episodeClient } from "./diagnosis-state";
import { createPracticeSession, itemChoices, separateWorkedSteps } from "@/services/practice-session";
import type { AttemptResult, HintResult, Item } from "@/services/api-types";
import { ApiFeedback, useLearningSession as useLiveSession } from "./session";

/** Practice for one objective. Keyed by objective by the caller; switching language keeps its state.
 * With `episodeId`, items are issued through the diagnosis episode, so they are bound to its current stage.
 * With `client`, items come from that source (a teaching checkpoint); `single` asks one question only and
 * `autoStart` opens it at once. Answers and hints always go through the normal attempt and hint services. */
export function PracticeCard({ courseId, objectiveId, onAnswered, disabled, episodeId, client, single, autoStart }: { courseId: string; objectiveId: string; onAnswered?: () => void; disabled?: boolean; episodeId?: string; client?: Pick<ApiClient, "next" | "attempt" | "hint">; single?: boolean; autoStart?: boolean }) {
  const { t, text } = useLiveSession();
  const [session] = useState(() => createPracticeSession(courseId, client ?? (episodeId ? episodeClient(episodeId) : api)));
  const [item, setItem] = useState<Item | null>(null);
  const [selected, setSelected] = useState("");
  const [hint, setHint] = useState<HintResult | null>(null);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function action(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(null);
    try { await operation(); } catch (e) { setError(e); } finally { setBusy(false); }
  }
  async function next() {
    await action(async () => {
      const nextItem = await session.next({ objective_id: objectiveId });
      setItem(nextItem); setSelected(""); setHint(null); setResult(null);
    });
  }
  const started = useRef(false);
  useEffect(() => {
    if (!autoStart || started.current) return;
    started.current = true;
    void next();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens the first item once on mount
  }, [autoStart]);
  const pendingAnswer = session.hasPendingAttempt();
  const pendingHint = session.hasPendingHint();
  const choices = item ? itemChoices(item) : [];
  // Every published question for this concept was answered: information, not an error, and nothing to start.
  const exhausted = error instanceof ApiError && error.code === "practice_exhausted";
  return <div className="space-y-4">
    {exhausted
      ? <p role="status" className="rounded-xl bg-info-soft p-4 text-info-ink" data-testid="practice-exhausted">{t("You’ve answered every question available for this concept. New questions will appear here when more are published. You can continue to the next step.", "أجبت عن كل الأسئلة المتاحة لهذا المفهوم. ستظهر هنا أسئلة جديدة عند نشر المزيد، ويمكنك المتابعة إلى الخطوة التالية.")}</p>
      : <ApiFeedback error={error} t={t} />}
    {busy && <p role="status">{t("Please wait…", "يرجى الانتظار…")}</p>}
    {!item ? !exhausted && <Button disabled={busy || disabled} onClick={next}>{t("Start practice", "بدء التدريب")}</Button> : <Card>
      <CardHeader><CardTitle>{text(item.prompt)}</CardTitle>{item.kind === "critique" && <p className="text-base text-muted-foreground">{t("Choose the first wrong step.", "اختر أول خطوة خاطئة.")}</p>}</CardHeader>
      <CardContent className="space-y-5">
        {separateWorkedSteps(item).length > 0 && <ol className="list-decimal space-y-1 ps-6">{separateWorkedSteps(item).map(step => <li key={step.id}>{text(step.text)}</li>)}</ol>}
        <fieldset disabled={busy || !!result || pendingAnswer || pendingHint} className="space-y-3">
          <legend className="sr-only">{t("Choose one answer", "اختر إجابة واحدة")}</legend>
          {choices?.map(choice => <label key={choice.id} className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border p-4 ${selected === choice.id ? "border-primary bg-primary/5" : "bg-background"}`}>
            <input type="radio" name="practice-choice" value={choice.id} checked={selected === choice.id} onChange={() => setSelected(choice.id)} className="mt-1 size-4 accent-primary" />
            <span>{text(choice.text)}</span>
          </label>)}
        </fieldset>
        {!!hint?.hint && <p role="status" className="rounded-xl bg-info-soft p-4 text-info-ink">{text(hint.hint)}</p>}
        {!result && <div className="flex flex-wrap gap-3">
          <Button disabled={busy || pendingHint || (!selected && !pendingAnswer)} onClick={() => action(async () => { setResult(await session.answer(selected || null)); onAnswered?.(); })}>{pendingAnswer ? t("Retry answer", "إعادة إرسال الإجابة") : t("Check answer", "تحقق من الإجابة")}</Button>
          {!pendingAnswer && <>
            <Button variant="outline" disabled={busy || pendingHint} onClick={() => action(async () => { setResult(await session.answer(null)); onAnswered?.(); })}>{t("I don’t know", "لا أعرف")}</Button>
            <Button variant="outline" disabled={busy || (item.hints_available !== undefined && (hint?.hint_level ?? 0) >= item.hints_available)} onClick={() => action(async () => { setHint(await session.hint()); })}>{pendingHint ? t("Retry hint", "إعادة طلب التلميح") : t("Hint", "تلميح")}</Button>
          </>}
        </div>}
        {result && <div role="status" className="space-y-3 rounded-xl border p-4">
          <h2 className="font-semibold">{result.is_correct ? t("Correct!", "إجابة صحيحة!") : t("Keep practising", "واصل التدريب")}</h2>
          {result.feedback && <p>{text(result.feedback)}</p>}
          {result.correct_option_id && <p>{t("Correct answer", "الإجابة الصحيحة")}: {choices?.find(choice => choice.id === result.correct_option_id) ? text(choices.find(choice => choice.id === result.correct_option_id)!.text) : result.correct_option_id}</p>}
          {!single && <Button disabled={busy || disabled} onClick={next}>{t("Next question", "السؤال التالي")}</Button>}
        </div>}
      </CardContent>
    </Card>}
  </div>;
}
