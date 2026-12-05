"use client";

import { useState } from "react";
import { AlertTriangle, ArrowRight, ArrowUpRight, BellRing, BookOpen, Check, CheckCircle2, ClipboardCheck, GraduationCap, MessageCircle, Sparkles, Users } from "lucide-react";
import type { LandingCopy } from "../copy";
import { band, caseload, classAverage, classDistribution, conceptName, courseMastery, fmt, pct, PREREQUISITE_READY, PY_CONCEPTS, student, studentCount, type Lang, type Tone } from "../data";
import { Spark } from "./brand";

type Role = "student" | "instructor" | "advisor";
const ROLES: Role[] = ["student", "instructor", "advisor"];
const ICONS = { student: GraduationCap, instructor: BookOpen, advisor: Users };
const BAND_RANGES: Record<Tone, { en: string; ar: string }> = {
  danger: { en: "<40", ar: "<٤٠" },
  warning: { en: "40–69", ar: "٤٠–٦٩" },
  progress: { en: "70–84", ar: "٧٠–٨٤" },
  success: { en: "85+", ar: "+٨٥" },
};
const namesAr: Record<string, string> = { Nour: "نور", Ahmed: "أحمد", Salma: "سلمى", Youssef: "يوسف", Mariam: "مريم", Laila: "ليلى", Omar: "عمر", Farah: "فرح", Karim: "كريم", Hana: "هنا" };

export function Roles({ copy, lang }: { copy: LandingCopy; lang: Lang }) {
  const r = copy.roles;
  const [role, setRole] = useState<Role>("student");
  const content = r[role];

  const onKey = (event: React.KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const dir = lang === "ar" ? -step : step;
    const next = ROLES[(ROLES.indexOf(role) + dir + ROLES.length) % ROLES.length];
    setRole(next);
    document.getElementById(`role-tab-${next}`)?.focus();
  };

  return (
    <section className="nl-section nl-roles" id="roles" aria-labelledby="roles-title">
      <div className="nl-shell">
        <header className="nl-head nl-head--center" data-reveal>
          <p className="nl-eyebrow">{r.eyebrow}</p>
          <h2 id="roles-title" className="nl-h2">{r.title}</h2>
        </header>

        <div className="nl-tabs" role="tablist" aria-label={r.tabsLabel} onKeyDown={onKey} data-reveal>
          {ROLES.map((item, index) => {
            const Icon = ICONS[item];
            return (
              <button key={item} id={`role-tab-${item}`} type="button" role="tab" aria-selected={role === item} aria-controls="role-panel" tabIndex={role === item ? 0 : -1} onClick={() => setRole(item)} className="nl-tabs__tab">
                <Icon size={16} aria-hidden="true" />{r.tabs[index]}
              </button>
            );
          })}
          <span className="nl-tabs__glider" style={{ "--i": ROLES.indexOf(role) } as React.CSSProperties} aria-hidden="true" />
        </div>

        <div className="nl-roles__panel" id="role-panel" role="tabpanel" aria-labelledby={`role-tab-${role}`} key={role}>
          <div className="nl-roles__copy">
            <h3 className="nl-h3">{content.title}</h3>
            <p className="nl-lead">{content.body}</p>
            <ul className="nl-checks">
              {content.points.map((point, index) => <li key={point} style={{ "--d": `${120 + index * 60}ms` } as React.CSSProperties}><Check size={15} aria-hidden="true" />{point}</li>)}
            </ul>
            <a className="nl-link" href="/demo">{r.open}<ArrowUpRight size={16} aria-hidden="true" /></a>
          </div>
          <div className="nl-roles__device">
            {role === "student" && <StudentPhone copy={copy} lang={lang} />}
            {role === "instructor" && <InstructorLaptop copy={copy} lang={lang} />}
            {role === "advisor" && <AdvisorBrowser copy={copy} lang={lang} />}
            <p className="nl-sample">{r.sample}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Ring({ value, tone }: { value: number; tone: Tone }) {
  const c = 2 * Math.PI * 26;
  return (
    <svg className={`nl-ring nl-tone-${tone}`} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="26" className="nl-ring__track" />
      <circle cx="32" cy="32" r="26" className="nl-ring__value" strokeDasharray={c} style={{ "--off": c * (1 - value / 100) } as React.CSSProperties} />
    </svg>
  );
}

function StudentPhone({ copy, lang }: { copy: LandingCopy; lang: Lang }) {
  const u = copy.ui;
  const nour = student("S-NOUR");
  const python = courseMastery("S-NOUR", "C-PY");
  const ready = PY_CONCEPTS.filter((concept) => (nour.mastery[concept.id] ?? 0) >= PREREQUISITE_READY).length;
  return (
    <div className="nl-phone nl-phone--sm">
      <div className="nl-phone__screen nl-sapp">
        <div className="nl-phone__island" aria-hidden="true" />
        <div className="nl-phone__status" aria-hidden="true"><span>9:41</span><span className="nl-phone__icons"><i /><i /><i /></span></div>
        <div className="nl-sapp__hello"><div><small>{u.goodEvening}</small><strong>{lang === "ar" ? "نور" : "Nour"}</strong></div><span className="nl-avatar">{lang === "ar" ? "ن" : "N"}</span></div>
        <div className="nl-sapp__next">
          <small><Sparkles size={12} aria-hidden="true" />{u.nextStep}</small>
          <strong>{u.review}: {conceptName("PY-STACK", lang)}</strong>
          <span>{lang === "ar" ? "قبل الاستدعاء الذاتي" : "Before Recursion"} · {pct(nour.mastery["PY-STACK"], lang)}</span>
          <span className="nl-sapp__go"><ArrowRight size={14} className="nl-flip" aria-hidden="true" /></span>
        </div>
        <div className="nl-sapp__stats">
          <div><Ring value={python} tone={band(python).tone} /><span><strong>{pct(python, lang)}</strong><small>{u.pythonProgress}</small></span></div>
          <div><span className="nl-sapp__big">{fmt(ready, lang)}<small>/{fmt(PY_CONCEPTS.length, lang)}</small></span><small>{u.readyConcepts}</small></div>
        </div>
        <div className="nl-sapp__list">
          <p>{u.today}</p>
          <div><ClipboardCheck size={15} aria-hidden="true" /><span>{u.dailyReview}</span></div>
          <div><MessageCircle size={15} aria-hidden="true" /><span>{u.askTutor}</span></div>
          <div><GraduationCap size={15} aria-hidden="true" /><span>{u.examReady}</span><b className={`nl-badge nl-tone-${band(nour.mastery["PY-REC"]).tone}`}>{conceptName("PY-REC", lang)}</b></div>
        </div>
        <div className="nl-phone__home" aria-hidden="true" />
      </div>
    </div>
  );
}

function InstructorLaptop({ copy, lang }: { copy: LandingCopy; lang: Lang }) {
  const u = copy.ui;
  const [concept, setConcept] = useState("PY-STACK");
  const dist = classDistribution(concept);
  const avg = classAverage(concept);
  const tones: Tone[] = ["danger", "warning", "progress", "success"];
  const risk = caseload().filter((row) => row.python < 40).sort((a, b) => a.python - b.python);
  return (
    <div className="nl-laptop">
      <div className="nl-laptop__lid">
        <div className="nl-laptop__screen nl-iapp">
          <aside className="nl-iapp__side" aria-hidden="true"><Spark className="nl-iapp__mark" /><i className="is-on" /><i /><i /><i /></aside>
          <div className="nl-iapp__main">
            <div className="nl-iapp__top"><div><small>{u.weekly}</small><strong>{copy.tutor.course}</strong></div><span className="nl-chip">{fmt(studentCount, lang)} {u.students}</span></div>
            <div className="nl-iapp__grid">
              <div className="nl-card nl-iapp__dist">
                <div className="nl-iapp__card-head">
                  <span>{u.distribution}</span>
                  <div className="nl-seg" role="group" aria-label={u.concept}>
                    {["PY-LOOP", "PY-STACK", "PY-REC"].map((id) => <button key={id} type="button" aria-pressed={concept === id} onClick={() => setConcept(id)}>{conceptName(id, lang)}</button>)}
                  </div>
                </div>
                <div className="nl-bars">
                  {tones.map((tone) => (
                    <div key={tone} className={`nl-bars__col nl-tone-${tone}`}>
                      <span className="nl-bars__n">{fmt(dist[tone], lang)}</span>
                      <span className="nl-bars__track"><i style={{ height: `${(dist[tone] / studentCount) * 100}%` }} /></span>
                      <small className="nl-bars__label">{BAND_RANGES[tone][lang]}</small>
                    </div>
                  ))}
                </div>
                <p className="nl-iapp__avg">{u.classAvg} <strong>{pct(avg, lang)}</strong></p>
              </div>
              <div className="nl-card nl-iapp__risk">
                <div className="nl-iapp__card-head"><span>{u.atRisk}</span><AlertTriangle size={14} aria-hidden="true" /></div>
                <ul>
                  {risk.map((row) => (
                    <li key={row.id}><span className="nl-avatar nl-avatar--sm">{(lang === "ar" ? namesAr[row.name] : row.name).slice(0, 1)}</span><span><strong>{lang === "ar" ? namesAr[row.name] : row.name}</strong><small>{u.lastActive}: {fmt(row.lastActiveDays, lang)} {row.lastActiveDays === 1 ? u.day : u.days}</small></span><b className={`nl-badge nl-tone-${band(row.python).tone}`}>{pct(row.python, lang)}</b></li>
                  ))}
                </ul>
              </div>
              <div className="nl-card nl-iapp__approve">
                <CheckCircle2 size={16} aria-hidden="true" />
                <span><strong>{u.approvals}</strong><small>{fmt(3, lang)} {u.approvalsBody}</small></span>
                <span className="nl-chip nl-chip--action">{u.approve}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="nl-laptop__base" aria-hidden="true"><i /></div>
    </div>
  );
}

function AdvisorBrowser({ copy, lang }: { copy: LandingCopy; lang: Lang }) {
  const u = copy.ui;
  const rows = caseload().sort((a, b) => b.reasons.length - a.reasons.length || a.python - b.python);
  const flagged = rows.filter((row) => row.reasons.includes("inactive") || row.reasons.length >= 2);
  const [open, setOpen] = useState(flagged[0]?.id ?? rows[0].id);
  const [nudged, setNudged] = useState<string[]>([]);
  const focus = rows.find((row) => row.id === open) ?? rows[0];
  const label = (name: string) => (lang === "ar" ? namesAr[name] : name);
  return (
    <div className="nl-browser">
      <div className="nl-window__bar"><span className="nl-window__dots" aria-hidden="true"><i /><i /><i /></span><span className="nl-window__title">{u.caseload}</span></div>
      <div className="nl-aapp">
        <div className="nl-aapp__table">
          <div className="nl-aapp__summary"><strong>{fmt(rows.length, lang)} {u.students}</strong><span className="nl-badge nl-tone-danger">{fmt(flagged.length, lang)} {u.flagged}</span></div>
          <div className="nl-aapp__row nl-aapp__row--head" aria-hidden="true"><span>{u.name}</span><span>{u.python}</span><span>{u.mathShort}</span><span>{u.status}</span></div>
          {rows.slice(0, 6).map((row) => {
            const isFlag = flagged.some((item) => item.id === row.id);
            return (
              <button key={row.id} type="button" className={`nl-aapp__row ${open === row.id ? "is-open" : ""}`} onClick={() => setOpen(row.id)} aria-pressed={open === row.id} aria-label={`${label(row.name)}: ${u.python} ${pct(row.python, lang)}, ${u.math} ${pct(row.math, lang)}`}>
                <span className="nl-aapp__name"><span className="nl-avatar nl-avatar--sm">{label(row.name).slice(0, 1)}</span>{label(row.name)}</span>
                <span><b className={`nl-num nl-tone-${band(row.python).tone}`}>{pct(row.python, lang)}</b></span>
                <span><b className={`nl-num nl-tone-${band(row.math).tone}`}>{pct(row.math, lang)}</b></span>
                <span>{isFlag ? <span className="nl-badge nl-tone-danger"><AlertTriangle size={11} aria-hidden="true" />{u.warningShort}</span> : row.reasons.length ? <span className="nl-badge nl-tone-warning">{u.watch}</span> : <span className="nl-badge nl-tone-success">{u.onTrack}</span>}</span>
              </button>
            );
          })}
        </div>
        <div className="nl-aapp__detail" aria-live="polite" key={focus.id}>
          <div className="nl-aapp__who"><span className="nl-avatar">{label(focus.name).slice(0, 1)}</span><div><strong>{label(focus.name)}</strong><small>{u.lastActive}: {fmt(focus.lastActiveDays, lang)} {focus.lastActiveDays === 1 ? u.day : u.days}</small></div></div>
          <p className="nl-label">{u.why}</p>
          {focus.reasons.length ? (
            <ul className="nl-aapp__reasons">
              {focus.reasons.map((reason) => <li key={reason}><AlertTriangle size={13} aria-hidden="true" />{u.reasons[reason]}{reason === "inactive" ? ` · ${fmt(focus.lastActiveDays, lang)} ${u.days}` : reason === "python" ? ` · ${pct(focus.python, lang)}` : ` · ${pct(focus.math, lang)}`}</li>)}
            </ul>
          ) : <p className="nl-aapp__ok"><CheckCircle2 size={14} aria-hidden="true" />{u.onTrack}</p>}
          <div className="nl-aapp__courses">
            <div><small>{u.python}</small><span className="nl-meter"><i style={{ width: `${focus.python}%` }} /><b style={{ insetInlineStart: "70%" }} /></span></div>
            <div><small>{u.math}</small><span className="nl-meter"><i style={{ width: `${focus.math}%` }} /><b style={{ insetInlineStart: "70%" }} /></span></div>
          </div>
          <button type="button" className={`nl-btn nl-btn--primary nl-btn--sm ${nudged.includes(focus.id) ? "is-done" : ""}`} onClick={() => setNudged((list) => (list.includes(focus.id) ? list : [...list, focus.id]))} disabled={!focus.reasons.length}>
            {nudged.includes(focus.id) ? <><Check size={14} aria-hidden="true" />{u.nudged}</> : <><BellRing size={14} aria-hidden="true" />{u.nudge}</>}
          </button>
        </div>
      </div>
    </div>
  );
}
