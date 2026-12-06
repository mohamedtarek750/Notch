"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { courses, diagnosticQuestions, courseConcepts, mastery } from "./data";
import { useStudent } from "./context";
import {
  CourseCard,
  MasteryMetrics,
  PageTitle,
  Recommendation,
  SectionTitle,
  LiveCourseCard,
} from "./ui";
import { isLiveMode } from "@/services/api-mode";
import { useLiveSession } from "@/features/student/live/workspace";
import { pathMastery, useStudentCourses } from "./live-data";

export function StudentHome() {
  return isLiveMode() ? <LiveStudentHome /> : <DemoStudentHome />;
}

function DemoStudentHome() {
  const { t, student, profile } = useStudent();
  const recommendations = [...courses]
    .sort((a, b) => mastery(a, student) - mastery(b, student))
    .slice(0, 3);
  const mastered = courses
    .flatMap((c) => courseConcepts(c, student))
    .filter((c) => c.mastery >= 80).length;
  return (
    <div className="space-y-8 animate-fade-in">
      <PageTitle
        eyebrow={t("YOUR LEARNING SPACE", "مساحة تعلّمك")}
        title={t(`A little progress, every day.`, "تقدّم صغير، كل يوم.")}
        description={t(
          `Welcome back, ${student.name}. Let’s turn your next question into a new skill.`,
          "مرحبًا بعودتك. لنحوّل سؤالك القادم إلى مهارة جديدة.",
        )}
        action={
          <Badge tone="brand">
            {t("Autumn semester · 2026", "الفصل الخريفي · ٢٠٢٦")}
          </Badge>
        }
      />
      <MasteryMetrics />
      <section className="relative isolate overflow-hidden rounded-2xl bg-[var(--notch-brand-ink)] p-6 text-white sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 end-0 -z-10 w-1/2 bg-[url('/brand/adaptive-path.svg')] bg-contain bg-right bg-no-repeat opacity-35"
        />
        <div className="max-w-2xl">
          <p className="flex items-center gap-2 text-sm font-medium text-[var(--notch-brand-soft-lavender)]">
            <Sparkles className="size-4" aria-hidden="true" />
            {t("A path built around your progress", "مسار يُبنى حول تقدمك")}
          </p>
          <h2 className="mt-3 text-2xl font-semibold leading-tight sm:text-3xl">
            {t("You’re building something that lasts.", "أنت تبني معرفة تدوم.")}
          </h2>
          <p className="mt-3 max-w-lg text-sm leading-6 text-[var(--notch-brand-fog)]">
            {t(
              `You’ve mastered ${mastered} concepts. Keep your momentum with a focused session on the concepts that need a little more attention.`,
              `أتقنت ${mastered} مفهومًا. واصل تقدمك بجلسة مركّزة على المفاهيم التي تحتاج مزيدًا من الاهتمام.`,
            )}
          </p>
          <Button
            asChild
            className="mt-5 bg-[var(--notch-brand-soft-lavender)] text-[var(--notch-brand-ink)] hover:bg-[var(--notch-brand-violet-light)]"
          >
            <Link href="#next-step">
              {t("Find my next step", "اكتشف خطوتي التالية")}
            </Link>
          </Button>
        </div>
      </section>
      <section>
        <SectionTitle
          title={t("Your courses, at a glance", "مقرراتك في لمحة")}
          description={t(
            "See what’s clicking—and where a little practice will help.",
            "تعرّف على نقاط قوتك وما يحتاج قليلًا من التدريب.",
          )}
        >
          <Button variant="ghost" asChild>
            <Link href="/student/courses">
              {t("All courses", "كل المقررات")}
            </Link>
          </Button>
        </SectionTitle>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {courses.map((c) => (
            <CourseCard key={c.id} course={c} insights />
          ))}
        </div>
      </section>
      <section id="next-step" className="scroll-mt-24">
        <SectionTitle
          title={t("Your Next Learning Step", "خطوتك التعليمية التالية")}
          description={t(
            "Prioritized by your simulated concept mastery. Small steps, meaningful progress.",
            "مرتبة حسب إتقانك التجريبي للمفاهيم. خطوات صغيرة وتقدم ملموس.",
          )}
        >
          <Badge tone="ai">
            <Sparkles aria-hidden="true" />
            {t("AI recommendations · Simulated", "توصيات ذكية · محاكاة")}
          </Badge>
        </SectionTitle>
        <div className="grid gap-4 lg:grid-cols-3">
          {recommendations.map((c, i) => (
            <Recommendation key={c.id} course={c} featured={i === 0} />
          ))}
        </div>
      </section>
      <Card className="flex flex-wrap items-center justify-between gap-5 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">
            {t("Your learning preferences", "تفضيلات تعلّمك")}
          </h2>
          <div className="mt-2 flex flex-wrap gap-3">
            {profile.preferences?.map((answer, i) => (
              <span
                key={i}
                className="flex items-center gap-1.5 text-sm text-muted-foreground"
              >
                <Check className="size-4 text-success" aria-hidden="true" />
                {t(diagnosticQuestions[i].options[answer])}
              </span>
            )) ?? (
              <p className="text-sm text-muted-foreground">
                {t(
                  "Complete your welcome diagnostic to personalize this space.",
                  "أكمل الاستبيان الترحيبي لتخصيص هذه المساحة.",
                )}
              </p>
            )}
          </div>
        </div>
        <Button asChild variant="outline">
          <Link href="/student/chatbot">
            {t("Study with your assistant", "تعلّم مع مساعدك")}
          </Link>
        </Button>
      </Card>
    </div>
  );
}

const reasonCopy: Record<string, [string, string]> = {
  continue: ["Continue where you left off", "تابع من حيث توقفت"],
  review_prerequisite: ["Review a prerequisite first", "راجع متطلبًا سابقًا أولًا"],
  spaced_review: ["Time for a spaced review", "حان وقت المراجعة المتباعدة"],
  exam_focus: ["Focus for your exam", "تركيز للاختبار"],
};

/** Live mode: the same home screen fed by /me, GET /courses and each enrolled course's GET /path. */
function LiveStudentHome() {
  const searchParams = useSearchParams();
  const justOnboarded = searchParams.get("welcome") === "1";
  const { t, language } = useStudent();
  const { me } = useLiveSession();
  const { items, error } = useStudentCourses();
  const lang = language === "ar" ? "ar" : "en";
  const studentName = me.name[lang] || me.name.en || me.name.ar;
  const enrolled = (items ?? []).filter((r) => r.enrolled);
  const mastered = enrolled.flatMap((r) => r.path?.objectives ?? []).filter((o) => o.band === "mastered").length;
  const next = enrolled
    .map((r) => ({ r, id: r.path?.next?.next_objective_id, reason: r.path?.next?.reason_code }))
    .filter((x) => x.id)
    .slice(0, 3);
  const objectiveTitle = (r: (typeof enrolled)[number], id?: string) => r.path?.objectives?.find((o) => o.objective.id === id)?.objective.title?.[lang] ?? id ?? "";
  const prefs = me.preferences ?? {};
  return (
    <div className="space-y-8 animate-fade-in">
      <PageTitle
        eyebrow={t("YOUR LEARNING SPACE", "مساحة تعلّمك")}
        title={t("A little progress, every day.", "تقدّم صغير، كل يوم.")}
        action={<Button asChild variant="outline"><Link href="/student/onboarding">
          {t("Learning preferences", "تفضيلات التعلّم")}
        </Link></Button>}
        description={justOnboarded
          ? t(`Welcome to NOTCH, ${studentName}. Your academic activity will appear here as you learn.`, `مرحبًا بك في نوتش يا ${studentName}. سيظهر نشاطك الأكاديمي هنا مع تقدمك في التعلم.`)
          : t(`Welcome back, ${studentName}. Let’s turn your next question into a new skill.`, `مرحبًا بعودتك يا ${studentName}. لنحوّل سؤالك القادم إلى مهارة جديدة.`)}
      />
      <section className="relative isolate overflow-hidden rounded-2xl bg-[var(--notch-brand-ink)] p-6 text-white sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 end-0 -z-10 w-1/2 bg-[url('/brand/adaptive-path.svg')] bg-contain bg-right bg-no-repeat opacity-35" />
        <div className="max-w-2xl">
          <p className="flex items-center gap-2 text-sm font-medium text-[var(--notch-brand-soft-lavender)]"><Sparkles className="size-4" aria-hidden="true" />{t("A path built around your progress", "مسار يُبنى حول تقدمك")}</p>
          <h2 className="mt-3 text-2xl font-semibold leading-tight sm:text-3xl">{justOnboarded ? t("Your student space is ready.", "مساحة تعلمك جاهزة.") : t("You’re building something that lasts.", "أنت تبني معرفة تدوم.")}</h2>
          <p className="mt-3 max-w-lg text-sm leading-6 text-[var(--notch-brand-fog)]">{justOnboarded
            ? t("Choose an authorized course to begin. Progress will appear after eligible learning activity.", "اختر مقررًا متاحًا لك للبدء. سيظهر تقدمك بعد نشاط تعليمي معتمد.")
            : t(`You’ve mastered ${mastered} concepts so far. Keep your momentum with a focused practice session.`, `أتقنت ${mastered} مفهومًا حتى الآن. واصل تقدمك بجلسة تدريب مركّزة.`)}</p>
          <Button asChild className="mt-5 bg-[var(--notch-brand-soft-lavender)] text-[var(--notch-brand-ink)] hover:bg-[var(--notch-brand-violet-light)]"><Link href="#next-step">{t("Find my next step", "اكتشف خطوتي التالية")}</Link></Button>
        </div>
      </section>
      {error ? <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger-ink">{t("Your courses could not be loaded. Check the connection and reload.", "تعذّر تحميل مقرراتك. تحقّق من الاتصال وأعد التحميل.")}</p> : null}
      <section>
        <SectionTitle title={t("Your courses, at a glance", "مقرراتك في لمحة")} description={t("See what’s clicking—and where a little practice will help.", "تعرّف على نقاط قوتك وما يحتاج قليلًا من التدريب.")}>
          <Button variant="ghost" asChild><Link href="/student/courses">{t("All courses", "كل المقررات")}</Link></Button>
        </SectionTitle>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items ? enrolled.map((r) => <LiveCourseCard key={r.course.id} row={r} />) : <div className="h-56 animate-pulse rounded-xl bg-muted" />}
        </div>
        {items && !enrolled.length ? <p className="text-sm text-muted-foreground">{t("You are not enrolled in a course yet. Open All courses to enroll.", "لم تسجّل في أي مقرر بعد. افتح كل المقررات للتسجيل.")}</p> : null}
      </section>
      <section id="next-step" className="scroll-mt-24">
        <SectionTitle title={t("Your Next Learning Step", "خطوتك التعليمية التالية")} description={t("Chosen from your mastery and the course prerequisites.", "مختارة بناءً على إتقانك ومتطلبات المقرر.")} />
        <div className="grid gap-4 lg:grid-cols-3">
          {next.map(({ r, id, reason }, i) => (
            <div key={r.course.id} className={i === 0 ? "flex flex-col gap-4 rounded-xl border border-primary/20 bg-secondary/50 p-5" : "flex flex-col gap-4 rounded-xl border bg-card p-5"}>
              <div>
                <p className="text-xs font-medium text-muted-foreground">{r.course.title[lang]}</p>
                <h3 className="mt-1 font-semibold">{objectiveTitle(r, id)}</h3>
              </div>
              <p className="text-sm leading-6 text-muted-foreground">{t(...(reasonCopy[reason ?? "continue"] ?? reasonCopy.continue))} · {t("Mastery", "الإتقان")} {pathMastery(r.path)}%</p>
              <Button asChild variant={i === 0 ? "default" : "outline"} className="mt-auto w-fit"><Link href={`/student/courses/${encodeURIComponent(r.course.id)}/practice`}>{t("Continue learning", "متابعة التعلم")}</Link></Button>
            </div>
          ))}
          {items && !next.length ? <p className="text-sm text-muted-foreground">{t("Your next step appears after your first practice.", "تظهر خطوتك التالية بعد أول تدريب.")}</p> : null}
        </div>
      </section>
      <Card className="flex flex-wrap items-center justify-between gap-5 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">{t("Your learning preferences", "تفضيلات تعلّمك")}</h2>
          <div className="mt-2 flex flex-wrap gap-3">
            {prefs.lesson_language || prefs.presentation ? (
              <>
                {prefs.lesson_language ? <span className="flex items-center gap-1.5 text-sm text-muted-foreground"><Check className="size-4 text-success" aria-hidden="true" />{t("Lesson language", "لغة الدرس")}: {prefs.lesson_language}</span> : null}
                {prefs.presentation ? <span className="flex items-center gap-1.5 text-sm text-muted-foreground"><Check className="size-4 text-success" aria-hidden="true" />{t("Presentation", "طريقة العرض")}: {prefs.presentation}</span> : null}
              </>
            ) : <p className="text-sm text-muted-foreground">{t("No preferences saved yet.", "لا توجد تفضيلات محفوظة بعد.")}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="outline"><Link href="/student/onboarding">{t("Edit preferences", "تعديل التفضيلات")}</Link></Button>
          <Button asChild variant="outline"><Link href="/student/chatbot">{t("Study with your assistant", "تعلّم مع مساعدك")}</Link></Button>
        </div>
      </Card>
    </div>
  );
}
