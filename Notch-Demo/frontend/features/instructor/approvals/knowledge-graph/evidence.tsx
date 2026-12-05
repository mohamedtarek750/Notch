import { ExternalLink, FileText } from "lucide-react";
import { materialSourceUrl } from "@/features/instructor/materials/page-review-navigation";
import { ReviewStatus } from "@/features/instructor/materials/pdf-page-review";
import type { Material, MaterialPage } from "@/services/api-types";
import type { Lang } from "./model";
import type { T } from "./copy";

type EvidencePage = Pick<Material, "title" | "role" | "lecture_number"> & {
  page: MaterialPage;
  url?: string;
};

export type EvidencePages = ReadonlyMap<string, EvidencePage> | "loading" | "unavailable";

export function indexEvidencePages(courseId: string, materials: Material[]): ReadonlyMap<string, EvidencePage> {
  const pages = new Map<string, EvidencePage>();
  for (const material of materials) {
    for (const page of material.pages ?? []) {
      if (pages.get(page.id)?.url) continue;
      pages.set(page.id, {
        title: material.title,
        role: material.role,
        lecture_number: material.lecture_number,
        page,
        url: material.source?.available ? `${materialSourceUrl(courseId, material.id)}#page=${page.page}` : undefined,
      });
    }
  }
  return pages;
}

export function EvidenceCitations({ ids, pages, lang, t }: { ids: string[]; pages: EvidencePages; lang: Lang; t: T }) {
  const unique = [...new Set(ids)];
  const number = new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en");
  return (
    <section className="space-y-2">
      <h4 className="text-xs font-semibold text-muted-foreground">{t("citations")}</h4>
      {!unique.length ? <p className="text-sm text-muted-foreground">{t("noCitations")}</p>
        : pages === "loading" ? <p role="status" className="text-sm text-muted-foreground">{t("loadingCitations")}</p>
          : <>
            {pages === "unavailable" ? <p className="text-sm text-muted-foreground">{t("citationLoadError")}</p> : null}
            <ul className="space-y-2" role="list">
              {unique.map(id => {
                const source = pages === "unavailable" ? undefined : pages.get(id);
                if (!source) return (
                  <li key={id} className="rounded-lg border px-2.5 py-2 text-xs text-muted-foreground">
                    {t("unresolvedCitation")}
                    <bdi className="mt-1 block wrap-anywhere font-mono">{id}</bdi>
                  </li>
                );
                const kind = source.role === "umbrella" ? t("sourceReference") : t("sourceLecture");
                return (
                  <li key={id} className="space-y-2 rounded-lg border px-2.5 py-2">
                    <div className="flex items-start gap-2">
                      <FileText className="mt-0.5 size-4 shrink-0 text-ai" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">{kind}{source.lecture_number != null ? ` ${number.format(source.lecture_number)}` : ""}</p>
                        <p dir="auto" className="wrap-break-word text-sm font-medium">{source.title}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span>{t("sourcePage")} {number.format(source.page.page)}</span>
                      <ReviewStatus status={source.page.status} />
                    </div>
                    {source.url ? (
                      <a href={source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded text-xs font-medium text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring">
                        {t("openSourcePdf")}<ExternalLink className="size-3.5" aria-hidden="true" />
                      </a>
                    ) : <p className="text-xs text-muted-foreground">{t("sourcePdfUnavailable")}</p>}
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-muted-foreground">{t("sourceNoExcerpt")}</p>
          </>}
    </section>
  );
}
