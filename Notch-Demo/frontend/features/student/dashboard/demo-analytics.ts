// Demo mode only: labelled sample analytics in the live response shapes, built from the demo courses.
// Live mode never calls this; it reads GET /me/learning/{history,activity,overview}.
import { courseConcepts, courses } from "@/features/student/portal/data";
import type { BandCounts, EvidenceBand, LearningOverviewCourse } from "@/services/api-types";
import type { AnalyticsData } from "./analytics";
import { DEMO_NOW } from "./demo-planner";
import { addDays, cairoDay, weekOf } from "./planner-model";

const bandOf = (mastery: number): EvidenceBand =>
  mastery >= 80 ? "mastered" : mastery >= 65 ? "developing" : mastery >= 50 ? "insufficient_evidence" : "not_assessed";
const empty = (): BandCounts => ({ mastered: 0, developing: 0, insufficient_evidence: 0, not_assessed: 0 });
const count = (values: number[]) => values.reduce((bands, mastery) => { bands[bandOf(mastery)] += 1; return bands; }, empty());
const bilingual = ([en, ar]: readonly [string, string]) => ({ en, ar });

export function demoAnalytics(courseId: string, weeks: number, student: Parameters<typeof courseConcepts>[1]): AnalyticsData {
  const scope = (courseId ? courses.filter(c => c.id === courseId) : courses).map(c => ({ ...c, concepts: courseConcepts(c, student) }));
  const overviewCourses: LearningOverviewCourse[] = scope.map(c => {
    const half = Math.ceil(c.concepts.length / 2);
    const groups = [c.concepts.slice(0, half), c.concepts.slice(half)].filter(group => group.length);
    const developing = c.concepts.filter(k => bandOf(k.mastery) === "developing").sort((a, b) => a.mastery - b.mastery);
    return {
      course_id: c.id, title: bilingual(c.title), published: true, release_id: `demo:${c.id}`, gaps: [],
      bands: count(c.concepts.map(k => k.mastery)), total: c.concepts.length,
      lectures: groups.map((group, i) => ({
        key: c.lectures[i]?.id ?? `part-${i}`, title: c.lectures[i]?.title[0] ?? `Part ${i + 1}`, session_type: "lecture",
        bands: count(group.map(k => k.mastery)), total: group.length,
      })),
      focus: developing.slice(0, 1).map(k => ({ concept_id: k.id, objective_id: `c:${k.id}`, label: bilingual(k.title), evidence_band: "developing", n_evidence: 4 })),
    };
  });
  const concepts = scope.flatMap(c => c.concepts.map(k => k.mastery));
  const current = weekOf(cairoDay(DEMO_NOW)).start;
  const starts = Array.from({ length: weeks }, (_, i) => addDays(current, -7 * (weeks - 1 - i)));
  // Sample trend: each week a little more evidence than the last, ending at today's sample bands.
  const historyWeeks = starts.map((start, i) => {
    const share = (i + 1) / weeks;
    const bands = count(concepts.map(m => (m * share >= 50 ? m : 0)));
    return { week_start: start, bands, total: concepts.length };
  });
  const today = cairoDay(DEMO_NOW);
  const pattern = [5, 9, 0, 6, 12, 3, 0];
  const days = starts.flatMap(start => Array.from({ length: 7 }, (_, d) => addDays(start, d)))
    .filter(day => day <= today)
    .map((day, i) => {
      const total = pattern[i % 7] * (courseId ? 1 : 2);
      const hints = Math.floor(total / 4), explanations = Math.floor(total / 6);
      return { date: day, answers: total - hints - explanations, hints, explanations, total };
    });
  const activityWeeks = starts.map(start => {
    const inWeek = days.filter(day => day.date >= start && day.date <= addDays(start, 6));
    return {
      week_start: start,
      active_days: inWeek.filter(day => day.total > 0).length,
      answers: inWeek.reduce((n, day) => n + day.answers, 0),
      hints: inWeek.reduce((n, day) => n + day.hints, 0),
      explanations: inWeek.reduce((n, day) => n + day.explanations, 0),
    };
  });
  const qualifyingDates = days.filter(day => day.answers > 0).map(day => day.date);
  const todayDate = qualifyingDates.includes(today) ? today : addDays(today, -1);
  let streak = 0;
  for (let day = todayDate; qualifyingDates.includes(day); day = addDays(day, -1)) streak += 1;
  const assessed = scope.flatMap(c => c.concepts).filter(k => bandOf(k.mastery) !== "not_assessed");
  const mastery = assessed.length ? assessed.reduce((sum, concept) => sum + concept.mastery, 0) / assessed.length / 100 : null;
  return {
    history: { timezone: "Africa/Cairo", scope: "current_published_release", courses: overviewCourses, weeks: historyWeeks, insufficient_history: false },
    activity: {
      timezone: "Africa/Cairo", days, weeks: activityWeeks,
      active_days: days.filter(day => day.total > 0).length,
      streak: { current_days: streak, qualifying_dates: qualifyingDates },
    },
    overview: {
      summary: {
        mastery: { value: mastery, assessed_concepts: assessed.length },
        mastered_concepts: assessed.filter(concept => bandOf(concept.mastery) === "mastered").length,
        coverage: {
          assessed: assessed.length,
          total: concepts.length,
          ratio: concepts.length ? assessed.length / concepts.length : null,
        },
      },
      courses: overviewCourses,
    },
  };
}
