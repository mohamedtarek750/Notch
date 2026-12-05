import { OpenAIGateway } from "./openai";
import { GeminiGateway, SourceError, type ModelGateway, type ModelRequest } from "./reference";

/**
 * The one model interface of the engine: the reference `ModelGateway`. Every job handler gets a
 * `ModelClient`; LLM_PROVIDER chooses the adapter (D30): `gemini` (default, the reference
 * GeminiGateway), `openai`, or `fake` (deterministic stub for tests, never a provider call).
 */
export type ModelClient = ModelGateway;

export function createModelClient(provider = process.env.LLM_PROVIDER || "gemini"): ModelClient {
  if (provider === "gemini") return new GeminiGateway();
  if (provider === "openai") return new OpenAIGateway();
  if (provider === "fake") return new FakeModel();
  throw new Error("LLM_PROVIDER must be gemini, openai or fake");
}

/**
 * Some reference functions build their own `new GeminiGateway()` (drainCourse -> extractStep has
 * no gateway parameter). When the configured client is not Gemini, route those through it too,
 * so the engine has exactly one model client and a fake run makes no provider call.
 */
export function useEverywhere(client: ModelClient): void {
  if (client instanceof GeminiGateway) return;
  const proto = GeminiGateway.prototype as unknown as Record<string, unknown>;
  for (const name of ["generate", "embed", "transcribe", "transcribeImages"]) {
    const method = (client as unknown as Record<string, unknown>)[name];
    proto[name] = typeof method === "function" ? method.bind(client) : undefined;
  }
}

/**
 * Deterministic stand-in for tests and local runs. NOT Gemini: it answers from the request shape
 * only, like the reference test replay models. Any other request fails as an unconfigured provider.
 */
export class FakeModel implements ModelClient {
  readonly modelId = "fake-model-not-gemini";
  async generate(request: ModelRequest): Promise<{ value: unknown; tokens: number }> {
    const payload = request.payload as { evidence?: { id: string }[]; lectureConcepts?: unknown[] };
    const confidence = request.payload as { concepts?: { id: string }[] };
    if (request.operation === "propose" && Array.isArray(confidence?.concepts))
      return { tokens: 25, value: { scores: confidence.concepts.map(c => ({ id: c.id, score: 90 })) } };
    if (request.operation === "propose" && payload?.evidence?.length) {
      const first = payload.evidence[0].id;
      return {
        tokens: 50,
        value: {
          concepts: [
            { key: "k1", label: { ar: `مفهوم ${first}`, en: `Concept ${first}` }, aliases: [], evidenceIds: [first] },
            // Cites nothing that was supplied: the reference drops it (reason uncited_concept).
            { key: "k2", label: { ar: "بلا دليل", en: "Uncited" }, aliases: [], evidenceIds: ["not-supplied"] },
          ],
        },
      };
    }
    if (request.operation === "propose" && Array.isArray(payload?.lectureConcepts))
      return { tokens: 50, value: { foundations: [], edges: [] } };
    const p = request.payload as any;
    if (request.operation === "tutor" && p?.authorizedEvidence?.length)
      return {
        tokens: 30,
        value: { disposition: "answered", answer: "Fake answer from the cited passage.", evidenceIds: [p.authorizedEvidence[0].id], calculations: [] },
      };
    if (request.operation === "generate" && Array.isArray(p?.plan) && p?.evidence?.length) {
      const text = (en: string) => ({ ar: `نص ${en}`, en });
      return {
        tokens: 80,
        value: {
          items: p.plan.map((entry: { kind: string; difficulty: string }) => ({
            kind: entry.kind,
            difficulty: entry.difficulty,
            stem: text("Which statement is supported by the passage?"),
            ...(entry.kind === "critique" ? { steps: [text("First step"), text("Second step")] } : {}),
            options: entry.kind === "open" ? [] : [{ id: "a", label: text("Supported") }, { id: "b", label: text("Unsupported") }],
            key: entry.kind === "open" ? "moderation" : "a",
            feedback: text("See the cited passage."),
            rubric: text("Matches the passage."),
            hints: [],
            evidenceIds: [p.evidence[0].id],
          })),
        },
      };
    }
    throw new SourceError("provider_unconfigured", 503);
  }

  async transcribe(_pdf: Uint8Array, pages: number[]) {
    return { tokens: 40, pages: pages.map((page) => ({ page, text: `Fake transcription of page ${page}; not read from the image.` })) };
  }
}

/** Wrap a client for one job so the job can report the tokens its model calls used. */
export function counting(client: ModelClient): { model: ModelClient; used: () => number } {
  let tokens = 0;
  const add = <T extends { tokens: number }>(r: T) => ((tokens += r.tokens), r);
  const model: ModelClient = {
    modelId: client.modelId,
    embeddingModelId: client.embeddingModelId,
    generate: async (input) => add(await client.generate(input)),
    ...(client.embed ? { embed: client.embed.bind(client) } : {}),
    ...(client.transcribe ? { transcribe: async (pdf, pages) => add(await client.transcribe!(pdf, pages)) } : {}),
    ...(client.transcribeImages ? { transcribeImages: async (images) => add(await client.transcribeImages!(images)) } : {}),
  };
  return { model, used: () => tokens };
}
