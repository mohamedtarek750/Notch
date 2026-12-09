"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { LearningPage } from "./learning/learning-page";
import { distinctConcepts } from "./learning/structure";
import { SESSION_TYPE } from "./learning/strings";
import { api, ApiError } from "@/services/api-client";
import type { Announcement as ApiAnnouncement, LearningStructure, Path } from "@/services/api-types";
import { pathMastery, pct } from "./live-data";
import { useLiveSession } from "@/features/student/live/workspace";
import { Dialog, DropdownMenu } from "radix-ui";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock3,
  Download,
  FileText,
  MoreHorizontal,
  Play,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  assignments,
  courseConcepts,
  courseHref,
  courses,
  resourceKinds,
  sectionLabels,
  sections,
  type Assignment,
  type Course,
  type CourseId,
  type Lesson,
  type Section,
} from "./data";
import { useStudent } from "./context";
import { useStudentPortal } from "./store";
import { useInstructorPortal } from "@/features/instructor/portal/store";
import { isLiveMode } from "@/services/api-mode";
import type { CourseAssignment, Material } from "@/features/instructor/portal/data";
import {
  completion,
  CourseIcon,
  MasteryMetrics,
  Recommendation,
  SectionTitle,
} from "./ui";

export function StudentCourse({
  id,
  section,
}: {
  id: CourseId;
  section: Section;
}) {
  const { t, profile } = useStudent();
  const course = courses.find((c) => c.id === id)!;
  const [opened, setOpened] = useState<Lesson | null>(null);
  return (
    <div className="space-y-7 animate-fade-in">
      <Link
        href="/student/courses"
        className="inline-block text-sm font-medium text-muted-foreground hover:text-primary"
      >
        {t("Courses", "المقررات")} /{" "}
        <span className="text-foreground">{t(course.title)}</span>
      </Link>
      <header className="flex flex-wrap items-center gap-5">
        <CourseIcon course={course} large />
        <div className="min-w-0 flex-1">
          <p
            className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground"
            dir="ltr"
          >
            {course.code} · FALL 2026
          </p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {t(course.title)}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {t(course.instructor)} · {t("3 credit hours", "٣ ساعات معتمدة")}
          </p>
        </div>
        <Badge tone="brand">
          {completion(course, profile.completed)}% {t("complete", "مكتمل")}
        </Badge>
      </header>
      <CourseNav section={section} href={(s) => courseHref(id, s)} />
      {section === "progress" && <CourseProgress course={course} />}
      {section === "announcements" && <CourseAnnouncements course={course} />}
      {(section === "lectures" || section === "labs") && (
        <LessonList course={course} kind={section} onOpen={setOpened} />
      )}
      {section === "submissions" && <Submissions course={course} />}
      {section === "submissions" && !isLiveMode() && <PublishedCoursework course={course} />}
      {section === "grades" && <Grades course={course} />}
      {section === "materials" && (
        <Materials course={course} onOpen={setOpened} />
      )}
      <LessonDialog
        course={course}
        lesson={opened}
        onClose={() => setOpened(null)}
      />
    </div>
  );
}
function PublishedCoursework({ course }: { course: Course }) {
  const { t, date } = useStudent();
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(0);
  const allWork = useInstructorPortal((s) => s.content.assignments);
  const allMaterials = useInstructorPortal((s) => s.content.materials);
  const work = allWork.filter((a) => a.courseId === course.id && a.status === "published" && (!a.availableFrom || Date.parse(a.availableFrom) <= now));
  useEffect(() => {
    void Promise.resolve(useInstructorPortal.persist.rehydrate()).finally(() => { setNow(Date.now()); setReady(true); });
  }, []);
  if (!ready || !now) return <div role="status" className="h-24 animate-pulse rounded-xl bg-muted" />;
  const available = work.filter((item) => !item.archived);
  const materials = allMaterials.filter((item) => item.courseId === course.id);
  if (!available.length) return null;
  return <section className="space-y-4"><SectionTitle title={t("Published by your instructor", "منشور من المدرّس")} description={t("Coursework available for this course.", "الأعمال الدراسية المتاحة لهذا المقرر.")} />{available.map((item) => <PublishedCourseworkCard key={item.id} item={item} materials={materials} date={date} t={t} />)}</section>;
}
function PublishedCourseworkCard({ item, materials, date, t }: { item: CourseAssignment; materials: Material[]; date: (value: string, options?: Intl.DateTimeFormatOptions) => string; t: (en: string | readonly [string, string], ar?: string) => string }) {
  const questions = item.questions ?? [];
  return <Card className="space-y-3 p-5 sm:p-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-semibold">{t(item.title)}</h3><p className="mt-1 text-sm text-muted-foreground">{t(item.kind === "quiz" ? "Quiz" : item.kind === "assessment" ? "Assessment" : "Assignment")} · {t("Due", "موعد التسليم")} {date(item.due, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</p></div><Badge tone="brand">{item.maxGrade} {t("marks", "درجة")}</Badge></div>{item.description?.some(Boolean) && <p className="text-sm leading-6 text-muted-foreground">{t(item.description)}</p>}<p className="text-sm leading-6">{t(item.instructions)}</p>{questions.length > 0 && <ol className="space-y-3 border-t pt-3">{questions.map((question, index) => <li key={question.id} className="rounded-lg bg-secondary/30 p-3"><p className="text-sm font-medium">{index + 1}. {t(question.text)} <span className="text-muted-foreground">({question.marks} {t("marks", "درجة")})</span></p>{question.options?.length ? <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-muted-foreground">{question.options.map((option, optionIndex) => <li key={optionIndex}>{t(option)}</li>)}</ul> : null}</li>)}</ol>}{item.attachments.filter((attachment) => attachment.source === "material" && attachment.materialId).map((attachment) => { const material = materials.find((candidate) => candidate.id === attachment.materialId); return <p key={attachment.materialId} className="text-sm text-muted-foreground">{t("Course material", "مادة المقرر")}: {material?.url ? <a href={material.url} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4">{material.title ? t(material.title) : attachment.name}</a> : attachment.name}{material?.fileName && <span> · {t("Demo file name only; file contents are not stored.", "اسم الملف التجريبي فقط؛ محتوى الملف غير محفوظ.")}</span>}</p>; })}{item.attachments.some((attachment) => attachment.temporary) && <p className="text-xs text-muted-foreground">{t("An instructor-selected temporary file is not available to download here.", "الملف المؤقت الذي اختاره المدرّس غير متاح للتنزيل هنا.")}</p>}<p className="border-t pt-3 text-xs text-muted-foreground">{t("Student submissions and grading for instructor-created work are not connected in this demo.", "تسليم الطلاب وتصحيح الأعمال التي أنشأها المدرّس غير متصلين في هذا العرض التجريبي.")}</p></Card>;
}
/** The course tabs shared by the demo and live course pages: four tabs plus "More" for the rest. With `onSelect`
 * a plain click switches the tab inside the page (the URL still updates) instead of navigating the route. */
function CourseNav({ section, href, onSelect }: { section: Section; href: (s: Section) => string; onSelect?: (s: Section) => void }) {
  const { t, language } = useStudent();
  const more: Section[] = ["submissions", "grades", "materials"];
  const select = (s: Section) => (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!onSelect || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onSelect(s);
  };
  return (
    <nav
      aria-label={t("Course navigation", "التنقل في المقرر")}
      className="flex flex-wrap items-center gap-1 border-b pb-1"
    >
      {(["progress", "announcements", "lectures", "labs"] as Section[]).map(
        (s) => (
          <Link
            key={s}
            href={href(s)}
            onClick={select(s)}
            aria-current={section === s ? "page" : undefined}
            className={`rounded-t-lg border-b-2 px-3 py-3 text-sm font-medium transition-colors sm:px-4 ${section === s ? "border-primary bg-secondary/50 text-primary" : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"}`}
          >
            {t(sectionLabels[s])}
          </Link>
        ),
      )}
      <DropdownMenu.Root dir={language === "ar" ? "rtl" : "ltr"}>
        <DropdownMenu.Trigger asChild>
          <Button
            variant="ghost"
            className={
              more.includes(section) ? "bg-secondary text-primary" : ""
            }
          >
            <MoreHorizontal aria-hidden="true" />
            {more.includes(section)
              ? t(sectionLabels[section])
              : t("More", "المزيد")}
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={8}
            className="z-40 min-w-48 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-raised"
          >
            {more.map((s) => (
              <DropdownMenu.Item key={s} asChild>
                <Link
                  href={href(s)}
                  onClick={select(s)}
                  aria-current={section === s ? "page" : undefined}
                  className="block rounded-lg px-3 py-2.5 text-sm outline-none data-[highlighted]:bg-secondary data-[highlighted]:text-primary"
                >
                  {t(sectionLabels[s])}
                </Link>
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </nav>
  );
}
function CourseProgress({ course }: { course: Course }) {
  const { t, student, profile } = useStudent();
  const concepts = courseConcepts(course, student);
  const lessons = [...course.lectures, ...course.labs];
  const finished = lessons.filter(
    (l) => l.done || profile.completed.includes(l.id),
  ).length;
  return (
    <div className="space-y-7">
      <MasteryMetrics course={course} />
      <div className="grid items-start gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card className="p-5 sm:p-6">
          <SectionTitle
            title={t("Your knowledge, taking shape", "معرفتك تتشكل")}
            description={t(
              "Concept-level mastery · simulated estimates",
              "إتقان المفاهيم · تقديرات تجريبية",
            )}
          />
          <div className="space-y-5">
            {concepts.map((c) => (
              <div key={c.id}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium">{t(c.title)}</span>
                  <span className="flex items-center gap-2">
                    <span
                      className={
                        c.mastery >= 80
                          ? "text-success"
                          : c.mastery < 70
                            ? "text-warning"
                            : "text-muted-foreground"
                      }
                    >
                      {c.mastery >= 80
                        ? t("Mastered", "متقن")
                        : c.mastery < 70
                          ? t("Needs practice", "يحتاج تدريبًا")
                          : t("Developing", "قيد التطور")}
                    </span>
                    <strong className="w-10 text-end tabular-nums">
                      {c.mastery}%
                    </strong>
                  </span>
                </div>
                <Progress
                  value={c.mastery}
                  tone={
                    c.mastery >= 80
                      ? "success"
                      : c.mastery < 70
                        ? "warning"
                        : "brand"
                  }
                  aria-label={t(c.title)}
                />
              </div>
            ))}
          </div>
        </Card>
        <div className="space-y-5">
          <Card className="p-5">
            <BookOpen className="mb-3 size-5 text-primary" aria-hidden="true" />
            <h2 className="font-semibold">
              {t("Learning progress", "تقدم التعلّم")}
            </h2>
            <p className="my-3 text-3xl font-semibold">
              {completion(course, profile.completed)}%
            </p>
            <Progress
              value={completion(course, profile.completed)}
              aria-label={t("Course completion", "إكمال المقرر")}
            />
            <p className="mt-3 text-sm text-muted-foreground">
              {t(
                `${finished} of ${lessons.length} learning activities completed.`,
                `أكملت ${finished} من ${lessons.length} أنشطة تعليمية.`,
              )}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              {t(
                "Completing a lesson records activity. Mastery changes through assessment in the shared demo.",
                "إكمال الدرس يسجّل نشاطًا. يتغير الإتقان من خلال التقييم في العرض المشترك.",
              )}
            </p>
          </Card>
          <Recommendation course={course} featured />
        </div>
      </div>
    </div>
  );
}
function CourseAnnouncements({ course }: { course: Course }) {
  const { t, date } = useStudent();
  const [ready, setReady] = useState(false);
  const announcements = useInstructorPortal((s) => s.content.announcements);
  const records = announcements.filter((a) => a.courseId === course.id);
  useEffect(() => {
    void Promise.resolve(useInstructorPortal.persist.rehydrate()).finally(() => setReady(true));
  }, []);
  return (
    <section>
      <SectionTitle
        title={t("From your instructor", "من مدرس المقرر")}
        description={t(
          "Course updates, reminders, and a little guidance along the way.",
          "تحديثات المقرر وتذكيرات وإرشادات خلال رحلتك.",
        )}
      />
      {!ready ? <div role="status" className="h-32 animate-pulse rounded-xl bg-muted" /> : null}
      <div className="space-y-4">
        {ready && records.map((a) => (
          <Card key={a.id} className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">{t(a.title)}</h2>
              <Badge tone={a.priority === "high" ? "danger" : a.priority === "medium" ? "warning" : "neutral"}>{t(a.priority === "high" ? "High" : a.priority === "medium" ? "Medium" : "Low", a.priority === "high" ? "مرتفعة" : a.priority === "medium" ? "متوسطة" : "منخفضة")}</Badge>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              {t(course.instructor)} · {date(a.date)} · {t(course.title)}
            </p>
            <p className="mt-4 max-w-3xl leading-7 text-muted-foreground">
              {t(a.body)}
            </p>
          </Card>
        ))}
      </div>
      {ready && !records.length ? <div className="rounded-xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">{t("No announcements yet.", "لا توجد إعلانات بعد.")}</div> : null}
    </section>
  );
}
function LessonList({
  course,
  kind,
  onOpen,
}: {
  course: Course;
  kind: "lectures" | "labs";
  onOpen: (l: Lesson) => void;
}) {
  const { t, profile } = useStudent();
  return (
    <section>
      <SectionTitle
        title={t(
          kind === "lectures"
            ? "Learn at your own pace"
            : "Put your knowledge to work",
          kind === "lectures" ? "تعلّم بإيقاعك الخاص" : "طبّق معرفتك عمليًا",
        )}
        description={t(
          kind === "lectures"
            ? "Short lessons, clear ideas, and space to explore."
            : "Practical challenges that bring the concepts together.",
          kind === "lectures"
            ? "دروس قصيرة وأفكار واضحة ومساحة للاستكشاف."
            : "تحديات عملية تربط المفاهيم معًا.",
        )}
      />
      <div className="space-y-4">
        {course[kind].map((l, i) => {
          const done = l.done || profile.completed.includes(l.id);
          return (
            <LessonCard
              key={l.id}
              done={done}
              kicker={`${t(
                kind === "lectures" ? "Lecture" : "Lab",
                kind === "lectures" ? "محاضرة" : "معمل",
              )} ${i + 1} · ${l.minutes} ${t("min", "دقيقة")}`}
              title={t(l.title)}
              description={t(l.description)}
            >
              <Button
                variant={done ? "outline" : "default"}
                onClick={() => onOpen(l)}
              >
                {done
                  ? t("View lesson", "عرض الدرس")
                  : t(
                      kind === "labs" ? "Start lab" : "Continue learning",
                      kind === "labs" ? "بدء المعمل" : "متابعة التعلم",
                    )}
              </Button>
            </LessonCard>
          );
        })}
      </div>
    </section>
  );
}
/** One lecture or lab row; the action button is passed in (a dialog in the demo, a link in live mode). */
function LessonCard({
  done,
  kicker,
  title,
  description,
  children,
}: {
  done: boolean;
  kicker: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const { t } = useStudent();
  return (
    <Card className="flex flex-wrap items-center gap-4 p-5 sm:p-6">
      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
        {done ? <CheckCircle2 aria-hidden="true" /> : <Play aria-hidden="true" />}
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-xs font-medium text-muted-foreground">{kicker}</p>
        <h3 className="mt-1 text-lg font-semibold">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      <Badge tone={done ? "success" : "neutral"}>
        {done ? t("Completed", "مكتمل") : t("Ready to start", "جاهز للبدء")}
      </Badge>
      {children}
    </Card>
  );
}
function LessonDialog({
  course,
  lesson,
  onClose,
}: {
  course: Course;
  lesson: Lesson | null;
  onClose: () => void;
}) {
  const { t, language, student, profile } = useStudent();
  const done = lesson && (lesson.done || profile.completed.includes(lesson.id));
  return (
    <Dialog.Root
      open={!!lesson}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content
          dir={language === "ar" ? "rtl" : "ltr"}
          className="fixed start-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border bg-card p-6 shadow-raised rtl:translate-x-1/2 sm:p-8"
        >
          <Dialog.Close asChild>
            <Button
              variant="ghost"
              size="icon"
              className="absolute end-3 top-3"
              aria-label={t("Close lesson", "إغلاق الدرس")}
            >
              <X />
            </Button>
          </Dialog.Close>
          {lesson && (
            <>
              <p className="mb-3 pe-8 text-sm font-medium text-primary">
                {t(course.title)}
              </p>
              <Dialog.Title className="pe-6 text-2xl font-semibold">
                {t(lesson.title)}
              </Dialog.Title>
              <Dialog.Description className="mt-2 text-muted-foreground">
                {t(lesson.description)}
              </Dialog.Description>
              <div className="my-6 flex items-center gap-2 text-sm text-muted-foreground">
                <Clock3 className="size-4" />
                {lesson.minutes}{" "}
                {t(
                  "minute learning session · Demo lesson",
                  "دقيقة للتعلّم · درس تجريبي",
                )}
              </div>
              <p className="leading-8">{t(lesson.content)}</p>
              <div className="my-6 rounded-xl border bg-secondary/40 p-5">
                <h3 className="mb-2 font-semibold">
                  {t("Try it yourself", "جرّب بنفسك")}
                </h3>
                <p className="leading-7">{t(lesson.exercise)}</p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Button
                  disabled={!!done}
                  onClick={() =>
                    useStudentPortal.getState().complete(student.id, lesson.id)
                  }
                >
                  <CheckCircle2 />
                  {done
                    ? t("Completed", "مكتمل")
                    : t("Mark as complete", "تحديد كمكتمل")}
                </Button>
                <Button asChild variant="outline">
                  <Link
                    href={`/student/chatbot?course=${course.id}`}
                    onClick={onClose}
                  >
                    {t("Ask the assistant", "اسأل المساعد")}
                  </Link>
                </Button>
              </div>
              <p role="status" className="mt-4 text-sm text-success">
                {done
                  ? t(
                      "This activity is complete. Your course progress is up to date.",
                      "اكتمل النشاط. تم تحديث تقدمك في المقرر.",
                    )
                  : ""}
              </p>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Submissions({ course }: { course: Course }) {
  const { t, ready } = useStudent();
  if (!ready)
    return (
      <div
        className="h-64 animate-pulse rounded-xl bg-muted"
        aria-label={t("Loading submissions", "جارٍ تحميل التسليمات")}
      />
    );
  return (
    <section>
      <SectionTitle
        title={t("Assignments & submissions", "الواجبات والتسليمات")}
        description={t(
          "Save your work, then submit a simulated response. Nothing is sent to an instructor.",
          "احفظ عملك ثم قدّم إجابة تجريبية. لن يُرسل أي شيء إلى المدرّس.",
        )}
      />
      <div className="space-y-4">
        {assignments
          .filter((a) => a.courseId === course.id && a.weight === 20)
          .map((a) => (
            <Submission key={a.id} assignment={a} />
          ))}
      </div>
      <h3 className="mb-3 mt-6 font-semibold">
        {t("Previously graded work", "أعمال تم تقييمها سابقًا")}
      </h3>
      <Card className="divide-y">
        {assignments
          .filter((a) => a.courseId === course.id && a.status === "graded")
          .map((a) => (
            <div
              key={a.id}
              className="flex flex-wrap justify-between gap-3 p-4"
            >
              <span>{t(a.title)}</span>
              <Badge tone="success">
                {t("Graded", "تم التقييم")} · {a.score}/100
              </Badge>
            </div>
          ))}
      </Card>
    </section>
  );
}
function Submission({ assignment: a }: { assignment: Assignment }) {
  const { t, date, student, profile } = useStudent();
  const submitted = a.status === "submitted" || !!profile.submissions[a.id];
  const [response, setResponse] = useState(
    profile.drafts[a.id] ?? profile.submissions[a.id] ?? "",
  );
  const [saved, setSaved] = useState(false);
  const update = useStudentPortal((s) => s.update);
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{t(a.title)}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Due", "موعد التسليم")}{" "}
            {date(a.due, {
              day: "numeric",
              month: "long",
              hour: "2-digit",
              minute: "2-digit",
            })}{" "}
            · {t("Cairo time", "بتوقيت القاهرة")}
          </p>
        </div>
        <Badge tone={submitted ? "success" : "warning"}>
          {submitted
            ? t("Submitted", "تم التسليم")
            : t("Pending submission", "بانتظار التسليم")}
        </Badge>
      </div>
      <p className="my-4 text-sm leading-6 text-muted-foreground">
        {t(
          "Use the current lecture and lab to prepare your response. Describe your approach, include a worked example, and explain what you learned.",
          "استخدم المحاضرة والمعمل الحاليين لإعداد إجابتك. صف طريقتك وأضف مثالًا محلولًا واشرح ما تعلمته.",
        )}
      </p>
      {submitted ? (
        <div className="rounded-lg bg-success-soft p-4 text-sm text-success">
          <CheckCircle2 className="mb-2 size-5" />
          <p>
            {t(
              "Your demo submission is saved and awaiting review.",
              "تم حفظ تسليمك التجريبي وهو بانتظار المراجعة.",
            )}
          </p>
          {profile.submissions[a.id] && (
            <p className="mt-3 whitespace-pre-wrap text-foreground">
              {profile.submissions[a.id]}
            </p>
          )}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (response.trim())
              update(student.id, {
                submissions: {
                  ...profile.submissions,
                  [a.id]: response.trim(),
                },
                drafts: { ...profile.drafts, [a.id]: response },
              });
          }}
        >
          <label
            htmlFor={`response-${a.id}`}
            className="mb-2 block text-sm font-medium"
          >
            {t("Your response", "إجابتك")}
          </label>
          <textarea
            id={`response-${a.id}`}
            required
            maxLength={10000}
            rows={5}
            value={response}
            onChange={(e) => {
              setResponse(e.target.value);
              setSaved(false);
            }}
            className="w-full resize-y rounded-lg border border-input bg-background p-3 text-sm"
            placeholder={t(
              "Write your approach and example here…",
              "اكتب طريقتك ومثالك هنا…",
            )}
          />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={!response.trim()}>
              {t("Submit demo response", "تقديم إجابة تجريبية")}
            </Button>
            <Button
              variant="outline"
              disabled={!response.trim()}
              onClick={() => {
                update(student.id, {
                  drafts: { ...profile.drafts, [a.id]: response },
                });
                setSaved(true);
              }}
            >
              {t("Save draft", "حفظ المسودة")}
            </Button>
            <span role="status" className="text-sm text-success">
              {saved ? t("Draft saved", "تم حفظ المسودة") : ""}
            </span>
          </div>
        </form>
      )}
    </Card>
  );
}
function Grades({ course }: { course: Course }) {
  const { t, date } = useStudent();
  const work = assignments.filter((a) => a.courseId === course.id);
  const graded = work.filter((a) => a.score !== undefined);
  const grade = Math.round(
    graded.reduce((sum, a) => sum + a.score! * a.weight, 0) /
      graded.reduce((sum, a) => sum + a.weight, 0),
  );
  return (
    <section>
      <SectionTitle
        title={t("A clearer picture of your performance", "صورة أوضح لأدائك")}
        description={t(
          "Sample grades are separate from concept mastery.",
          "الدرجات التجريبية مستقلة عن إتقان المفاهيم.",
        )}
      />
      <Card className="mb-6 flex flex-wrap items-center justify-between gap-4 bg-secondary/40 p-6">
        <div>
          <h2 className="text-lg font-semibold">
            {t("Overall course grade", "الدرجة العامة للمقرر")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(
              "Weighted average of graded work only · 80% of course weight graded",
              "متوسط مرجّح للأعمال المقيّمة فقط · تم تقييم ٨٠٪ من وزن المقرر",
            )}
          </p>
        </div>
        <strong className="text-4xl tracking-tight text-primary">
          {grade}
          <span className="text-lg font-normal text-muted-foreground">
            {" "}
            / 100
          </span>
        </strong>
      </Card>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[540px] text-start text-sm">
          <caption className="sr-only">
            {t("Course grade breakdown", "تفصيل درجات المقرر")}
          </caption>
          <thead className="bg-muted/60">
            <tr>
              {[
                t("Assessment", "التقييم"),
                t("Type", "النوع"),
                t("Weight", "الوزن"),
                t("Grade", "الدرجة"),
                t("Date", "التاريخ"),
              ].map((h) => (
                <th
                  key={h}
                  scope="col"
                  className="p-4 text-start font-medium text-muted-foreground"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {work.map((a) => (
              <tr key={a.id} className="border-t">
                <th scope="row" className="p-4 text-start font-medium">
                  {t(a.title)}
                </th>
                <td className="p-4">{t(a.kind)}</td>
                <td className="p-4">{a.weight}%</td>
                <td className="p-4 font-semibold">
                  {a.score === undefined
                    ? t("Not graded", "لم يُقيّم")
                    : `${a.score}/100`}
                </td>
                <td className="p-4 text-muted-foreground">{date(a.due)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </section>
  );
}
function Materials({
  course,
  onOpen,
}: {
  course: Course;
  onOpen: (l: Lesson) => void;
}) {
  const { t, language } = useStudent();
  function download() {
    const text = [
      t(course.title),
      ...course.lectures.flatMap((l) => [
        t(l.title),
        t(l.content),
        t(l.exercise),
      ]),
    ].join("\n\n");
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `notch-${course.id}-${language}-study-guide.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section>
      <SectionTitle
        title={t("A little more to explore", "المزيد للاستكشاف")}
        description={t(
          "Supplementary reading and examples for independent study.",
          "قراءات وأمثلة إضافية للدراسة المستقلة.",
        )}
      />
      <div className="grid gap-4 md:grid-cols-2">
        {resourceKinds.map((kind, i) => (
          <Card key={kind[0]} className="p-5">
            <FileText className="mb-4 size-6 text-primary" aria-hidden="true" />
            <h3 className="font-semibold">
              {t(course.title)} · {t(kind)}
            </h3>
            <p className="mb-4 mt-2 text-sm text-muted-foreground">
              {t(course.lectures[i % course.lectures.length].description)}
            </p>
            <Button
              variant="outline"
              onClick={() =>
                onOpen(course.lectures[i % course.lectures.length])
              }
            >
              {t("Read material", "قراءة المادة")}
            </Button>
          </Card>
        ))}
        <Card className="p-5">
          <Download className="mb-4 size-6 text-primary" aria-hidden="true" />
          <h3 className="font-semibold">
            {t("Take your study notes with you", "اصطحب ملاحظاتك الدراسية")}
          </h3>
          <p className="mb-4 mt-2 text-sm text-muted-foreground">
            {t(
              "Download all sample lesson summaries and exercises as a text file.",
              "نزّل ملخصات الدروس التجريبية والتمارين في ملف نصي.",
            )}
          </p>
          <Button variant="outline" onClick={download}>
            {t("Download study guide (.txt)", "تنزيل دليل الدراسة (.txt)")}
          </Button>
        </Card>
      </div>
      <div className="mt-6 flex items-start gap-3 rounded-xl bg-secondary/40 p-4 text-sm text-muted-foreground">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" />
        <p>
          {t(
            "Need another explanation? Your simulated assistant can walk through the ideas in these materials.",
            "تحتاج شرحًا آخر؟ يمكن لمساعدك التجريبي توضيح أفكار هذه المواد.",
          )}{" "}
          <Link
            className="font-medium text-primary hover:underline"
            href={`/student/chatbot?course=${course.id}`}
          >
            {t("Open assistant", "فتح المساعد")}
          </Link>
        </p>
      </div>
    </section>
  );
}

const liveReason: Record<string, [string, string]> = {
  continue: ["Continue where you left off", "تابع من حيث توقفت"],
  review_prerequisite: ["Review a prerequisite first", "راجع متطلبًا سابقًا أولًا"],
  spaced_review: ["Time for a spaced review", "حان وقت المراجعة المتباعدة"],
  exam_focus: ["Focus for your exam", "تركيز للاختبار"],
};

const liveHref = (courseId: string, s: string) => `/student/courses/${encodeURIComponent(courseId)}/${s}`;

/** Course title and code from GET /courses, for the live header and breadcrumb. */
function useLiveCourseTitle(courseId: string) {
  const { language } = useStudent();
  const [course, setCourse] = useState<{ title: { en: string; ar: string }; code: string } | null>(null);
  useEffect(() => {
    let active = true;
    api.courses().then((page) => { const c = page.items.find((x) => x.id === courseId); if (active && c) setCourse({ title: c.title, code: c.code ?? c.id }); }).catch(() => undefined);
    return () => { active = false; };
  }, [courseId]);
  return { name: course?.title[language === "ar" ? "ar" : "en"] ?? courseId, code: course?.code ?? courseId };
}

function LiveNotEnrolled() {
  const { t } = useStudent();
  return (
    <div className="rounded-xl border bg-card p-10 text-center">
      <h1 className="text-xl font-semibold">{t("You are not enrolled in this course", "لست مسجّلًا في هذا المقرر")}</h1>
      <Button asChild className="mt-4" variant="outline"><Link href="/student/courses">{t("Back to courses", "العودة إلى المقررات")}</Link></Button>
    </div>
  );
}

/** Live mode: the same course page and tabs as the demo for a course from the API. Progress comes from GET /path,
 * Announcements from GET /announcements and Lectures from GET /learning/structure; each lecture opens the adaptive
 * learning page (T-12). Labs, submissions, grades and extra materials have no student endpoint yet and show an
 * empty state instead of demo data. */
export function LiveStudentCourse({ courseId, section: initial }: { courseId: string; section: Section }) {
  const { t } = useStudent();
  // Tabs switch in the page through history.pushState; the section follows the URL, so Back and Forward work too.
  const last = decodeURIComponent(usePathname().split("/").pop() ?? "");
  const section: Section = (sections as readonly string[]).includes(last) ? (last as Section) : last === "path" ? "progress" : initial;
  const selectSection = (s: Section) => {
    if (s !== section) window.history.pushState(null, "", liveHref(courseId, s));
  };
  const { me } = useLiveSession();
  const enrolled = me.courses.some((c) => c.course_id === courseId && c.access_role === "student");
  const { name, code } = useLiveCourseTitle(courseId);
  const [loaded, setLoaded] = useState<{ courseId: string; path: Path | null; error: boolean } | null>(null);
  const path = loaded?.courseId === courseId ? loaded.path : null;
  const error = loaded?.courseId === courseId && loaded.error;
  useEffect(() => {
    let active = true;
    const setPath = (value: Path) => setLoaded({ courseId, path: value, error: false });
    if (enrolled) api.path(courseId).then((p) => { if (active) setPath(p); }).catch((failure) => {
      if (!active) return;
      if (failure instanceof ApiError && failure.code === "not_published") setPath({ has_practice_questions: false });
      else setLoaded({ courseId, path: null, error: true });
    });
    return () => { active = false; };
  }, [courseId, enrolled]);
  if (!enrolled) return <LiveNotEnrolled />;
  return (
    <div className="space-y-7 animate-fade-in">
      <Link href="/student/courses" className="inline-block text-sm font-medium text-muted-foreground hover:text-primary">
        {t("Courses", "المقررات")} / <span className="text-foreground">{name}</span>
      </Link>
      <header className="flex flex-wrap items-center gap-5">
        <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><BookOpen className="size-6" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground" dir="ltr">{code}</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{name}</h1>
        </div>
        {path?.objectives?.some((row) => row.assessed !== false && row.mastery !== undefined) && <Badge tone="brand">{pathMastery(path)}% {t("mastery", "إتقان")}</Badge>}
      </header>
      <CourseNav section={section} href={(s) => liveHref(courseId, s)} onSelect={selectSection} />
      {section === "progress" && <LiveProgress courseId={courseId} path={path} error={error} />}
      {section === "announcements" && <LiveCourseAnnouncements courseId={courseId} courseName={name} />}
      {section === "lectures" && <LiveLectures courseId={courseId} />}
      {section === "labs" && <LiveEmpty title={t("Put your knowledge to work", "طبّق معرفتك عمليًا")} description={t("Practical challenges that bring the concepts together.", "تحديات عملية تربط المفاهيم معًا.")} empty={t("No labs are published for this course yet.", "لا توجد معامل منشورة لهذا المقرر بعد.")} />}
      {section === "submissions" && <LiveEmpty title={t("Assignments & submissions", "الواجبات والتسليمات")} empty={t("No assignments are published for this course yet.", "لا توجد واجبات منشورة لهذا المقرر بعد.")} />}
      {section === "grades" && <LiveEmpty title={t("A clearer picture of your performance", "صورة أوضح لأدائك")} description={t("Grades are separate from concept mastery.", "الدرجات مستقلة عن إتقان المفاهيم.")} empty={t("No grades are published for this course yet.", "لا توجد درجات منشورة لهذا المقرر بعد.")} />}
      {section === "materials" && <LiveEmpty title={t("Extra Materials", "مواد إضافية")} empty={t("No extra materials are published for this course yet.", "لا توجد مواد إضافية منشورة لهذا المقرر بعد.")} />}
    </div>
  );
}

function LiveEmpty({ title, description, empty }: { title: string; description?: string; empty: string }) {
  return (
    <section>
      <SectionTitle title={title} description={description} />
      <div className="rounded-xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">{empty}</div>
    </section>
  );
}

function LiveProgress({ courseId, path, error }: { courseId: string; path: Path | null; error: boolean }) {
  const { t, language } = useStudent();
  const lang = language === "ar" ? "ar" : "en";
  const practice = (id?: string) => `/student/courses/${encodeURIComponent(courseId)}/practice${id ? `?objective=${encodeURIComponent(id)}` : ""}`;
  const objectives = path?.objectives ?? [];
  const next = path?.next?.next_objective_id;
  const hasPractice = path?.has_practice_questions ?? objectives.some((row) => row.practice_available !== false);
  const nextTitle = objectives.find((o) => o.objective.id === next)?.objective.title?.[lang] ?? next;
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[1.4fr_1fr]">
      <Card className="p-5 sm:p-6">
        <SectionTitle title={t("Your knowledge, taking shape", "معرفتك تتشكل")} description={t("Concept-level mastery from your practice", "إتقان المفاهيم من تدريبك")} />
        {error ? <p role="alert" className="text-sm text-danger">{t("Your learning path could not be loaded.", "تعذّر تحميل مسار تعلمك.")}</p> : null}
        {!path && !error ? <div className="h-32 animate-pulse rounded-xl bg-muted" /> : null}
        {path && !hasPractice && <p className="mb-4 text-sm text-muted-foreground">{t("No practice questions have been published for this course yet.", "لم تُنشر أسئلة تدريب لهذا المقرر بعد.")}</p>}
        <div className="space-y-5">
          {objectives.map((o) => {
            const m = pct(o.mastery);
            const assessed = o.assessed ?? o.mastery !== undefined;
            if (o.practice_available === false) return <div key={o.objective.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-medium">{o.objective.title?.[lang] ?? o.objective.id}</span><Badge tone="neutral">{t("Practice unavailable", "التدريب غير متاح")}</Badge></div>;
            return (
              <div key={o.objective.id}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium">{o.objective.title?.[lang] ?? o.objective.id}</span>
                  <span className="flex items-center gap-2">
                    <span className={m >= 80 ? "text-success" : m < 70 ? "text-warning" : "text-muted-foreground"}>
                      {!assessed ? t("Not assessed yet", "لم يُقيَّم بعد") : m >= 80 ? t("Mastered", "متقن") : m < 70 ? t("Needs practice", "يحتاج تدريبًا") : t("Developing", "قيد التطور")}
                    </span>
                    {assessed && <strong className="w-10 text-end tabular-nums">{m}%</strong>}
                    <Link className="text-xs font-semibold text-primary hover:underline" href={practice(o.objective.id)}>{t("Practice", "تدريب")}</Link>
                  </span>
                </div>
                {assessed && <Progress value={m} tone={m >= 80 ? "success" : m < 70 ? "warning" : "brand"} aria-label={o.objective.title?.[lang] ?? o.objective.id} />}
              </div>
            );
          })}
          {path?.unavailable_concepts?.map((concept) => <div key={concept.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-medium">{concept.title[lang]}</span><Badge tone="neutral">{t("Practice unavailable", "التدريب غير متاح")}</Badge></div>)}
        </div>
      </Card>
      <div className="space-y-5">
        <div className="flex flex-col gap-4 rounded-xl border border-primary/20 bg-secondary/50 p-5">
          <div>
            <p className="text-xs font-medium text-muted-foreground">{t("Your next learning step", "خطوتك التعليمية التالية")}</p>
            <h3 className="mt-1 font-semibold">{nextTitle ?? t("No next practice step available", "لا تتوفر خطوة تدريب تالية")}</h3>
          </div>
          {next && <p className="text-sm leading-6 text-muted-foreground">{t(...(liveReason[path?.next?.reason_code ?? "continue"] ?? liveReason.continue))}</p>}
          {next && <Button asChild className="mt-auto w-fit"><Link href={practice(next)}>{t("Continue learning", "متابعة التعلم")}</Link></Button>}
        </div>
        <Button asChild variant="outline"><Link href={`/student/st14?course=${encodeURIComponent(courseId)}`}>{t("Exam readiness", "الاستعداد للامتحان")}</Link></Button>
      </div>
    </div>
  );
}

type LiveLecture = LearningStructure["lectures"][number];
/** Each concept once: a shared sub-concept listed under two concepts of a lecture counts once. */
const lectureNodes = (lecture: LiveLecture) => distinctConcepts(lecture.concepts.flatMap((c) => [c, ...c.sub_concepts]));
/** A lecture is completed when the backend marks all of its concepts completed. */
const lectureDone = (lecture: LiveLecture) => lecture.concepts.length > 0 && lectureNodes(lecture).every((n) => n.state === "completed");
/** Where the learning page starts: the lecture's first concept that is not completed, else its first concept. */
const lectureStart = (lecture: LiveLecture) => lecture.concepts[0]?.concept_id;

function LiveLectures({ courseId }: { courseId: string }) {
  const { t, language } = useStudent();
  const lang = language === "ar" ? "ar" : "en";
  const [structure, setStructure] = useState<LearningStructure | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    api.structure(courseId).then((s) => { if (active) setStructure(s); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [courseId]);
  const lectures = structure?.lectures.filter((l) => l.concepts.length) ?? [];
  const recentObjective = structure?.recent_practice_objective_id;
  return (
    <section>
      <SectionTitle title={t("Learn at your own pace", "تعلّم بإيقاعك الخاص")} description={t("Short lessons, clear ideas, and space to explore.", "دروس قصيرة وأفكار واضحة ومساحة للاستكشاف.")} />
      {error ? <p role="alert" className="text-sm text-danger">{t("Lectures could not be loaded.", "تعذّر تحميل المحاضرات.")}</p> : null}
      {!structure && !error ? <div className="h-32 animate-pulse rounded-xl bg-muted" /> : null}
      {structure && !lectures.length ? <div className="rounded-xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">{t("No lectures are published for this course yet.", "لا توجد محاضرات منشورة لهذا المقرر بعد.")}</div> : null}
      <div className="space-y-4">
        {lectures.map((l, i) => {
          const done = lectureDone(l);
          const count = lectureNodes(l).length;
          const kind = l.session_type ?? "lecture";
          const ordinal = lectures.slice(0, i + 1).filter((other) => (other.session_type ?? "lecture") === kind).length;
          return (
            <LessonCard key={l.key} done={done}
              kicker={`${t(SESSION_TYPE[kind][0], SESSION_TYPE[kind][1] ?? SESSION_TYPE[kind][0])} ${ordinal} · ${count} ${t(count === 1 ? "concept" : "concepts", "مفهوم")}`}
              title={l.title} description={l.concepts.map((c) => c.label[lang]).join(" · ")}>
              <Button asChild variant={done ? "outline" : "default"}>
                <Link href={liveHref(courseId, `lectures/${encodeURIComponent(l.key)}`)}>{done ? t("View lesson", "عرض الدرس") : t("Continue learning", "متابعة التعلم")}</Link>
              </Button>
              {recentObjective && lectureNodes(l).some(node => node.objective_id === recentObjective) &&
                <Button asChild variant="ghost">
                  <Link href={`${liveHref(courseId, `lectures/${encodeURIComponent(l.key)}`)}?${new URLSearchParams({ objective: recentObjective })}`}>
                    {t("Return to recent practice", "العودة إلى التدريب الأخير")}
                  </Link>
                </Button>}
            </LessonCard>
          );
        })}
      </div>
    </section>
  );
}

/** Live mode: the adaptive learning page (T-12) opened from a lecture. It starts on the lecture's next concept
 * (or the `concept`/`objective` in the URL) and links back to the course's Lectures tab. Without a lecture key it
 * serves the older `progress?concept=` and `progress?objective=` links. */
export function LiveLectureLearning({ courseId, lectureKey }: { courseId: string; lectureKey?: string }) {
  const { t } = useStudent();
  const { me } = useLiveSession();
  const enrolled = me.courses.some((c) => c.course_id === courseId && c.access_role === "student");
  const search = useSearchParams();
  const conceptParam = search.get("concept") ?? undefined;
  const viaParam = search.get("via") ?? undefined;
  const objectiveParam = search.get("objective") ?? undefined;
  const [lecture, setLecture] = useState<LiveLecture | null | undefined>(undefined);
  useEffect(() => {
    if (!lectureKey || !enrolled) return;
    let active = true;
    api.structure(courseId).then((s) => { if (active) setLecture(s.lectures.find((l) => l.key === lectureKey) ?? null); }).catch(() => { if (active) setLecture(null); });
    return () => { active = false; };
  }, [courseId, lectureKey, enrolled]);
  if (!enrolled) return <LiveNotEnrolled />;
  const ready = !lectureKey || lecture !== undefined;
  const conceptId = conceptParam ?? (objectiveParam || !lecture ? undefined : lectureStart(lecture));
  if (lectureKey && lecture === null) return (
    <div className="space-y-5 animate-fade-in">
      <Button asChild variant="ghost" size="sm"><Link href={liveHref(courseId, "lectures")}><ArrowLeft className="rtl:-scale-x-100" aria-hidden="true" />{t("Back to lectures", "العودة إلى المحاضرات")}</Link></Button>
      <div className="rounded-xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">{t("This lecture is not available.", "هذه المحاضرة غير متاحة.")}</div>
    </div>
  );
  return ready ? <LearningPage courseId={courseId} conceptId={conceptId} objectiveId={conceptParam ? undefined : objectiveParam} viaId={conceptParam ? viaParam : undefined}
    lecture={lecture ? { key: lecture.key, title: lecture.title, session_type: lecture.session_type } : null} /> : <div className="h-96 animate-pulse rounded-xl bg-muted" />;
}

export function LiveCourseAnnouncements({ courseId, courseName }: { courseId: string; courseName: string }) {
  const { t, language, date } = useStudent();
  const lang = language === "ar" ? "ar" : "en";
  const [items, setItems] = useState<ApiAnnouncement[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    api.announcements(courseId).then((p) => { if (active) setItems(p.items); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [courseId]);
  const fmt = (v?: string) => (v ? date(v, { day: "numeric", month: "long", year: "numeric" }) : "");
  return (
    <section>
      <SectionTitle title={t("Announcements", "الإعلانات")} description={t("Updates from your instructor.", "مستجدات من مدرّسك.")} />
      {error ? <p role="alert" className="text-sm text-danger">{t("Announcements could not be loaded.", "تعذّر تحميل الإعلانات.")}</p> : null}
      {!items && !error ? <div className="h-32 animate-pulse rounded-xl bg-muted" /> : null}
      <div className="mt-3 space-y-4">
        {(items ?? []).map((a) => (
          <Card key={a.id} className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold">{a.title[lang]}</h2><Badge tone={a.priority === "high" ? "danger" : a.priority === "low" ? "neutral" : "warning"}>{t(a.priority === "high" ? "High" : a.priority === "low" ? "Low" : "Medium", a.priority === "high" ? "مرتفعة" : a.priority === "low" ? "منخفضة" : "متوسطة")}</Badge></div>
            <p className="mt-1 text-sm text-muted-foreground">{fmt(a.created_at)} · {courseName}</p>
            <p className="mt-4 max-w-3xl whitespace-pre-wrap leading-7 text-muted-foreground">{a.body[lang]}</p>
          </Card>
        ))}
      </div>
      {items && !items.length ? <div className="rounded-xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">{t("No announcements yet.", "لا توجد إعلانات بعد.")}</div> : null}
    </section>
  );
}
