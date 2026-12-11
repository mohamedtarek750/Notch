"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/services/api-client";
import type { OnboardingDraft } from "@/services/api-types";
import { useStudentPortal } from "@/features/student/portal/store";
import { allQuestions, chooseAnswer, hasAnswer, isSelected, resetAnswer, skipUnanswered, steps, type Question } from "./onboarding-questions";
import { PersonalizationSettings } from "./personalization-settings";
import { ApiFeedback, useLiveSession } from "./workspace";

/**
 * Phase 6 settings: edit the onboarding answers without repeating onboarding. Saving changes only
 * preferences; learning history and mastery are untouched. The Personalize menu in a lesson is a
 * temporary override and is not saved here. Every answer is optional (D-LS2): "Let NOTCH decide"
 * resets a question to automatic.
 */
export function LiveStudentPreferences({ firstAccess = false }: { firstAccess?: boolean }) {
  const { setMe, t } = useLiveSession();
  const setLanguage = useStudentPortal(s => s.setLanguage);
  const [draft, setDraft] = useState<OnboardingDraft | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"saved" | "editing">("editing");
  const [error, setError] = useState<unknown>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    api.onboarding().then(state => { if (active) { setDraft(state.draft); setLoadError(null); } })
      .catch(failure => { if (active) setLoadError(failure); });
    return () => { active = false; };
  }, [retry]);

  function choose(question: Question, value: string) {
    setDraft(previous => previous && chooseAnswer(previous, question, value));
    setStatus("editing");
  }

  function reset(question: Question) {
    setDraft(previous => previous && resetAnswer(previous, question));
    setStatus("editing");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !draft) return;
    setBusy(true); setStatus("editing"); setError(null);
    try {
      const result = await api.saveOnboardingDraft(skipUnanswered(draft, allQuestions));
      setDraft(result.draft);
      if (result.draft.interface_language) setLanguage(result.draft.interface_language === "arabic" ? "ar" : "en");
      // The server keeps the directly compatible lesson preferences in step; refresh them for the lesson page.
      setMe(await api.me());
      setStatus("saved");
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return <Card className="mx-auto max-w-2xl space-y-5 p-5 sm:p-6" data-testid="learning-preferences">
    <div>
      <h1 className="text-2xl font-semibold">{t("Learning preferences", "تفضيلات التعلّم")}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t("These are your onboarding answers. Changing them does not change your learning history or mastery. The Personalize menu inside a lesson changes only that lesson.", "هذه إجاباتك عند بدء الاستخدام. تغييرها لا يغيّر سجل تعلّمك أو إتقانك. قائمة التخصيص داخل الدرس تغيّر ذلك الدرس فقط.")}</p>
      <p className="mt-1 text-sm text-muted-foreground">{t("Every question is optional. A question without an answer is decided by NOTCH.", "كل الأسئلة اختيارية. السؤال الذي لا إجابة له يقرّره نوتش.")}</p>
    </div>
    {loadError ? <div className="space-y-2"><ApiFeedback error={loadError} t={t} /><Button variant="outline" onClick={() => setRetry(n => n + 1)}>{t("Retry", "إعادة المحاولة")}</Button></div>
      : !draft ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{t("Loading your preferences…", "جارٍ تحميل تفضيلاتك…")}</p>
        : <form className="space-y-6" onSubmit={save}>
          <fieldset className="space-y-6" disabled={busy}>
            {steps.map(step => <section key={step.title} className="space-y-4 border-t pt-4 first:border-t-0 first:pt-0" aria-label={step.title}>
              <h2 className="text-lg font-semibold">{step.title}</h2>
              {step.questions.map(question => <fieldset key={question.key} className="space-y-2" data-question={question.key}>
                <legend className="text-sm font-medium">{question.prompt}{question.multi && <span className="ms-1 text-muted-foreground">({t("choose any", "اختر ما يناسبك")})</span>}</legend>
                {question.note && <p className="text-xs text-muted-foreground">{question.note}</p>}
                {!hasAnswer(draft, question) && <p className="text-xs text-muted-foreground" data-automatic={question.key}>{t("Not set: NOTCH decides.", "غير محدد: يقرّر نوتش.")}</p>}
                <div className="grid gap-2 sm:grid-cols-2">
                  {question.choices.map(choice => {
                    const selected = isSelected(draft[question.key], choice.value);
                    return <label key={choice.value} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm ${selected ? "border-primary bg-primary/5" : ""}`}>
                      <input type={question.multi ? "checkbox" : "radio"} name={question.key} checked={selected} onChange={() => choose(question, choice.value)} />
                      <span>{choice.label}</span>
                    </label>;
                  })}
                </div>
                {hasAnswer(draft, question) && <button type="button" className="text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => reset(question)}>{t("Let NOTCH decide", "دع نوتش يقرّر")}</button>}
              </fieldset>)}
            </section>)}
          </fieldset>
          <ApiFeedback error={error} t={t} />
          {status === "saved" && <p role="status">{t("Preferences saved.", "تم حفظ التفضيلات.")}</p>}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy}>{busy ? t("Saving…", "جارٍ الحفظ…") : t("Save preferences", "حفظ التفضيلات")}</Button>
            {firstAccess && <Button asChild variant="outline"><Link href="/student">{t("Continue to home", "المتابعة إلى الصفحة الرئيسية")}</Link></Button>}
          </div>
        </form>}
    {!firstAccess && <PersonalizationSettings />}
  </Card>;
}
