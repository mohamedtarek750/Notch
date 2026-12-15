/** Function names written as words in plain expressions; any other word means the text is not a formula. */
const WORDS = new Set(["sin", "cos", "tan", "log", "ln", "exp", "max", "min", "sum", "argmax", "argmin", "lim", "det"]);

/**
 * The TeX for an expression, or null when it should stay plain text. Teaching expressions are display-only strings
 * such as "f(10) = 20"; a string with a backslash is already TeX. Words other than function names (for example
 * "price = 50 * size") stay plain, because math mode would join them into one italic run.
 */
export function mathSource(expression: string): string | null {
  const value = expression.trim();
  if (!value || value.length > 300 || /[#$&~\u0590-\u08ff]/.test(value)) return null;
  if (value.includes("\\")) return value;
  let words = true;
  const tex = value.replace(/[A-Za-z]{2,}/g, word => {
    if (WORDS.has(word)) return `\\${word === "argmax" || word === "argmin" ? `operatorname{${word}}` : word}`;
    words = false;
    return word;
  });
  if (!words) return null;
  return tex.replace(/<=/g, "\\le ").replace(/>=/g, "\\ge ").replace(/!=/g, "\\ne ").replace(/->/g, "\\to ").replace(/\*/g, "\\cdot ").replace(/%/g, "\\%");
}
