// The engine runs the reference modules in place (reference/tilwa/src/server, never copied).
// Their bare imports ("zod", "pg", ...) would resolve from reference/tilwa/node_modules, which
// does not exist; resolve them from the engine package instead. Relative imports are untouched.
const engineRoot = new URL("../../", import.meta.url).href;
const referenceRoot = new URL("../../../reference/tilwa/", import.meta.url).href;
const bare = /^(?![./]|node:|file:|data:)/;

export async function resolve(specifier, context, nextResolve) {
  if (context.parentURL?.startsWith(referenceRoot) && bare.test(specifier))
    return nextResolve(specifier, { ...context, parentURL: engineRoot + "package.json" });
  return nextResolve(specifier, context);
}
