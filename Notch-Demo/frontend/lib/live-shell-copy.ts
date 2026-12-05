/** Live mode: the shared shell's demo labels describe the backend connection instead (EN, AR). */
export const liveShellCopy: Record<string, [string, string]> = {
  "Demo · Simulated": ["Live", "مباشر"],
  "All people and outcomes are fictional and simulated": ["Connected to the Notch backend", "متصل بخادم نوتش"],
  "Simulation mode": ["Live data", "بيانات مباشرة"],
  "Fictional students. Progress is simulated and stays in this browser.": ["Screens marked Simulated still use sample data.", "الشاشات المعلّمة بمحاكاة ما زالت تستخدم بيانات تجريبية."],
};

/** Wraps a shell text function so live mode shows the live labels. */
export function withLiveCopy(text: (value: string) => string, live: boolean, language: "en" | "ar") {
  return (value: string) => (live && liveShellCopy[value] ? liveShellCopy[value][language === "ar" ? 1 : 0] : text(value));
}
