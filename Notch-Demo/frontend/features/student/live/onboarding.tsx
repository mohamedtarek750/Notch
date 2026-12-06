"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/services/api-client";
import type { OnboardingAnswers, OnboardingDraft } from "@/services/api-types";
import { useLiveSession } from "./workspace";

type AnswerKey = keyof OnboardingAnswers;
type Choice = { value: string; label: string };
type Question = { key: AnswerKey; prompt: string; multi?: boolean; choices: Choice[] };
type Step = { title: string; description: string; questions: Question[] };
const option = (value: string, label: string): Choice => ({ value, label });
const steps: Step[] = [
  { title: "Language background", description: "Help us communicate with you in a way that feels comfortable.", questions: [
    { key: "learning_language", prompt: "Which language do you prefer when learning?", choices: [option("english", "English"), option("arabic_technical", "Arabic with English technical terms"), option("mixed", "A mix of both")] },
    { key: "practice_language", prompt: "Which language do you prefer when practicing questions?", choices: [option("english", "English"), option("arabic_technical", "Arabic with English technical terms"), option("choose_during_practice", "Let me choose during practice")] },
  ] },
  { title: "Learning preferences", description: "Tell us how you prefer to explore new concepts.", questions: [
    { key: "presentations", prompt: "What helps you understand a new concept?", multi: true, choices: [option("step_by_step", "Step-by-step explanations"), option("worked_examples", "Worked examples"), option("visual_explanations", "Visual explanations"), option("interactive_activities", "Interactive activities and simulations"), option("short_summaries", "Short summaries"), option("automatic", "Let NOTCH decide")] },
    { key: "explanation_detail", prompt: "How detailed do you prefer your explanations?", choices: [option("short", "Short and direct"), option("balanced", "Balanced"), option("detailed", "Detailed"), option("depends", "Depends on the concept")] },
  ] },
  { title: "Academic goals", description: "Help us understand what you want to achieve.", questions: [
    { key: "learning_goals", prompt: "What are your main learning goals?", multi: true, choices: [option("deep_understanding", "Understand course concepts deeply"), option("academic_performance", "Improve my academic performance"), option("exam_preparation", "Prepare for exams"), option("foundations", "Strengthen my foundational knowledge"), option("practical_application", "Apply knowledge to practical problems")] },
  ] },
  { title: "Study habits", description: "Help us recommend activities that fit your routine.", questions: [
    { key: "session_duration", prompt: "How much time do you usually spend in one study session?", choices: [option("under_15", "Less than 15 minutes"), option("15_30", "15–30 minutes"), option("30_60", "30–60 minutes"), option("over_60", "More than 60 minutes"), option("varies", "It varies")] },
    { key: "study_organization", prompt: "How do you usually organize your studying?", choices: [option("regularly", "Study regularly throughout the week"), option("after_lectures", "Study after lectures"), option("before_exams", "Study mainly before exams"), option("free_time", "Study whenever I have free time"), option("no_fixed_routine", "I don't have a fixed routine")] },
  ] },
];

function isSelected(value: unknown, choice: string): boolean {
  return Array.isArray(value) ? value.includes(choice) : value === choice;
}

export function LiveStudentOnboarding() {
  const router = useRouter();
  const { me, setMe } = useLiveSession();
  const [draft, setDraft] = useState<OnboardingDraft>({});
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const advancing = useRef(false);

  useEffect(() => {
    let active = true;
    api.onboarding().then(state => {
      if (!active) return;
      setDraft(state.draft);
      const firstIncomplete = steps.findIndex(group => group.questions.some(question => state.draft[question.key] === undefined));
      setStep(firstIncomplete < 0 ? 0 : firstIncomplete);
    }).catch(() => { if (active) setError("We couldn't load your saved answers. Check your connection and retry."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const current = steps[step];
  const completeStep = useMemo(() => current.questions.every(question => {
    const value = draft[question.key];
    return question.multi ? Array.isArray(value) && value.length > 0 : typeof value === "string" && value.length > 0;
  }), [current, draft]);

  function choose(question: Question, value: string) {
    setDraft(previous => {
      const currentValue = previous[question.key];
      let next: OnboardingDraft[AnswerKey];
      if (question.multi) {
        const selected = Array.isArray(currentValue) ? currentValue as string[] : [];
        next = (value === "automatic" ? (selected.includes(value) ? [] : [value])
          : selected.includes("automatic") ? [value]
            : selected.includes(value) ? selected.filter(item => item !== value) : [...selected, value]) as OnboardingDraft["presentations"] | OnboardingDraft["learning_goals"];
      } else next = value as never;
      return { ...previous, [question.key]: next };
    });
    setError(""); setNotice("");
  }

  async function saveDraft(): Promise<boolean> {
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await api.saveOnboardingDraft(draft);
      setDraft(result.draft);
      setNotice("Your answers are saved.");
      return true;
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 401
        ? "Your session expired. Sign in again to continue."
        : "We couldn't save your answers. Your progress is still here; retry when you're connected.");
      return false;
    } finally { setSaving(false); }
  }

  async function advance() {
    if (!completeStep || saving || advancing.current) return;
    advancing.current = true;
    try {
      if (!(await saveDraft())) return;
      if (step < steps.length - 1) { setStep(value => value + 1); return; }
      setSaving(true); setError("");
      try {
        const state = await api.completeOnboarding();
        if (!state.completed) throw new Error("Completion was not confirmed by the server.");
        setMe({ ...me, onboarding_completed: true });
        router.replace("/student?welcome=1");
      } catch {
        setError("We couldn't complete onboarding on the server. Your saved answers are safe; please retry.");
      }
    } finally { advancing.current = false; setSaving(false); }
  }

  async function goBack() {
    if (saving || advancing.current) return;
    advancing.current = true;
    try { if (await saveDraft()) setStep(value => Math.max(0, value - 1)); }
    finally { advancing.current = false; }
  }

  async function signOut() {
    if (saving || advancing.current) return;
    advancing.current = true;
    try {
      if (!(await saveDraft())) return;
      setSaving(true);
      await api.logout();
      router.replace("/login");
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) router.replace("/login");
      else setError("We couldn't sign you out. Check your connection and retry.");
    } finally { advancing.current = false; setSaving(false); }
  }

  if (loading) return <div className="mx-auto max-w-2xl p-6" role="status"><LoaderCircle className="size-5 animate-spin" /> Loading your saved answers…</div>;
  return <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-8 sm:py-12">
    <header className="mb-8 flex items-center justify-between">
      <Link href="/student" aria-label="NOTCH home" className="text-xl font-bold tracking-tight text-primary">NOTCH</Link>
      <div className="flex items-center gap-4"><span className="hidden text-sm text-muted-foreground sm:inline">About 2 minutes</span><button type="button" onClick={signOut} disabled={saving} className="min-h-10 rounded-lg px-3 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Sign out</button></div>
    </header>
    <div className="mb-8" aria-label={`Step ${step + 1} of ${steps.length}`}>
      <div className="mb-2 flex justify-between text-xs font-medium text-muted-foreground"><span>Step {step + 1} of {steps.length}</span><span>{Math.round(((step + 1) / steps.length) * 100)}%</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div>
    </div>
    <p className="mb-2 text-sm font-semibold uppercase tracking-wide text-primary">{current.title}</p>
    <h1 className="text-3xl font-semibold tracking-tight">A learning experience that fits you</h1>
    <p className="mt-3 text-muted-foreground">{current.description}</p>
    <div className="mt-8 space-y-7">
      {current.questions.map(question => <fieldset key={question.key} className="space-y-3" disabled={saving}>
        <legend className="mb-3 text-base font-semibold">{question.prompt}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {question.choices.map(choice => {
            const selected = isSelected(draft[question.key], choice.value);
            return <button key={choice.value} type="button" aria-pressed={selected} onClick={() => choose(question, choice.value)}
              className={`flex min-h-12 items-center justify-between gap-3 rounded-xl border px-4 py-3 text-start text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card hover:bg-muted/50"}`}>
              <span>{choice.label}</span>{selected && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
            </button>;
          })}
        </div>
      </fieldset>)}
    </div>
    <p className="mt-5 text-xs leading-5 text-muted-foreground">Your selections guide future recommendations. They don't determine ability or change your academic progress. Technical terms remain in English; available languages depend on course materials, and these choices don't change the app interface.</p>
    {error && <p role="alert" className="mt-5 rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-ink">{error}</p>}
    {notice && <p role="status" className="mt-5 text-sm text-success-ink">{notice}</p>}
    <footer className="mt-8 flex items-center justify-between gap-3 border-t pt-5">
      <Button variant="outline" disabled={saving || step === 0} onClick={goBack}><ArrowLeft className="me-2 size-4" /> Back</Button>
      <Button disabled={!completeStep || saving} onClick={advance}>{saving ? "Saving…" : step === steps.length - 1 ? "Finish and continue" : "Continue"}<ArrowRight className="ms-2 size-4" /></Button>
    </footer>
    <p className="mt-4 text-center text-xs text-muted-foreground">Signed in as {me.name.en || me.name.ar || "student"}</p>
  </div>;
}
