"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createPracticeSession, itemChoices, separateWorkedSteps } from "@/services/practice-session";
import type { AttemptResult, HintResult, Item } from "@/services/api-types";
import { ApiFeedback, useLearningSession as useLiveSession } from "./session";

/** Practice for one objective. Keyed by objective by the caller; switching language keeps its state. */
export function PracticeCard({ courseId, objectiveId, onAnswered, disabled }: { courseId: string; objectiveId: string; onAnswered?: () => void; disabled?: boolean }) {
  const { t, text } = useLiveSession();
  const [session] = useState(() => createPracticeSession(courseId));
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
  const pendingAnswer = session.hasPendingAttempt();
  const pendingHint = session.hasPendingHint();
  const choices = item ? itemChoices(item) : [];
  return <div className="space-y-4">
    <ApiFeedback error={error} t={t} />
    {busy && <p role="status">{t("Please wait…", "يرجى الانتظار…")}</p>}
    {!item ? <Button disabled={busy || disabled} onClick={next}>{t("Start practice", "بدء التدريب")}</Button> : <Card>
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
          <Button disabled={busy || disabled} onClick={next}>{t("Next question", "السؤال التالي")}</Button>
        </div>}
      </CardContent>
    </Card>}
  </div>;
}
