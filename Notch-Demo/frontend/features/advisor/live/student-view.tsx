"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/services/api-client";
import type { AdvisorStudentView } from "@/services/api-types";
import { CourseTermTag } from "@/components/layout/academic-term";
import { useAdvisorLocale } from "@advisor/components/advisor-layout";
import { ApiFeedback, useLiveSession } from "@/features/student/live/workspace";
export function LiveStudentView() {
  const id = useSearchParams().get("student");
  return id ? <Student key={id} id={id} /> : <p>Choose a student from the <Link className="underline" href="/advisor/ad2">caseload</Link>.</p>;
}
function Student({ id }: { id: string }) {
  const { t, text } = useLiveSession();
  const { lang: language } = useAdvisorLocale();
  const [student, setStudent] = useState<AdvisorStudentView | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { let active = true; api.advisorStudent(id).then(v => { if (active) setStudent(v); }).catch(e => { if (active) setError(e); }); return () => { active = false; }; }, [id]);
  return <div className="space-y-5"><Link className="underline" href="/advisor/ad2">Caseload</Link><ApiFeedback error={error} t={t} />{student ? <><h1 className="text-3xl font-semibold">{text(student.name)}</h1><p>Risk: {student.risk}</p><ul>{student.reasons.map((r, i) => <li key={i}>{r.kind}{r.label ? ` ? ${text(r.label)}` : ""}{r.value !== undefined ? ` ? ${r.value}` : ""}</li>)}</ul><h2 className="text-xl font-semibold">Courses</h2>{student.courses.map(c => <section key={c.course_id}><h3 className="flex flex-wrap items-center gap-2 font-semibold">{c.course_id}<CourseTermTag term={c.term} language={language} /></h3>{c.readiness !== undefined && <p>Readiness: {Math.round(c.readiness * 100)}%</p>}<ul>{c.objectives?.map(o => <li key={o.objective_id}>{o.label ? text(o.label) : o.objective_id} ? {o.status}{o.p_mastery !== undefined ? ` ? ${Math.round(o.p_mastery * 100)}%` : ""}</li>)}</ul></section>)}<h2 className="text-xl font-semibold">Notes</h2><ul>{student.notes.map(n => <li key={n.note_id}>{n.course_id} ? {n.body}</li>)}</ul></> : !error && <p role="status">Loading student?</p>}</div>;
}
