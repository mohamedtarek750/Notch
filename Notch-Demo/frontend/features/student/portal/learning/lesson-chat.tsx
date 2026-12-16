"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChartColumn, FileText, Lightbulb, ListChecks, SendHorizontal } from "lucide-react";
import { api } from "@/services/api-client";
import { pollJob } from "@/services/job-poll";
import type { ConceptState, TutorAnswer } from "@/services/api-types";
import { questionLocale } from "../question-locale";
import styles from "./learning-page.module.css";
import { TUTOR_REFUSAL } from "./strings";
import { tutorBudget, tutorConsent, tutorFailure } from "./tutor-shared";
import { useLearningSession as useLiveSession } from "./session";

type Message = { from: "you" | "tutor"; text: string; locale?: "ar" | "en"; sources?: string[]; error?: boolean };

/** The teacher's avatar beside its messages. */
const Avatar = () => <span className={styles.avatar} aria-hidden="true">N</span>;

/** The Notch Teacher chat: questions about the current concept, answered from the course material in the question's language. */
export function LessonChat({ courseId, concept, disabled }: { courseId: string; concept: ConceptState | null; disabled?: boolean }) {
  const { t, text, language } = useLiveSession();
  const id = useId();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [messages, busy]);
  const name = concept?.label.en ?? "";

  async function ask(question: string) {
    const value = question.trim();
    if (!value || busy || disabled || !concept) return;
    setBusy(true); setDraft("");
    setMessages(list => [...list, { from: "you", text: value }]);
    const reply = (message: Omit<Message, "from">) => setMessages(list => [...list, { from: "tutor", ...message }]);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const lang = language === "ar" ? "ar" : "en";
      const started = await api.tutor(courseId, { purpose: "official", question: value, locale: questionLocale(value, lang), objective_id: concept.objective_id });
      let result: TutorAnswer | null = "answer" in started ? started.answer : null;
      if (!result && "job" in started) {
        const job = await pollJob(api.job, started.job, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (job.status === "completed" && job.result) result = job.result as TutorAnswer;
        else return reply({ error: true, text: job.error_code === "consent_required" ? tutorConsent(t) : job.error_code === "budget_exceeded" ? tutorBudget(t)
          : job.status === "failed" || job.status === "cancelled" ? t("The tutor could not answer. Please retry.", "تعذّر على المدرّس الإجابة. حاول مجددًا.")
            : t("The tutor is taking longer than usual. Ask again in a moment.", "المدرّس يستغرق وقتًا أطول من المعتاد. اسأل مجددًا بعد قليل.") });
      }
      if (!result) return;
      if (result.refused) reply({ text: t(...(TUTOR_REFUSAL[result.refused.reason] ?? TUTOR_REFUSAL.out_of_scope)) });
      else reply({ text: result.answer?.text ?? "", locale: result.answer?.locale, sources: result.citations });
    } catch (e) {
      if (!controller.signal.aborted) reply({ error: true, text: tutorFailure(e, t) });
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const suggestions = [
    { icon: ChartColumn, text: t("Explain with an example", "اشرح بمثال") },
    { icon: Lightbulb, text: t("Explain the intuition simply", "اشرح الفكرة ببساطة") },
    { icon: ListChecks, text: t("Give me a short summary", "أعطني ملخصًا قصيرًا") },
  ];
  return <div className={styles.chat}>
    <div ref={log} className={styles.chatHistory} role="log" aria-label={t("Conversation", "المحادثة")}>
      <div className={styles.message} data-from="tutor">
        <Avatar />
        <p className={styles.bubble}><span className="sr-only">{t("Notch Teacher", "مدرّس نوتش")}: </span>{name
          ? <>{t("Ask me anything about", "اسألني أي شيء عن")} <bdi>{text(concept!.label)}</bdi>{t(". My answers come from your course material.", ". إجاباتي من مادة مقررك.")}</>
          : t("Choose a concept to ask about it.", "اختر مفهومًا لتسأل عنه.")}</p>
      </div>
      {messages.map((m, i) => <div key={i} className={styles.message} data-from={m.from} data-error={m.error || undefined}>
        {m.from === "tutor" && <Avatar />}
        <div className={styles.messageBody}>
          <p className={styles.bubble} dir={m.from === "you" ? "auto" : m.locale === "ar" ? "rtl" : m.locale === "en" ? "ltr" : "auto"}>
            <span className="sr-only">{m.from === "you" ? t("You", "أنت") : t("Notch Teacher", "مدرّس نوتش")}: </span>{m.text}</p>
          {!!m.sources?.length && <p className={styles.sourceCard}><FileText aria-hidden="true" /><span><b>{t("Course sources", "مصادر المقرر")}</b><small dir="ltr">{m.sources.join(", ")}</small></span></p>}
        </div>
      </div>)}
      {busy && <div className={styles.message} data-from="tutor" role="status"><Avatar /><p className={styles.bubble}><span className={styles.thinking}>{t("The tutor is thinking…", "المدرّس يفكر…")}</span></p></div>}
    </div>
    <div className={styles.chatBottom}>
      <div className={styles.suggestions}>{suggestions.map(({ icon: Icon, text: label }) => <button key={label} type="button" disabled={busy || disabled || !concept} onClick={() => { void ask(label); }}><Icon aria-hidden="true" />{label}</button>)}</div>
      <form onSubmit={event => { event.preventDefault(); void ask(draft); }}>
        <label htmlFor={`${id}-ask`} className="sr-only">{t("Ask about this concept", "اسأل عن هذا المفهوم")}</label>
        <div className={styles.composer}>
          <textarea id={`${id}-ask`} dir="auto" maxLength={2000} rows={2} value={draft} disabled={disabled || !concept}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void ask(draft); } }}
            placeholder={t("Ask anything about this concept…", "اسأل أي شيء عن هذا المفهوم…")} />
          <button type="submit" className={styles.sendButton} aria-label={t("Send message", "إرسال الرسالة")} disabled={busy || disabled || !draft.trim() || !concept}><SendHorizontal aria-hidden="true" className="rtl:-scale-x-100" /></button>
        </div>
      </form>
      <p className={styles.disclaimer}>{t("Answers come from your course material. Ask in Arabic or English.", "الإجابات من مادة مقررك. اسأل بالعربية أو الإنجليزية.")}</p>
    </div>
  </div>;
}
