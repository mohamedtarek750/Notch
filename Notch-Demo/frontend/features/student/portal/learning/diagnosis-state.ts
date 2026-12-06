import { api, type ApiClient } from "@/services/api-client";
import type { DiagnosisEpisode } from "@/services/api-types";

type Pair = readonly [en: string, ar: string];
export type DiagnosisControl = "practice" | "evaluate" | "reassess" | "exit" | "return";
export type DiagnosisView = { headline: Pair; detail: Pair; controls: DiagnosisControl[]; canEvaluate: boolean };

/**
 * What the learner sees for an episode. The server owns every decision; this only names the state.
 * Closed checks never claim a gap that was not confirmed, and exits are distinct from results.
 */
export function diagnosisView(episode: DiagnosisEpisode): DiagnosisView {
  const name = episode.prerequisite.label?.en ?? "";
  const goal = episode.target.label?.en ?? "";
  switch (episode.stage) {
    case "diagnosing":
      return {
        headline: [`Checking a prerequisite: ${name}`, `فحص متطلب سابق: ${name}`],
        detail: ["Answer a few questions on your own, then see the result.", "أجب عن بعض الأسئلة بنفسك، ثم اعرض النتيجة."],
        controls: ["practice", "evaluate", "exit"],
        canEvaluate: episode.answers.diagnosing > 0,
      };
    case "remediating":
      return {
        headline: episode.reassessment === "not_cleared"
          ? [`Not cleared yet: keep practising ${name}`, `لم تُعالَج الفجوة بعد: واصل التدرّب على ${name}`]
          : [`Gap confirmed in ${name}`, `تأكدت فجوة في ${name}`],
        detail: ["Review the explanation and practise, then check again when you are ready.", "راجع الشرح وتدرّب، ثم أعد الفحص عندما تكون مستعداً."],
        controls: ["practice", "reassess", "exit"],
        canEvaluate: false,
      };
    case "reassessing":
      return {
        headline: [`Checking ${name} again`, `إعادة فحص ${name}`],
        detail: ["Answer new questions on your own, then see the result.", "أجب عن أسئلة جديدة بنفسك، ثم اعرض النتيجة."],
        controls: ["practice", "evaluate", "exit"],
        canEvaluate: episode.answers.reassessing > 0,
      };
    default:
      return { headline: closedHeadline(episode, name), detail: [`You can return to ${goal}.`, `يمكنك العودة إلى ${goal}.`], controls: ["return"], canEvaluate: false };
  }
}

function closedHeadline(episode: DiagnosisEpisode, name: string): Pair {
  if (episode.exit_reason === "release_changed") return ["The course was updated, so this check ended without a result.", "حُدّث المقرر، فانتهى هذا الفحص دون نتيجة."];
  if (episode.reassessment === "cleared") return [`Gap cleared in ${name}`, `عولجت الفجوة في ${name}`];
  if (episode.reassessment === "inconclusive" || episode.outcome === "inconclusive") return ["Not enough evidence to decide. Nothing was marked.", "لا توجد أدلة كافية للحكم، ولم يُسجَّل شيء."];
  if (episode.outcome === "cleared") return [`No gap found in ${name}`, `لم تظهر فجوة في ${name}`];
  if (episode.exit_reason === "learner_exit" && episode.outcome === "confirmed") return [`You left the practice. The gap in ${name} is still open.`, `غادرت التدريب، وما زالت الفجوة في ${name} قائمة.`];
  if (episode.exit_reason === "learner_exit") return ["You left the check. Nothing was decided.", "غادرت الفحص، ولم يُحسم شيء."];
  return ["This check has ended.", "انتهى هذا الفحص."];
}

/** A practice client whose next item comes from the diagnosis episode (answers and hints are unchanged). */
export function episodeClient(episodeId: string, client: Pick<ApiClient, "diagnosisPractice" | "attempt" | "hint"> = api) {
  return { next: (courseId: string) => client.diagnosisPractice(courseId, episodeId), attempt: client.attempt, hint: client.hint };
}
