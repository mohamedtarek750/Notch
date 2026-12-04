/**
 * Landing-page data. Concepts, prerequisites and mastery come from the shared
 * Phase 1 fixtures (fictional students), so the landing page tells the same
 * story as the demo portals: Nour needs Call Stack before Recursion, Ahmed
 * needs Loops, Mariam needs foundations, Youssef has gone quiet.
 */
import { concepts, initialStudents } from "@/data/fixtures";
import { masteryBand, PREREQUISITE_READY } from "@/services/mastery";

export type Lang = "en" | "ar";
export type Tone = "danger" | "warning" | "progress" | "success";

export { PREREQUISITE_READY };

export const PY_CONCEPTS = concepts.filter((concept) => concept.courseId === "C-PY");

export const conceptNameAr: Record<string, string> = {
  "PY-VAR": "المتغيرات",
  "PY-TYPE": "أنواع البيانات",
  "PY-OP": "العوامل",
  "PY-COND": "الشروط",
  "PY-LOOP": "الحلقات",
  "PY-FUNC": "الدوال",
  "PY-LIST": "القوائم",
  "PY-DICT": "القواميس",
  "PY-STACK": "مكدس الاستدعاء",
  "PY-REC": "الاستدعاء الذاتي",
};

export const bandNames: Record<string, { en: string; ar: string }> = {
  "Needs Support": { en: "Needs support", ar: "يحتاج إلى دعم" },
  Developing: { en: "Developing", ar: "قيد التطور" },
  Proficient: { en: "Proficient", ar: "متمكن" },
  Mastered: { en: "Mastered", ar: "متقن" },
};

export function conceptName(id: string, lang: Lang) {
  if (lang === "ar") return conceptNameAr[id] ?? id;
  return concepts.find((concept) => concept.id === id)?.title ?? id;
}

export function band(value: number) {
  const info = masteryBand(value);
  return { tone: info.tone as Tone, name: bandNames[info.band] };
}

export function student(id: string) {
  const found = initialStudents.find((item) => item.id === id);
  if (!found) throw new Error(`Unknown fixture student ${id}`);
  return found;
}

export function prerequisites(id: string) {
  return concepts.find((concept) => concept.id === id)?.prerequisites ?? [];
}

export function dependents(id: string) {
  return PY_CONCEPTS.filter((concept) => concept.prerequisites.includes(id)).map((concept) => concept.id);
}

function ancestors(id: string, seen = new Set<string>()): Set<string> {
  for (const prerequisite of prerequisites(id)) {
    if (!seen.has(prerequisite)) {
      seen.add(prerequisite);
      ancestors(prerequisite, seen);
    }
  }
  return seen;
}

/** The concepts from a focus concept up to a target, in course (prerequisite) order. */
export function pathBetween(focus: string, target: string): string[] {
  const upstream = ancestors(target);
  const between = PY_CONCEPTS.filter((concept) => concept.id !== focus && upstream.has(concept.id) && ancestors(concept.id).has(focus)).map((concept) => concept.id);
  return [focus, ...between, target];
}

/** Three fixture students working on the same Python course. */
export const personas = [
  { id: "S-NOUR", target: "PY-REC", focus: "PY-STACK" },
  { id: "S-AHMED", target: "PY-LIST", focus: "PY-LOOP" },
  { id: "S-MARIAM", target: "PY-COND", focus: "PY-VAR" },
] as const;

/** Map layout in percent of the canvas. Layers follow the prerequisite order. */
export const mapLayout: Record<string, { x: number; y: number }> = {
  "PY-VAR": { x: 7, y: 50 },
  "PY-TYPE": { x: 22, y: 26 },
  "PY-DICT": { x: 40, y: 10 },
  "PY-OP": { x: 39, y: 50 },
  "PY-COND": { x: 57, y: 28 },
  "PY-FUNC": { x: 56, y: 76 },
  "PY-LOOP": { x: 75, y: 16 },
  "PY-STACK": { x: 75, y: 78 },
  "PY-LIST": { x: 92, y: 32 },
  "PY-REC": { x: 92, y: 62 },
};

/** A smooth horizontal-first curve between two points. */
export function curve(a: [number, number], b: [number, number], vertical = false) {
  const [x1, y1] = a;
  const [x2, y2] = b;
  if (vertical) {
    const dy = (y2 - y1) * 0.5;
    return `M${x1} ${y1} C${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
  }
  const dx = (x2 - x1) * 0.5;
  return `M${x1} ${y1} C${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

const average = (values: number[]) => Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);

/** Course mastery for a fixture student: the mean over the course's concepts. */
export function courseMastery(studentId: string, courseId: "C-PY" | "C-MATH") {
  const record = student(studentId);
  return average(concepts.filter((concept) => concept.courseId === courseId).map((concept) => record.mastery[concept.id] ?? 0));
}

/** The advisor caseload, computed from the same fixtures. */
export function caseload() {
  return initialStudents.map((record) => {
    const python = courseMastery(record.id, "C-PY");
    const math = courseMastery(record.id, "C-MATH");
    const reasons: ("inactive" | "python" | "math")[] = [];
    if (record.lastActiveDays >= 7) reasons.push("inactive");
    if (python < 40) reasons.push("python");
    if (math < 40) reasons.push("math");
    return { id: record.id, name: record.name, lastActiveDays: record.lastActiveDays, python, math, reasons };
  });
}

/** How many students sit in each band for one concept. */
export function classDistribution(conceptId: string) {
  const counts = { danger: 0, warning: 0, progress: 0, success: 0 } as Record<Tone, number>;
  for (const record of initialStudents) counts[band(record.mastery[conceptId] ?? 0).tone] += 1;
  return counts;
}

export function classAverage(conceptId: string) {
  return average(initialStudents.map((record) => record.mastery[conceptId] ?? 0));
}

export const studentCount = initialStudents.length;

/** Scripted tutor turns. Nothing on the landing page calls a model. */
export const tutorScripts = [
  {
    lang: "en" as Lang,
    question: "Why does my recursive function never stop?",
    answer: "A recursive function stops only when it reaches a base case. Each call waits on the call stack until the call it made returns. If no call ever hits the base case, the stack keeps growing until Python raises a RecursionError. Check that every path moves closer to the base case.",
    source: { en: "Lecture 7 · Recursion · slide 9", ar: "المحاضرة ٧ · الاستدعاء الذاتي · شريحة ٩" },
    related: "PY-STACK",
  },
  {
    lang: "ar" as Lang,
    question: "يعني إيه call stack وليه بيتملي؟",
    answer: "الـ call stack هو المكان اللي بايثون بيحفظ فيه كل استدعاء لسه مخلصش. كل ما الدالة تنادي نفسها، بيتضاف استدعاء جديد فوق القديم. لو مفيش حالة أساسية توقف الاستدعاءات، المكدس بيفضل يكبر لحد ما يحصل RecursionError.",
    source: { en: "Lecture 6 · Functions & the call stack · slide 14", ar: "المحاضرة ٦ · الدوال ومكدس الاستدعاء · شريحة ١٤" },
    related: "PY-STACK",
  },
  {
    lang: "en" as Lang,
    question: "What will be on the final exam?",
    answer: "I can’t find that in your course materials, so I won’t guess. Your instructor can confirm the exam topics. Meanwhile, your exam-readiness view shows which concepts are still below the ready line.",
    source: null,
    related: "PY-REC",
  },
] as const;

/** Numbers as the portals write them (Arabic-Indic digits in Arabic). */
export const fmt = (value: number, lang: Lang) => new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-GB").format(value);
export const pct = (value: number, lang: Lang) => (lang === "ar" ? `${fmt(value, lang)}٪` : `${value}%`);
export const ordinal = (value: number, lang: Lang) => (lang === "ar" ? fmt(value, lang).padStart(2, "٠") : String(value).padStart(2, "0"));
