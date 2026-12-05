import { test } from "node:test";
import assert from "node:assert/strict";
import { demoStorage } from "@/services/demo-storage";

test("live mode never reads or writes demo learning data, including existing keys", () => {
  const mode = process.env.NEXT_PUBLIC_API_MODE;
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  process.env.NEXT_PUBLIC_API_MODE = "live";
  Object.defineProperty(globalThis, "window", { configurable: true, get() { throw new Error("must not touch browser storage"); } });
  try {
    assert.equal(demoStorage.getItem("adaptlearn-demo"), null);
    demoStorage.setItem("notch-student-portal-v1", "private learning data");
    demoStorage.removeItem("adaptlearn-demo");
  } finally {
    if (mode === undefined) delete process.env.NEXT_PUBLIC_API_MODE; else process.env.NEXT_PUBLIC_API_MODE = mode;
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor); else Reflect.deleteProperty(globalThis, "window");
  }
});

test("demo mode retains existing browser persistence", () => {
  const mode = process.env.NEXT_PUBLIC_API_MODE;
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  delete process.env.NEXT_PUBLIC_API_MODE;
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "window", { configurable: true, value: { addEventListener() {}, localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  } } });
  try {
    demoStorage.setItem("demo", "saved");
    assert.equal(demoStorage.getItem("demo"), "saved");
    demoStorage.removeItem("demo");
    assert.equal(values.size, 0);
  } finally {
    if (mode === undefined) delete process.env.NEXT_PUBLIC_API_MODE; else process.env.NEXT_PUBLIC_API_MODE = mode;
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor); else Reflect.deleteProperty(globalThis, "window");
  }
});

test("shared, student, and instructor demo stores never hydrate or persist in live mode", async () => {
  const mode = process.env.NEXT_PUBLIC_API_MODE;
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const calls: string[] = [];
  process.env.NEXT_PUBLIC_API_MODE = "live";
  Object.defineProperty(globalThis, "window", { configurable: true, value: { addEventListener() {}, localStorage: {
    getItem: (key: string) => { calls.push(`read:${key}`); return null; },
    setItem: (key: string) => { calls.push(`write:${key}`); },
    removeItem: (key: string) => { calls.push(`remove:${key}`); },
  } } });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: window.localStorage });
  try {
    const { useDemo } = await import("@/store/demo");
    const { useStudentPortal } = await import("@/features/student/portal/store");
    const { useInstructorPortal } = await import("@/features/instructor/portal/store");
    const { useSettings } = await import("@/features/instructor/settings/store");
    await useDemo.persist.rehydrate();
    await useStudentPortal.persist.rehydrate();
    await useInstructorPortal.persist.rehydrate();
    await useSettings.persist.rehydrate();
    useDemo.getState().setCourse("C-PY", "student");
    useStudentPortal.getState().update("S-NOUR", { drafts: { demo: "private" } });
    useInstructorPortal.getState().reset();
    useSettings.setState({ saved: {} });
    assert.deepEqual(calls, []);
  } finally {
    if (mode === undefined) delete process.env.NEXT_PUBLIC_API_MODE; else process.env.NEXT_PUBLIC_API_MODE = mode;
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor); else Reflect.deleteProperty(globalThis, "window");
    if (storageDescriptor) Object.defineProperty(globalThis, "localStorage", storageDescriptor); else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
