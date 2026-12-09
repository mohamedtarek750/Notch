"use client";
import { useCallback, useEffect, useState } from "react";
import { Megaphone, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { Course } from "@/features/student/portal/data";
import type { Announcement, AnnouncementPriority, Copy, CourseId } from "./data";
import { apiErrorText, instructorApi } from "@/features/instructor/live/instructor-api";
import type { LiveCourse } from "@/features/instructor/live/session";
import { useInstructor } from "./context";
import { useInstructorPortal } from "./store";
import { SectionTitle } from "./ui";
import {
  ConfirmDelete,
  EditorDialog,
  EmptyState,
  Field,
  Status,
  NativeSelect,
  TextArea,
  TextInput,
  editCopy,
  newId,
} from "./forms";

/** Live mode passes the course's real announcements and how to post one; the API has no edit, delete or "important" flag. */
type Source = { list: Announcement[]; post: (a: Announcement) => Promise<void> };

export function CourseAnnouncements({ course, source }: { course: Pick<Course, "id" | "title">; source?: Source }) {
  const { t, pick, date, content, language } = useInstructor();
  const upsert = useInstructorPortal((s) => s.upsert);
  const remove = useInstructorPortal((s) => s.remove);
  const [draft, setDraft] = useState<Announcement | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [deleting, setDeleting] = useState<Announcement | null>(null);
  const [message, setMessage] = useState("");
  const list = (source ? source.list : content.announcements.filter((a) => a.courseId === course.id))
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date));
  const open = (a?: Announcement) => {
    setIsNew(!a);
    setDraft(
      a ?? {
        id: newId("an"),
        courseId: course.id,
        title: ["", ""],
        body: ["", ""],
        date: new Date().toISOString(),
        priority: "medium",
      },
    );
  };
  const valid = !!draft && !!pick(draft.title).trim() && !!pick(draft.body).trim();
  return (
    <section>
      <SectionTitle
        title={t("Announcements", "الإعلانات")}
        description={t(
          "Posts appear to every student enrolled in this course.",
          "تظهر المنشورات لكل طالب مسجّل في هذا المقرر.",
        )}
      >
        <Button onClick={() => open()}>
          <Plus aria-hidden="true" />
          {t("New announcement", "إعلان جديد")}
        </Button>
      </SectionTitle>
      <Status message={message} />
      {source && (
        <p className="mt-3 text-sm text-muted-foreground">
          {t("Priority labels are shown as Medium until the server supports saving announcement priority.", "تظهر الأولوية على أنها متوسطة حتى يدعم الخادم حفظ أولوية الإعلانات.")}
        </p>
      )}
      <div className="mt-3 space-y-4">
        {list.map((a) => (
          <Card key={a.id} className="p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold">{pick(a.title)}</h2>
                  <Badge tone={priorityTone(a.priority)}>{priorityLabel(a.priority, t)}</Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {date(a.date, { day: "numeric", month: "long", year: "numeric" })} ·{" "}
                  {t(course.title)}
                </p>
              </div>
              {!source && <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => open(a)} aria-label={t(`Edit ${pick(a.title)}`, `تعديل ${pick(a.title)}`)}>
                  <Pencil aria-hidden="true" />
                  {t("Edit", "تعديل")}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setDeleting(a)} aria-label={t(`Delete ${pick(a.title)}`, `حذف ${pick(a.title)}`)}>
                  <Trash2 aria-hidden="true" />
                  {t("Delete", "حذف")}
                </Button>
              </div>}
            </div>
            <p className="mt-4 max-w-3xl whitespace-pre-wrap leading-7 text-muted-foreground">
              {pick(a.body)}
            </p>
          </Card>
        ))}
      </div>
      {!list.length && (
        <EmptyState
          title={t("No announcements yet", "لا توجد إعلانات بعد")}
          description={t(
            "Share a reminder, a deadline change, or a note of encouragement.",
            "شارك تذكيرًا أو تغييرًا في موعد أو كلمة تشجيع.",
          )}
          action={
            <Button onClick={() => open()}>
              <Megaphone aria-hidden="true" />
              {t("Write the first one", "اكتب أول إعلان")}
            </Button>
          }
        />
      )}
      <EditorDialog
        key={draft?.id ?? "closed"}
        open={!!draft}
        onOpenChange={(o) => !o && setDraft(null)}
        title={isNew ? t("New announcement", "إعلان جديد") : t("Edit announcement", "تعديل الإعلان")}
        description={t("Students in this course will see this immediately.", "سيراه طلاب هذا المقرر فورًا.")}
        submitLabel={isNew ? t("Post announcement", "نشر الإعلان") : t("Save changes", "حفظ التعديلات")}
        onSubmit={() => {
          if (!draft || !valid) return;
          if (source) {
            // Both languages are required by the API; editCopy mirrors a one-language draft.
            const both = { ...draft, title: [draft.title[0] || draft.title[1], draft.title[1] || draft.title[0]] as Copy, body: [draft.body[0] || draft.body[1], draft.body[1] || draft.body[0]] as Copy };
            source.post(both).then(() => { setMessage(t("Announcement posted.", "تم نشر الإعلان.")); setDraft(null); }).catch((e) => setMessage(apiErrorText(e)));
            return;
          }
          upsert("announcements", draft);
          setMessage(isNew ? t("Announcement posted.", "تم نشر الإعلان.") : t("Announcement updated.", "تم تحديث الإعلان."));
          setDraft(null);
        }}
      >
        {draft && (
          <>
            <Field label={t("Title", "العنوان")}>
              {({ id }) => (
                <TextInput id={id} required maxLength={120} value={pick(draft.title)}
                  onChange={(e) => setDraft({ ...draft, title: editCopy(draft.title, language, e.target.value) })} />
              )}
            </Field>
            <Field label={t("Message", "الرسالة")}>
              {({ id }) => (
                <TextArea id={id} required rows={5} maxLength={2000} value={pick(draft.body)}
                  onChange={(e) => setDraft({ ...draft, body: editCopy(draft.body, language, e.target.value) })} />
              )}
            </Field>
            {!source && <Field label={t("Priority", "الأولوية")}>
              {({ id }) => <NativeSelect id={id} value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value as AnnouncementPriority })}>
                <option value="high">{t("High", "مرتفعة")}</option>
                <option value="medium">{t("Medium", "متوسطة")}</option>
                <option value="low">{t("Low", "منخفضة")}</option>
              </NativeSelect>}
            </Field>}
          </>
        )}
      </EditorDialog>
      <ConfirmDelete
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t("Delete this announcement?", "حذف هذا الإعلان؟")}
        description={t(
          "Students will no longer see it. This cannot be undone.",
          "لن يراه الطلاب بعد الآن. لا يمكن التراجع عن ذلك.",
        )}
        onConfirm={() => {
          if (deleting) remove("announcements", deleting.id);
          setDeleting(null);
          setMessage(t("Announcement deleted.", "تم حذف الإعلان."));
        }}
      />
    </section>
  );
}

function priorityTone(priority: AnnouncementPriority) {
  return priority === "high" ? "danger" : priority === "medium" ? "warning" : "neutral";
}
function priorityLabel(priority: AnnouncementPriority, t: (en: string, ar?: string) => string) {
  return priority === "high" ? t("High", "مرتفعة") : priority === "medium" ? t("Medium", "متوسطة") : t("Low", "منخفضة");
}

/** Live mode: the same announcements section, read from and posted to /courses/{id}/announcements. */
export function LiveCourseAnnouncements({ course }: { course: LiveCourse }) {
  const [list, setList] = useState<Announcement[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(
    () => instructorApi.announcements(course.id).then((p) => setList(p.items.map((a) => ({
      id: a.id,
      courseId: course.id as CourseId,
      title: [a.title.en, a.title.ar] as Copy,
      body: [a.body.en, a.body.ar] as Copy,
      date: a.created_at ?? "",
      important: false,
      priority: a.priority ?? "medium",
    })))).catch((e) => setError(apiErrorText(e))),
    [course.id],
  );
  useEffect(() => { void load(); }, [load]);
  return (
    <>
      {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
      <CourseAnnouncements
        course={{ id: course.id as CourseId, title: [course.title.en, course.title.ar] }}
        source={{ list, post: async (a) => { await instructorApi.announce(course.id, { title: { en: a.title[0], ar: a.title[1] }, body: { en: a.body[0], ar: a.body[1] } }); await load(); } }}
      />
    </>
  );
}
