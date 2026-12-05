/** The language the tutor should answer in: the language the student wrote the question in, whatever the
 * interface language is. Arabic and Latin letters are counted; a tie (digits or symbols only) keeps the fallback. */
export function questionLocale(question: string, fallback: "en" | "ar"): "en" | "ar" {
  const arabic = question.match(/[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/g)?.length ?? 0;
  const latin = question.match(/[A-Za-z]/g)?.length ?? 0;
  if (arabic > latin) return "ar";
  if (latin > arabic) return "en";
  return fallback;
}
