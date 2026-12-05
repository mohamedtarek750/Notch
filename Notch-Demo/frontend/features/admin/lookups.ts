"use client";
/** Option lists for pickers and filters, loaded from the same admin endpoints as the pages. */
import { useEffect, useState } from "react";
import { adminApi, type CatalogTree, type CourseRow, type CurriculumList, type Person, type PersonRole, type Term } from "./api";

type Cache = { catalog?: Promise<CatalogTree>; courses?: Promise<CourseRow[]>; terms?: Promise<Term[]>; curricula?: Promise<CurriculumList>; people: Partial<Record<PersonRole, Promise<Person[]>>> };
let cache: Cache = { people: {} };

/** Forget cached lists after a write so pickers show the new rows. */
export function invalidateLookups() { cache = { people: {} }; }

async function allPages<T>(load: (page: number) => Promise<{ items: T[]; total: number }>) {
  const out: T[] = [];
  for (let page = 1; ; page += 1) {
    const chunk = await load(page);
    out.push(...chunk.items);
    if (out.length >= chunk.total || !chunk.items.length) return out;
  }
}

const loaders = {
  catalog: () => (cache.catalog ??= adminApi.catalog()),
  courses: () => (cache.courses ??= allPages(page => adminApi.courses({ page, page_size: 200, sort: "code" }))),
  terms: () => (cache.terms ??= adminApi.terms()),
  curricula: () => (cache.curricula ??= adminApi.curricula()),
  people: (role: PersonRole) => (cache.people[role] ??= allPages(page => adminApi.people(role, { page, page_size: 200 }))),
};

function useLoaded<T>(load: () => Promise<T>, enabled = true): T | null {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    load().then(result => { if (active) setValue(result); }).catch(() => { if (active) setValue(null); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
  return value;
}

export const useCatalog = (enabled = true) => useLoaded(loaders.catalog, enabled);
export const useCourseOptions = (enabled = true) => useLoaded(loaders.courses, enabled);
export const useTerms = (enabled = true) => useLoaded(loaders.terms, enabled);
export const useCurricula = (enabled = true) => useLoaded(loaders.curricula, enabled);
export const usePeopleOptions = (role: PersonRole, enabled = true) => useLoaded(() => loaders.people(role), enabled);
