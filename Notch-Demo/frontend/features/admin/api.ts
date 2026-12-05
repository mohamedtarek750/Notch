/** Typed client for /api/v1/admin/... Every call goes to the Django backend; there is no fallback data. */
import { api } from "@/services/api-client";
import type { AcademicTerm, Bilingual, Semester } from "@/services/api-types";

export type { AcademicTerm, Semester };

export type PersonRole = "student" | "instructor" | "advisor";
export const PEOPLE_PATH: Record<PersonRole, string> = { student: "students", instructor: "instructors", advisor: "advisors" };

export type Entity = { id: string; name: Bilingual } | null;
export type CourseBrief = { id: string; code: string; title: Bilingual };
export type PersonStatus = "active" | "inactive" | "no_account";
export type Person = {
  id: string; account_id: string | null; role: PersonRole; name: Bilingual; email: string | null;
  institution_id: string | null; faculty: Entity; major: Entity; academic_year: number | null;
  status: PersonStatus; last_login: string | null; courses: CourseBrief[];
  advisors?: { id: string; name: Bilingual }[]; student_count?: number;
};
export type AuditEntry = {
  id: string; action: string; entity: string; entity_id: string; occurred_at: string;
  actor: { id: string; email: string; name: Bilingual } | null;
};
export type Enrollment = CourseBrief & {
  active: boolean; can_review: boolean; can_publish: boolean; term: AcademicTerm | null;
  credit_hours: number | null; student_count: number; consent?: "none" | "active" | "withdrawn";
};
export type CurriculumAssignment = { major_id: string; version: number; assigned_at: string };
export type AcademicRecord = { course_code: string; term: string; status: "completed" | "failed" | "withdrawn"; recorded_at: string };
export type PersonDetail = Person & {
  enrollments: Enrollment[];
  activity: AuditEntry[];
  students?: Person[];
  year_distribution?: Record<string, number>;
  advisor_history?: { id: string; name: Bilingual | null; active: boolean }[];
  academic?: { current: CurriculumAssignment | null; assignments: CurriculumAssignment[]; academic_records: AcademicRecord[]; available: boolean };
  learners?: { course_id: string; status: string }[];
};
export type Page<T> = { items: T[]; total: number; page: number; page_size: number };
export type CourseRow = CourseBrief & {
  description: Bilingual | null; major: Entity; faculty: Entity; credit_hours: number | null; level: number | null;
  term: AcademicTerm | null; status: "active" | "archived"; open_enrollment: boolean; prerequisites: CourseBrief[];
  student_count: number; instructors: { id: string; name: Bilingual }[];
};
export type RosterEntry = {
  id: string; role: "student" | "instructor"; active: boolean; can_review: boolean; can_publish: boolean;
  name: Bilingual; email: string | null; institution_id: string | null; status: PersonStatus;
};
export type CourseDetail = CourseRow & { roster: RosterEntry[]; activity: AuditEntry[] };
export type MajorNode = { id: string; name: Bilingual; faculty_id: string; status: "active" | "archived"; students: number; instructors: number; courses: number };
export type FacultyNode = { id: string; name: Bilingual; status: "active" | "archived"; students: number; instructors: number; advisors: number; courses: number; majors: MajorNode[] };
export type CatalogTree = { faculties: FacultyNode[]; orphan_majors: { id: string; name: Bilingual; faculty_id: string }[]; unplaced_courses: CourseBrief[] };
export type RelationRow = {
  user_id: string; name: Bilingual; email: string | null; course: CourseBrief; major: Entity; term: AcademicTerm | null;
  active: boolean; can_review: boolean; can_publish: boolean;
};
export type Caseload = { id: string; name: Bilingual; student_count: number; status: PersonStatus };
export type AdvisingPage = Page<Person> & { caseloads: Caseload[] };
export type GrantResult = { created: number; reactivated: number; unchanged: number; conflicts: { user_id: string; course_id: string }[] };
export type Term = {
  id: string; code: string; semester: Semester; year: number; name: Bilingual; academic_year: string; starts_on: string; ends_on: string;
  registration_opens_on: string | null; registration_closes_on: string | null;
  status: "upcoming" | "active" | "completed" | "archived"; enrollment_open: boolean; is_current: boolean; courses: number;
};
export type Named = { id: string | null; name: Bilingual | null; count: number };
export type RoleCounts = Record<PersonRole, { total: number; active: number; inactive: number; no_account: number }>;
export type DashboardData = {
  kpis: Record<"students" | "active_students" | "instructors" | "advisors" | "courses" | "active_courses" | "enrollments" | "unenrolled_students" | "courses_without_instructors" | "students_without_advisors", number>;
  roles: RoleCounts;
  students_by_major: Named[]; courses_by_major: Named[];
  enrollments_by_course: { code: string; count: number }[];
  advisor_caseload: { id: string; name: Bilingual; count: number }[];
  account_creations: { month: string; count: number }[];
  alerts: {
    students_without_advisors: number; courses_without_instructors: CourseBrief[]; inactive_with_relations: number;
    unenrolled_students: number; current_term: "missing" | null; courses_without_term: number; courses_without_major: number; students_without_profile: number;
  };
  current_term: AcademicTerm | null;
  recent_activity: AuditEntry[];
};
export type ReportData = {
  range: { from: string; to: string };
  users: { roles: RoleCounts; account_creations: { month: string; count: number }[] };
  academic: {
    students_by_major: Named[]; enrollments_by_course: { code: string; count: number }[];
    courses_by_term: { term: AcademicTerm | null; count: number }[]; enrollment_trend: { day: string; count: number }[];
    academic_records: Record<string, number>;
  };
  instructors: { teaching_assignments: number; courses_without_instructors: number; students_per_instructor: { id: string; name: Bilingual | null; count: number }[] };
  advisors: { caseload: { id: string; name: Bilingual; count: number }[]; assigned_students: number; unassigned_students: number };
  learning: {
    active_learners: number; events: number; answers_submitted: number; accuracy: number | null; tutor_requests: number;
    tutor_completed: number; consented_learners: number; enrolled_learners: number;
  };
};
export type ActivityPage = Page<AuditEntry> & { actions: string[]; entities: string[] };
export type Administrator = {
  account_id: string; email: string; name: Bilingual; is_superuser: boolean; is_active: boolean;
  groups: string[]; capabilities: string[]; last_login: string | null;
};
export type AdministratorsData = {
  administrators: Administrator[];
  capabilities: { id: string; label: string }[];
  groups: { name: string; capabilities: string[] }[];
};
export type InstitutionSettings = {
  name_en: string; name_ar: string; default_language: "en" | "ar"; default_open_enrollment: boolean;
  current_term: Term | null; updated_at?: string | null;
};
export type CurriculumCourse = { code: string; title: string; prerequisites: string[]; creditHours?: number; kind?: string; courseId?: string; [key: string]: unknown };
export type CurriculumContent = {
  majorId: string; label: string; programTitle?: string; source?: Record<string, unknown>;
  levels: { level: number; label: string; terms: { label: string; courses: CurriculumCourse[] }[]; courses?: CurriculumCourse[] }[];
  electiveGroups: { code: string; title: string; select?: number; options: { code: string; title: string }[] }[];
};
export type CurriculumIssue = { code: string; severity?: string; message: string; path?: string };
export type CurriculumDraft = {
  draft_id: string; revision: number; created_at: string; published_version: number | null;
  curriculum: CurriculumContent; issues: CurriculumIssue[]; blocking: string[]; warnings: string[];
};
export type CurriculumList = {
  drafts: { draft_id: string; revision: number; major_id: string; label: string; created_at: string; published_version: number | null }[];
  releases: { major_id: string; version: number; label: string; program_title?: string; published_at: string; draft_id: string; draft_revision: number }[];
};

type Query = Record<string, string | number | undefined | null | false>;
const qs = (query: Query = {}) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== null && value !== "" && value !== false) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : "";
};
const id = encodeURIComponent;
const get = <T>(path: string) => api.request<T>(`/admin${path}`);
const send = <T>(path: string, method: string, body?: unknown) => api.request<T>(`/admin${path}`, method, body ?? {});

export const adminApi = {
  dashboard: () => get<DashboardData>("/dashboard"),
  people: (role: PersonRole, query: Query) => get<Page<Person>>(`/${PEOPLE_PATH[role]}${qs(query)}`),
  person: (role: PersonRole, personId: string) => get<PersonDetail>(`/${PEOPLE_PATH[role]}/${id(personId)}`),
  createPerson: (role: PersonRole, body: Record<string, unknown>) =>
    send<{ id: string; account_id: string; temporary_password: string | null; person: PersonDetail }>(`/${PEOPLE_PATH[role]}`, "POST", body),
  updatePerson: (role: PersonRole, personId: string, body: Record<string, unknown>) => send<PersonDetail>(`/${PEOPLE_PATH[role]}/${id(personId)}`, "PATCH", body),
  setPersonActive: (role: PersonRole, personId: string, active: boolean) => send<PersonDetail>(`/${PEOPLE_PATH[role]}/${id(personId)}/status`, "POST", { active }),
  resetPassword: (role: PersonRole, personId: string, password?: string) =>
    send<{ temporary_password: string | null }>(`/${PEOPLE_PATH[role]}/${id(personId)}/password`, "POST", password ? { password } : {}),
  catalog: () => get<CatalogTree>("/catalog"),
  createFaculty: (name: Bilingual) => send<{ id: string }>("/faculties", "POST", { name }),
  updateFaculty: (facultyId: string, body: Record<string, unknown>) => send<void>(`/faculties/${id(facultyId)}`, "PATCH", body),
  createMajor: (facultyId: string, name: Bilingual) => send<{ id: string }>("/majors", "POST", { faculty_id: facultyId, name }),
  updateMajor: (majorId: string, body: Record<string, unknown>) => send<void>(`/majors/${id(majorId)}`, "PATCH", body),
  courses: (query: Query) => get<Page<CourseRow>>(`/courses${qs(query)}`),
  course: (courseId: string) => get<CourseDetail>(`/courses/${id(courseId)}`),
  createCourse: (body: Record<string, unknown>) => send<CourseDetail>("/courses", "POST", body),
  updateCourse: (courseId: string, body: Record<string, unknown>) => send<CourseDetail>(`/courses/${id(courseId)}`, "PATCH", body),
  enrollments: (query: Query) => get<Page<RelationRow>>(`/enrollments${qs(query)}`),
  enroll: (studentIds: string[], courseIds: string[]) => send<GrantResult>("/enrollments", "POST", { student_ids: studentIds, course_ids: courseIds }),
  unenroll: (studentIds: string[], courseIds: string[]) => send<{ removed: number }>("/enrollments/remove", "POST", { student_ids: studentIds, course_ids: courseIds }),
  teaching: (query: Query) => get<Page<RelationRow>>(`/teaching${qs(query)}`),
  assignTeaching: (instructorIds: string[], courseIds: string[], canReview: boolean, canPublish: boolean) =>
    send<GrantResult>("/teaching", "POST", { instructor_ids: instructorIds, course_ids: courseIds, can_review: canReview, can_publish: canPublish }),
  updateTeaching: (instructorId: string, courseId: string, canReview: boolean, canPublish: boolean) =>
    send<void>("/teaching", "PATCH", { instructor_id: instructorId, course_id: courseId, can_review: canReview, can_publish: canPublish }),
  removeTeaching: (instructorIds: string[], courseIds: string[]) => send<{ removed: number }>("/teaching/remove", "POST", { instructor_ids: instructorIds, course_ids: courseIds }),
  advising: (query: Query) => get<AdvisingPage>(`/advising${qs(query)}`),
  assignAdvisor: (advisorId: string, studentIds: string[], replaceExisting: boolean) =>
    send<{ assigned: number; replaced: number }>("/advising", "POST", { advisor_id: advisorId, student_ids: studentIds, replace_existing: replaceExisting }),
  removeAdvisor: (advisorId: string, studentIds: string[]) => send<{ removed: number }>("/advising/remove", "POST", { advisor_id: advisorId, student_ids: studentIds }),
  terms: () => get<Term[]>("/terms"),
  createTerm: (body: Record<string, unknown>) => send<Term>("/terms", "POST", body),
  updateTerm: (termId: string, body: Record<string, unknown>) => send<Term>(`/terms/${id(termId)}`, "PATCH", body),
  setCurrentTerm: (termId: string) => send<Term>(`/terms/${id(termId)}/current`, "POST"),
  curricula: () => get<CurriculumList>("/curricula"),
  draft: (draftId: string) => get<CurriculumDraft>(`/curricula/drafts/${id(draftId)}`),
  createDraft: (curriculum: CurriculumContent) => send<CurriculumDraft>("/curricula/drafts", "POST", { curriculum }),
  reviseDraft: (draftId: string, baseRevision: number, curriculum: CurriculumContent) =>
    send<CurriculumDraft>(`/curricula/drafts/${id(draftId)}`, "PUT", { base_revision: baseRevision, curriculum }),
  publishDraft: (draftId: string, revision: number, acknowledge: boolean) =>
    send<{ version: number }>(`/curricula/drafts/${id(draftId)}/publish`, "POST", { revision, acknowledge_warnings: acknowledge }),
  release: (majorId: string, version: number) => get<{ curriculum: CurriculumContent; version: number; label: string; published_at: string }>(`/curricula/${id(majorId)}/versions/${version}`),
  assignCurriculum: (studentId: string, majorId: string, version: number) =>
    send<CurriculumAssignment>(`/students/${id(studentId)}/curriculum-assignment`, "POST", { major_id: majorId, version }),
  recordAcademicStatus: (studentId: string, body: { course_code: string; term: string; status: string }) =>
    send<AcademicRecord>(`/students/${id(studentId)}/academic-records`, "POST", body),
  reports: (query: Query) => get<ReportData>(`/reports${qs(query)}`),
  exportUrl: (dataset: string) => `/api/v1/admin/exports/${id(dataset)}`,
  activity: (query: Query) => get<ActivityPage>(`/activity${qs(query)}`),
  settings: () => get<InstitutionSettings>("/settings"),
  publicSettings: () => get<Pick<InstitutionSettings, "name_en" | "name_ar" | "default_language" | "current_term">>("/settings/public"),
  saveSettings: (body: Partial<InstitutionSettings>) => send<InstitutionSettings>("/settings", "PUT", body),
  changeOwnPassword: (current: string, next: string) => send<void>("/me/password", "POST", { current_password: current, new_password: next }),
  administrators: () => get<AdministratorsData>("/administrators"),
  createAdministrator: (body: Record<string, unknown>) => send<{ account_id: string; temporary_password: string | null }>("/administrators", "POST", body),
  setAdministratorGroups: (accountId: string, groups: string[]) => send<void>(`/administrators/${id(accountId)}/groups`, "PUT", { groups }),
  setAdministratorActive: (accountId: string, active: boolean) => send<void>(`/administrators/${id(accountId)}/status`, "POST", { active }),
};
