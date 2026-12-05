"use client";
import {
  useState,
  Link,
  Users,
  Clock3,
  Activity,
  ArrowRight,
  Search,
} from "@/features/advisor/runtime";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useDemo } from "@/store/demo";
import { courseAverage } from "@/services/insights";
import type { Student, CourseId } from "@/types";
import { warningsFor } from "../services/advisor";
import { nameOf } from "../services/language";
import { useAdvisorLocale } from "./advisor-layout";
import { Heading, Panel, Empty, StudentLink, Meter } from "./common";
import styles from "./advisor.module.css";
import { useEffect } from "react";
import { api } from "@/services/api-client";
import type { CaseloadStudent } from "@/services/api-types";
export function Caseload({ students }: { students: Student[] }) {
  const { lang, t } = useAdvisorLocale();
  const attempts = useDemo((s) => s.attempts);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [course, setCourse] = useState<CourseId | "all">("all");
  const flagged = students.filter((s) => warningsFor(s, attempts).length);
  const inactive = students.filter((s) => s.lastActiveDays >= 14);
  const low = students.filter(
    (s) => !attempts.some((a) => a.studentId === s.id),
  );
  const visible = students.filter((s) => {
    const flags = warningsFor(s, attempts).filter(
      (w) => course === "all" || !w.courseId || w.courseId === course,
    );
    return (
      `${s.name} ${nameOf(s.name, "ar")}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (course === "all" || s.enrolledCourseIds.includes(course)) &&
      (filter === "all" ||
        (filter === "warning" && flags.length > 0) ||
        (filter === "inactive" && s.lastActiveDays >= 14) ||
        (filter === "low" &&
          !attempts.some(
            (a) =>
              a.studentId === s.id &&
              (course === "all" || a.courseId === course),
          )))
    );
  });
  return (
    <>
      <Heading
        id="AD2"
        title={t("Every student. A clearer next step.", "خطوة أوضح لكل طالب.")}
        description={t(
          "A cross-course view of your caseload, so support starts with understanding.",
          "نظرة على طلابك عبر المقررات، ليبدأ الدعم بالفهم.",
        )}
        action={
          <Button asChild>
            <Link href="/advisor/ad5">
              {t("Review warnings", "مراجعة التنبيهات")}
              <ArrowRight className={styles.directionalIcon} aria-hidden="true" />
            </Link>
          </Button>
        }
      />
      <div className={styles.stats}>
        {[
          [
            Users,
            students.length,
            t("Assigned students", "الطلاب المسندون"),
            t("Fictional caseload", "قائمة افتراضية"),
          ],
          [
            Activity,
            flagged.length,
            t("Support opportunities", "فرص الدعم"),
            t("Explainable demo rules", "قواعد محاكاة واضحة"),
          ],
          [
            Clock3,
            inactive.length,
            t("Inactive for 14+ days", "غياب لمدة ١٤ يوماً أو أكثر"),
            t("Frozen demo activity clock", "ساعة نشاط افتراضية ثابتة"),
          ],
          [
            Search,
            low.length,
            t("Limited evidence", "أدلة محدودة"),
            t("No recorded attempts yet", "لا توجد محاولات مسجلة"),
          ],
        ].map(([Icon, value, label, hint], i) => {
          const I = Icon as typeof Users;
          return (
            <div key={i} className={styles.stat}>
              <div>
                <span>{String(label)}</span>
                <I size={18} aria-hidden="true" />
              </div>
              <strong>{String(value)}</strong>
              <small>{String(hint)}</small>
            </div>
          );
        })}
      </div>
      <Panel
        title={t("Your caseload", "طلابك")}
        description={t(
          "Shared progress across Python and Mathematics. All values are simulated.",
          "تقدم مشترك في بايثون والرياضيات. جميع القيم محاكاة.",
        )}
        action={
          <Badge tone="brand">
            {students.length} {t("students", "طلاب")}
          </Badge>
        }
      >
        <div className={styles.filters}>
          <label className={styles.search}>
            <span>{t("Search students", "البحث عن طالب")}</span>
            <div>
              <Search size={17} aria-hidden="true" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("Search by name…", "ابحث بالاسم…")}
              />
            </div>
          </label>
          <label>
            <span>{t("Course", "المقرر")}</span>
            <select
              aria-label={t("Course", "المقرر")}
              value={course}
              onChange={(e) => setCourse(e.target.value as CourseId | "all")}
            >
              <option value="all">{t("Both courses", "المقرران معاً")}</option>
              <option value="C-PY">{nameOf("C-PY", lang)}</option>
              <option value="C-MATH">{nameOf("C-MATH", lang)}</option>
            </select>
          </label>
          <label>
            <span>{t("Show", "عرض")}</span>
            <select
              aria-label={t("Show", "عرض")}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">{t("All students", "جميع الطلاب")}</option>
              <option value="warning">
                {t("Support opportunities", "فرص الدعم")}
              </option>
              <option value="inactive">
                {t("Inactive 14+ days", "غياب ١٤ يوماً أو أكثر")}
              </option>
              <option value="low">
                {t("Limited evidence", "أدلة محدودة")}
              </option>
            </select>
          </label>
        </div>
        <div className={styles.resultCount} aria-live="polite">
          {visible.length} {t("students shown", "طلاب معروضون")}
        </div>
        {visible.length ? (
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>{t("Student", "الطالب")}</th>
                  <th>{t("Python mastery", "إتقان بايثون")}</th>
                  <th>{t("Mathematics mastery", "إتقان الرياضيات")}</th>
                  <th>{t("Last activity", "آخر نشاط")}</th>
                  <th>{t("Support / evidence", "الدعم / الأدلة")}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((s) => {
                  const flags = warningsFor(s, attempts);
                  return (
                    <tr key={s.id}>
                      <td>
                        <StudentLink student={s} />
                      </td>
                      {(["C-PY", "C-MATH"] as const).map((id) => (
                        <td key={id}>
                          <strong className={styles.percent}>
                            {courseAverage(s, id)}%
                          </strong>
                          <Meter
                            value={courseAverage(s, id)}
                            label={`${nameOf(s.name, lang)} ${nameOf(id, lang)}`}
                          />
                        </td>
                      ))}
                      <td>
                        {s.lastActiveDays === 0
                          ? t("Today", "اليوم")
                          : t(
                              s.lastActiveDays === 1
                                ? "1 day ago"
                                : `${s.lastActiveDays} days ago`,
                              `منذ ${s.lastActiveDays} أيام`,
                            )}
                      </td>
                      <td>
                        <StudentLink student={s} screen="ad3">
                          <Badge tone={flags.length ? "warning" : "success"}>
                            {flags.length
                              ? t("Review suggested", "يُقترح المراجعة")
                              : t("On track", "على المسار")}
                          </Badge>
                        </StudentLink>
                        <small className={styles.evidence}>
                          {!attempts.some((a) => a.studentId === s.id)
                            ? t(
                                "Baseline only · limited evidence",
                                "خط أساس فقط · أدلة محدودة",
                              )
                            : t(
                                "Recorded attempts available",
                                "توجد محاولات مسجلة",
                              )}
                        </small>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={t("No students to show", "لا يوجد طلاب للعرض")}
            description={t(
              "Try a different name or clear your filters. Only assigned students appear here.",
              "جرّب اسماً آخر أو أزل التصفية. يظهر الطلاب المسندون فقط.",
            )}
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                  setCourse("all");
                }}
              >
                {t("Clear filters", "إزالة التصفية")}
              </Button>
            }
          />
        )}
      </Panel>
      <p className={styles.note}>
        {t(
          "A flag is a conversation starter, not a prediction. Open a student to see the exact reason and supporting evidence.",
          "التنبيه بداية لحوار وليس تنبؤاً. افتح ملف الطالب لعرض السبب والأدلة.",
        )}
      </p>
    </>
  );
}

const liveRisk: Record<string, { tone: "danger" | "warning" | "success"; en: string; ar: string }> = {
  at_risk: { tone: "danger", en: "Review suggested", ar: "يُقترح المراجعة" },
  watch: { tone: "warning", en: "Keep an eye on", ar: "للمتابعة" },
  none: { tone: "success", en: "On track", ar: "على المسار" },
};
/** D31 reason codes. */
const liveReason: Record<string, [string, string]> = {
  stuck: ["Stuck on a concept", "متعثر في مفهوم"],
  repeated_diagnosis: ["Repeated diagnosis", "تشخيص متكرر"],
  inactive: ["Inactive", "غير نشط"],
  not_started: ["Not started yet", "لم يبدأ بعد"],
};

/** AD2 in live mode: the same caseload screen fed by GET /advisor/caseload (assigned students only). */
export function LiveCaseload() {
  const { lang, t } = useAdvisorLocale();
  const [students, setStudents] = useState<CaseloadStudent[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  // "Days ago" is measured from when the screen was opened.
  const [openedAt] = useState(() => Date.now());
  useEffect(() => {
    let active = true;
    api.caseload().then((page) => { if (active) { setStudents(page.students); setCursor(page.next_cursor ?? null); } }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, []);
  const list = students ?? [];
  const reasons = (s: CaseloadStudent) => (s as CaseloadStudent & { reasons?: { kind: string }[] }).reasons?.map((r) => r.kind) ?? (s.reason_code ? [s.reason_code] : []);
  const flagged = list.filter((s) => s.risk && s.risk !== "none");
  const inactive = list.filter((s) => reasons(s).includes("inactive"));
  const notStarted = list.filter((s) => reasons(s).includes("not_started"));
  const visible = list.filter((s) =>
    `${s.name.en} ${s.name.ar}`.toLowerCase().includes(query.trim().toLowerCase()) &&
    (filter === "all" || (filter === "warning" && s.risk !== "none") || (filter === "inactive" && reasons(s).includes("inactive")) || (filter === "low" && reasons(s).includes("not_started"))));
  const days = (iso?: string | null) => {
    if (!iso) return t("No activity yet", "لا نشاط بعد");
    const d = Math.max(0, Math.floor((openedAt - new Date(iso).getTime()) / 86400000));
    return d === 0 ? t("Today", "اليوم") : t(d === 1 ? "1 day ago" : `${d} days ago`, `منذ ${d} أيام`);
  };
  return (
    <>
      <Heading
        id="AD2"
        title={t("Every student. A clearer next step.", "خطوة أوضح لكل طالب.")}
        description={t("A cross-course view of your caseload, so support starts with understanding.", "نظرة على طلابك عبر المقررات، ليبدأ الدعم بالفهم.")}
      />
      <div className={styles.stats}>
        {([
          [Users, list.length, t("Assigned students", "الطلاب المسندون"), t("Your caseload", "قائمتك")],
          [Activity, flagged.length, t("Support opportunities", "فرص الدعم"), t("Stuck, repeated diagnosis, inactive or not started", "متعثر أو تشخيص متكرر أو غير نشط أو لم يبدأ")],
          [Clock3, inactive.length, t("Inactive", "غير نشطين"), t("No recent learning activity", "لا نشاط تعلم حديث")],
          [Search, notStarted.length, t("Not started", "لم يبدؤوا"), t("No recorded attempts yet", "لا توجد محاولات مسجلة")],
        ] as const).map(([I, value, label, hint], i) => (
          <div key={i} className={styles.stat}>
            <div><span>{label}</span><I size={18} aria-hidden="true" /></div>
            <strong>{students ? value : "…"}</strong>
            <small>{hint}</small>
          </div>
        ))}
      </div>
      <Panel
        title={t("Your caseload", "طلابك")}
        description={t("Assigned students from the Notch backend, most urgent first.", "الطلاب المسندون من خادم نوتش، الأكثر إلحاحاً أولاً.")}
        action={<Badge tone="brand">{list.length} {t("students", "طلاب")}</Badge>}
      >
        <div className={styles.filters}>
          <label className={styles.search}>
            <span>{t("Search students", "البحث عن طالب")}</span>
            <div><Search size={17} aria-hidden="true" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search by name…", "ابحث بالاسم…")} /></div>
          </label>
          <label>
            <span>{t("Show", "عرض")}</span>
            <select aria-label={t("Show", "عرض")} value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">{t("All students", "جميع الطلاب")}</option>
              <option value="warning">{t("Support opportunities", "فرص الدعم")}</option>
              <option value="inactive">{t("Inactive", "غير نشطين")}</option>
              <option value="low">{t("Not started", "لم يبدؤوا")}</option>
            </select>
          </label>
        </div>
        <div className={styles.resultCount} aria-live="polite">{visible.length} {t("students shown", "طلاب معروضون")}</div>
        {error ? (
          <Empty title={t("The caseload could not be loaded", "تعذّر تحميل قائمة الطلاب")} description={t("Check the connection and reload the page.", "تحقّق من الاتصال وأعد تحميل الصفحة.")} />
        ) : visible.length ? (
          <div className={styles.tableWrap}>
            <table>
              <thead><tr><th>{t("Student", "الطالب")}</th><th>{t("Reasons", "الأسباب")}</th><th>{t("Last activity", "آخر نشاط")}</th><th>{t("Support", "الدعم")}</th></tr></thead>
              <tbody>
                {visible.map((s) => {
                  const risk = liveRisk[s.risk ?? "none"] ?? liveRisk.none;
                  const href = `/advisor/ad3?student=${encodeURIComponent(s.student_id)}`;
                  return (
                    <tr key={s.student_id}>
                      <td><Link className={styles.studentLink} href={href}>{s.name[lang]}</Link></td>
                      <td>{reasons(s).length ? reasons(s).map((r) => t(...(liveReason[r] ?? [r, r]))).join(" · ") : t("None", "لا شيء")}</td>
                      <td>{days(s.last_active)}</td>
                      <td><Link className={styles.studentLink} href={href}><Badge tone={risk.tone}>{t(risk.en, risk.ar)}</Badge></Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={students ? t("No students to show", "لا يوجد طلاب للعرض") : t("Loading caseload…", "جارٍ تحميل القائمة…")} description={t("Only assigned students appear here.", "يظهر الطلاب المسندون فقط.")} />
        )}
        {cursor ? <Button variant="outline" onClick={async () => { try { const page = await api.caseload(cursor); setStudents((c) => [...(c ?? []), ...page.students]); setCursor(page.next_cursor ?? null); } catch { setError(true); } }}>{t("Load more", "تحميل المزيد")}</Button> : null}
      </Panel>
      <p className={styles.note}>{t("A flag is a conversation starter, not a prediction. Open a student to see the exact reason and supporting evidence.", "التنبيه بداية لحوار وليس تنبؤاً. افتح ملف الطالب لعرض السبب والأدلة.")}</p>
    </>
  );
}
