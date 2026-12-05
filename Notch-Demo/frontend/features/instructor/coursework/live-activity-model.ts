// Live mode: the instructor's activity form, its Cairo-time inputs and the request it sends.
// Pure functions so the date conversion and the form rules can be unit tested.
import type { Activity, ActivityDelivery, ActivityInput, ActivityKind, AssistanceMode } from "@/services/api-types";

export const TIMEZONE = "Africa/Cairo";
export const KINDS: readonly ActivityKind[] = ["assignment", "quiz", "exam", "practical"];
/** Which deliveries each kind allows, as the server enforces them. */
export const DELIVERIES: Record<ActivityKind, readonly ActivityDelivery[]> = {
  assignment: ["file_submission", "offline"],
  quiz: ["online_attempt", "offline"],
  exam: ["online_attempt", "offline"],
  practical: ["file_submission", "online_attempt", "offline"],
};
export const DEFAULT_ASSISTANCE: Record<ActivityKind, AssistanceMode> = { assignment: "guided", quiz: "strict", exam: "strict", practical: "guided" };

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const wall = (ms: number) => {
  const p = Object.fromEntries(parts.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute };
};

/** "YYYY-MM-DDTHH:mm" read as Cairo wall time (daylight saving included) -> UTC ISO string. */
export function cairoLocalToIso(local: string): string {
  const [date, time] = local.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const target = Date.UTC(y, m - 1, d, h, mi);
  let guess = target;
  for (let i = 0; i < 2; i++) {
    const w = wall(guess);
    guess -= Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi) - target;
  }
  return new Date(guess).toISOString();
}

/** UTC ISO string -> "YYYY-MM-DDTHH:mm" Cairo wall time for a datetime-local input. */
export function isoToCairoLocal(iso: string | null): string {
  if (!iso) return "";
  const w = wall(new Date(iso).getTime());
  const two = (n: number) => String(n).padStart(2, "0");
  return `${w.y}-${two(w.m)}-${two(w.d)}T${two(w.h)}:${two(w.mi)}`;
}

export type ActivityForm = {
  kind: ActivityKind;
  delivery: ActivityDelivery;
  examType: "midterm" | "final" | "other";
  titleEn: string;
  titleAr: string;
  instructionsEn: string;
  instructionsAr: string;
  /** Cairo datetime-local values; "" means none. */
  opens: string;
  due: string;
  closes: string;
  timeLimit: string;
  attemptLimit: string;
  navigation: "free" | "sequential";
  assistance: AssistanceMode;
  allowResubmission: boolean;
};

export function blankForm(kind: ActivityKind = "assignment"): ActivityForm {
  return {
    kind, delivery: DELIVERIES[kind][0], examType: "other", titleEn: "", titleAr: "", instructionsEn: "", instructionsAr: "",
    opens: "", due: "", closes: "", timeLimit: "", attemptLimit: "1", navigation: "free",
    assistance: DEFAULT_ASSISTANCE[kind], allowResubmission: false,
  };
}

export function formOf(activity: Activity): ActivityForm {
  return {
    kind: activity.kind, delivery: activity.delivery, examType: activity.exam_type ?? "other",
    titleEn: activity.title.en, titleAr: activity.title.ar,
    instructionsEn: activity.instructions.en, instructionsAr: activity.instructions.ar,
    opens: isoToCairoLocal(activity.opens_at), due: isoToCairoLocal(activity.due_at), closes: isoToCairoLocal(activity.closes_at),
    timeLimit: activity.time_limit_minutes ? String(activity.time_limit_minutes) : "",
    attemptLimit: String(activity.attempt_limit ?? 1), navigation: activity.navigation ?? "free",
    assistance: activity.assistance_mode, allowResubmission: activity.allow_resubmission,
  };
}

/** A new kind keeps the delivery when it is allowed and takes the kind's default assistance. */
export function withKind(form: ActivityForm, kind: ActivityKind): ActivityForm {
  const delivery = DELIVERIES[kind].includes(form.delivery) ? form.delivery : DELIVERIES[kind][0];
  return { ...form, kind, delivery, assistance: DEFAULT_ASSISTANCE[kind] };
}

export type FormProblem = "title" | "due" | "opens_after_due" | "closes_before_due" | "time_limit" | "attempt_limit";

/** The rules the server also enforces, checked first so the instructor sees them before sending. */
export function problems(form: ActivityForm): FormProblem[] {
  const out: FormProblem[] = [];
  if (!form.titleEn.trim() || !form.titleAr.trim()) out.push("title");
  if (!form.due) out.push("due");
  if (form.due && form.opens && form.opens > form.due) out.push("opens_after_due");
  if (form.due && form.closes && form.closes < form.due) out.push("closes_before_due");
  if (form.delivery === "online_attempt") {
    const limit = Number(form.timeLimit);
    if (form.timeLimit && (!Number.isInteger(limit) || limit < 1 || limit > 600)) out.push("time_limit");
    const attempts = Number(form.attemptLimit);
    if (!Number.isInteger(attempts) || attempts < 1 || attempts > 20) out.push("attempt_limit");
  }
  return out;
}

/** The request body. A published activity cannot change kind or delivery, so they are left out. */
export function toInput(form: ActivityForm, published = false): ActivityInput {
  const online = form.delivery === "online_attempt";
  const at = (local: string) => (local ? cairoLocalToIso(local) : null);
  return {
    ...(published ? {} : { kind: form.kind, delivery: form.delivery }),
    exam_type: form.kind === "exam" ? form.examType : null,
    title: { en: form.titleEn.trim(), ar: form.titleAr.trim() },
    instructions: { en: form.instructionsEn.trim(), ar: form.instructionsAr.trim() },
    opens_at: at(form.opens), due_at: at(form.due), closes_at: at(form.closes),
    time_limit_minutes: online && form.timeLimit ? Number(form.timeLimit) : null,
    attempt_limit: online ? Number(form.attemptLimit) : null,
    navigation: online ? form.navigation : null,
    allow_resubmission: form.delivery === "file_submission" && form.allowResubmission,
    assistance_mode: form.assistance,
  };
}
