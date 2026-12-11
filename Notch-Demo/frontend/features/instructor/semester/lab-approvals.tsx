"use client";

import { useEffect, useState } from "react";
import { FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/services/api-client";
import type { LabId, LabSettings } from "@/services/api-types";

/** D-LS4: the instructor enables each developer-built lab per published concept. Nothing is enabled course-wide. */
export function LabApprovals({ courseId, language, t }: { courseId: string; language: "en" | "ar"; t: (en: string, ar: string) => string }) {
  const [settings, setSettings] = useState<LabSettings | null>(null);
  const [draft, setDraft] = useState<Record<string, LabId[]>>({});
  const [state, setState] = useState<"loading" | "ready" | "saving" | "saved" | "error">("loading");
  useEffect(() => {
    let active = true;
    api.labSettings(courseId).then(result => {
      if (!active) return;
      setSettings(result);
      setDraft(Object.fromEntries(result.concepts.map(concept => [concept.concept_id, concept.labs])));
      setState("ready");
    }).catch(() => { if (active) setState("error"); });
    return () => { active = false; };
  }, [courseId]);
  if (state === "loading") return <p role="status" className="text-sm text-muted-foreground">{t("Loading labs…", "جارٍ تحميل المختبرات…")}</p>;
  if (!settings) return <p role="alert" className="text-sm">{t("Labs could not be loaded.", "تعذّر تحميل المختبرات.")}</p>;
  const label = (words: { en: string; ar: string }) => language === "ar" ? words.ar : words.en;
  const toggle = (concept: string, lab: LabId) => {
    setDraft(previous => ({ ...previous, [concept]: (previous[concept] ?? []).includes(lab) ? previous[concept].filter(id => id !== lab) : [...(previous[concept] ?? []), lab] }));
    setState("ready");
  };
  async function save() {
    setState("saving");
    try {
      const approvals = Object.entries(draft).flatMap(([concept_id, labs]) => labs.map(lab_id => ({ concept_id, lab_id })));
      const result = await api.saveLabSettings(courseId, approvals);
      setSettings(result);
      setDraft(Object.fromEntries(result.concepts.map(concept => [concept.concept_id, concept.labs])));
      setState("saved");
    } catch { setState("error"); }
  }
  return <Card className="space-y-4 p-5" data-testid="lab-approvals">
    <div className="flex items-start gap-3">
      <FlaskConical className="mt-1 size-5 text-primary" aria-hidden="true" />
      <div>
        <h3 className="font-semibold">{t("Interactive labs", "المختبرات التفاعلية")}</h3>
        <p className="text-sm text-muted-foreground">{t("Enable a lab only for the concepts it fits. Students see it in the teacher for that concept; it runs in their browser and never changes mastery.", "فعّل المختبر للمفاهيم المناسبة فقط. يظهر للطلاب داخل المدرّس لهذا المفهوم، ويعمل في متصفحهم ولا يغيّر مستوى الإتقان.")}</p>
      </div>
    </div>
    {settings.concepts.length === 0
      ? <p className="text-sm text-muted-foreground">{t("Publish the knowledge tree first.", "انشر شجرة المعرفة أولاً.")}</p>
      : <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th scope="col" className="p-2 text-start">{t("Concept", "المفهوم")}</th>{settings.labs.map(lab => <th key={lab.id} scope="col" className="p-2 text-center">{label(lab.title)}</th>)}</tr></thead>
          <tbody>{settings.concepts.map(concept => <tr key={concept.concept_id} className="border-t">
            <th scope="row" className="p-2 text-start font-normal">{label(concept.label)}</th>
            {settings.labs.map(lab => <td key={lab.id} className="p-2 text-center">
              <input type="checkbox" className="size-4 accent-primary" checked={(draft[concept.concept_id] ?? []).includes(lab.id)}
                aria-label={`${label(lab.title)} · ${label(concept.label)}`} onChange={() => toggle(concept.concept_id, lab.id)} />
            </td>)}
          </tr>)}</tbody>
        </table></div>}
    <div className="flex items-center gap-3">
      <Button onClick={() => void save()} disabled={state === "saving" || settings.concepts.length === 0}>{t("Save labs", "حفظ المختبرات")}</Button>
      {state === "saved" && <span role="status" className="text-sm text-muted-foreground">{t("Saved.", "تم الحفظ.")}</span>}
      {state === "error" && <span role="alert" className="text-sm">{t("Labs could not be saved.", "تعذّر حفظ المختبرات.")}</span>}
    </div>
  </Card>;
}
