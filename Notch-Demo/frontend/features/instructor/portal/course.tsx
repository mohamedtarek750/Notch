"use client";
import Link from "next/link";
import { DropdownMenu } from "radix-ui";
import { BookOpen, MoreHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { courses, sectionLabels, type Section } from "@/features/student/portal/data";
import { courseHref, type CourseId } from "./data";
import { useInstructor } from "./context";
import { AccessDenied, CourseIcon } from "./ui";
import { courseStats } from "./stats";
import { CourseProgress } from "./progress";
import { CourseAnnouncements, LiveCourseAnnouncements } from "./announcements";
import { useRequiredLive } from "@/features/instructor/live/session";
import { LessonManager } from "./lessons";
import { Submissions } from "./submissions";
import { Gradebook } from "./grades";
import { Materials } from "./materials";
import { LiveCourseProgress, LiveMaterialList, LiveNoEndpoint } from "./live-course";
import { SemesterPrep } from "@/features/instructor/semester/semester-prep";
import { LiveSemesterPrep } from "@/features/instructor/semester/live-semester";
import { StudentManagement } from "@/features/instructor/dashboard/students";
import { Coursework } from "@/features/instructor/coursework/coursework";
import { QuestionBank } from "@/features/instructor/qbank/dashboard";

type InstructorSection = Section | "semester" | "students" | "coursework" | "question-bank";

export function InstructorCourse({
  id,
  section,
}: {
  id: CourseId;
  section: InstructorSection;
}) {
  const { t, can, content, students, ready, num } = useInstructor();
  const course = courses.find((c) => c.id === id)!;
  // Role-based access: an unassigned course renders nothing but the denial.
  if (!can(id)) return <AccessDenied course={course} />;
  const stats = courseStats(course, students, content);
  return (
    <div className="space-y-7 animate-fade-in">
      <Link
        href="/instructor/courses"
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
            {num(stats.rows.length)} {t("students enrolled", "طلاب مسجلون")} ·{" "}
            {t("Instructor view", "عرض المدرّس")}
          </p>
        </div>
        <Badge tone="brand">
          {num(stats.avgCompletion)}% {t("avg. completion", "متوسط الإكمال")}
        </Badge>
      </header>
      <CourseNav section={section} href={(s) => courseHref(id, s)} />
      {!ready ? (
        <div
          className="h-64 animate-pulse rounded-xl bg-muted"
          aria-label={t("Loading course", "جارٍ تحميل المقرر")}
        />
      ) : (
        <>
          {section === "progress" && <CourseProgress course={course} />}
          {section === "announcements" && <CourseAnnouncements course={course} />}
          {(section === "lectures" || section === "labs") && (
            <LessonManager
              key={section}
              course={course}
              kind={section === "lectures" ? "lecture" : "lab"}
            />
          )}
          {section === "submissions" && <Submissions course={course} />}
          {section === "grades" && <Gradebook course={course} />}
          {section === "materials" && <Materials course={course} />}
          {section === "semester" && <SemesterPrep courseId={course.id} />}
          {section === "students" && <StudentManagement courseId={course.id} />}
          {section === "coursework" && <Coursework courseId={course.id} />}
          {section === "question-bank" && <QuestionBank courseId={course.id} />}
        </>
      )}
    </div>
  );
}

/** The course tabs shared by the demo and live course pages. */
function CourseNav({ section, href }: { section: InstructorSection; href: (s: InstructorSection) => string }) {
  const { t, language } = useInstructor();
  const more: InstructorSection[] = ["submissions", "grades", "materials", "students", "question-bank"];
  const label = (s: InstructorSection) => {
    if (s === "students") return t("Students", "الطلاب");
    if (s === "coursework") return t("Coursework", "الأعمال الدراسية");
    if (s === "question-bank") return t("Question Bank", "بنك الأسئلة");
    return t(sectionLabels[s as Section]);
  };
  return (
    <nav
      aria-label={t("Course navigation", "التنقل في المقرر")}
      className="flex flex-wrap items-center gap-1 border-b pb-1"
    >
      {(["progress", "announcements"] as Section[]).map(
        (s) => (
          <Link
            key={s}
            href={href(s)}
            aria-current={section === s ? "page" : undefined}
            className={`rounded-t-lg border-b-2 px-3 py-3 text-sm font-medium transition-colors sm:px-4 ${section === s ? "border-primary bg-secondary/50 text-primary" : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"}`}
          >
            {t(sectionLabels[s])}
          </Link>
        ),
      )}
      <Link
        href={href("semester")}
        aria-current={section === "semester" ? "page" : undefined}
        className={`rounded-t-lg border-b-2 px-3 py-3 text-sm font-medium transition-colors sm:px-4 ${section === "semester" ? "border-primary bg-secondary/50 text-primary" : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"}`}
      >
        {t("Semester Preparation", "تحضير الفصل الدراسي")}
      </Link>
      {(["lectures", "labs"] as Section[]).map((s) => (
        <Link
          key={s}
          href={href(s)}
          aria-current={section === s ? "page" : undefined}
          className={`rounded-t-lg border-b-2 px-3 py-3 text-sm font-medium transition-colors sm:px-4 ${section === s ? "border-primary bg-secondary/50 text-primary" : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"}`}
        >
          {t(sectionLabels[s])}
        </Link>
      ))}
      <Link
        href={href("coursework")}
        aria-current={section === "coursework" ? "page" : undefined}
        className={`rounded-t-lg border-b-2 px-3 py-3 text-sm font-medium transition-colors sm:px-4 ${section === "coursework" ? "border-primary bg-secondary/50 text-primary" : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"}`}
      >
        {label("coursework")}
      </Link>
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
              ? label(section)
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
                  aria-current={section === s ? "page" : undefined}
                  className="block rounded-lg px-3 py-2.5 text-sm outline-none data-[highlighted]:bg-secondary data-[highlighted]:text-primary"
                >
                  {label(s)}
                </Link>
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </nav>
  );
}

/** Live mode: the same course header and tabs as the demo for a course from the API. Progress comes from
 * GET /dashboard, Announcements from GET/POST /announcements, Lectures and Extra Materials from GET /materials.
 * Labs, submissions and grades have no endpoint yet and show an empty state instead of demo data. */
export function LiveInstructorCourse({ courseId, section }: { courseId: string; section: InstructorSection }) {
  const { t, language } = useInstructor();
  const { courses } = useRequiredLive();
  const course = courses.find((c) => c.id === courseId);
  if (!course) {
    return (
      <div className="rounded-xl border bg-card p-10 text-center">
        <h1 className="text-xl font-semibold">{t("Course not available", "المقرر غير متاح")}</h1>
        <p className="my-3 text-muted-foreground">{t("You do not teach this course.", "أنت لا تدرّس هذا المقرر.")}</p>
        <Button asChild variant="outline"><Link href="/instructor/courses">{t("Back to courses", "العودة إلى المقررات")}</Link></Button>
      </div>
    );
  }
  return (
    <div className="space-y-7 animate-fade-in">
      <Link href="/instructor/courses" className="inline-block text-sm font-medium text-muted-foreground hover:text-primary">
        {t("Courses", "المقررات")} / <span className="text-foreground">{course.title[language]}</span>
      </Link>
      <header className="flex flex-wrap items-center gap-5">
        <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><BookOpen className="size-6" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground" dir="ltr">{course.code}</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{course.title[language]}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{t("Instructor view", "عرض المدرّس")}</p>
        </div>
      </header>
      <CourseNav section={section} href={(s) => `/instructor/courses/${encodeURIComponent(course.id)}/${s}`} />
      {section === "progress" && <LiveCourseProgress course={course} />}
      {section === "announcements" && <LiveCourseAnnouncements course={course} />}
      {section === "lectures" && <LiveMaterialList course={course} kind="lecture" />}
      {section === "materials" && <LiveMaterialList course={course} kind="reference" />}
      {section === "labs" && <LiveNoEndpoint title={t("Labs", "المعامل")} empty={t("No labs are published for this course yet.", "لا توجد معامل منشورة لهذا المقرر بعد.")} />}
      {section === "submissions" && <LiveNoEndpoint title={t("Submissions", "التسليمات")} empty={t("No assignments are published for this course yet.", "لا توجد واجبات منشورة لهذا المقرر بعد.")} />}
      {section === "grades" && <LiveNoEndpoint title={t("Grades", "الدرجات")} empty={t("No grades are published for this course yet.", "لا توجد درجات منشورة لهذا المقرر بعد.")} />}
      {section === "semester" && <LiveSemesterPrep courseId={course.id} />}
      {section === "students" && <LiveNoEndpoint title={t("Students", "الطلاب")} empty={t("The course roster is not available from the Live Mode API yet.", "قائمة طلاب المقرر غير متاحة بعد من واجهة الوضع المباشر.")} />}
      {section === "coursework" && <Coursework courseId={course.id} />}
      {section === "question-bank" && <QuestionBank courseId={course.id} />}
    </div>
  );
}
