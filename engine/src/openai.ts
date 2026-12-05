import { GeminiGateway, SourceError, providerError, type ModelGateway, type ModelRequest } from "./reference";

const ENDPOINT = "https://api.openai.com/v1/chat/completions";

/**
 * D30 `openai` adapter of the one model interface. Same contract as the reference
 * GeminiGateway: JSON answer matching `schema`, tokens from usage, provider failures mapped by
 * the reference `providerError`. Embeddings stay on Gemini and are offered only when Gemini is
 * configured (D30: disabled, never switched). No page transcription on this provider.
 * Variables: OPENAI_API_KEY, OPENAI_MODEL, OPENAI_QUESTION_MODEL (question drafting).
 */
export class OpenAIGateway implements ModelGateway {
  readonly modelId = process.env.OPENAI_MODEL || "";
  readonly questionModelId = process.env.OPENAI_QUESTION_MODEL || this.modelId;
  readonly embeddingModelId?: string;
  readonly embed?: ModelGateway["embed"];

  constructor() {
    if (process.env.GEMINI_API_KEY) {
      const gemini = new GeminiGateway();
      this.embeddingModelId = gemini.embeddingModelId;
      this.embed = gemini.embed.bind(gemini);
    }
  }

  async generate(input: ModelRequest): Promise<{ value: unknown; tokens: number }> {
    const model = input.operation === "generate" ? this.questionModelId : this.modelId;
    if (!process.env.OPENAI_API_KEY || !model) throw new SourceError("provider_unconfigured", 503);
    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: "POST",
        headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: input.system },
            { role: "user", content: JSON.stringify(input.payload) },
          ],
          response_format: { type: "json_schema", json_schema: { name: "result", schema: input.schema, strict: false } },
          ...(input.operation === "propose" ? { temperature: 0, seed: 351 } : { temperature: 0.1 }),
        }),
        signal: AbortSignal.timeout(input.thorough ? 150000 : input.operation === "generate" ? 110000 : 45000),
      });
    } catch (error) {
      throw providerError(error);
    }
    if (!response.ok) throw providerError({ status: response.status, message: `openai ${response.status}` });
    const body = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { total_tokens?: number };
    };
    let value: unknown;
    try {
      value = JSON.parse(body.choices?.[0]?.message?.content || "null");
    } catch {
      throw new SourceError("invalid_output", 502);
    }
    return { value, tokens: body.usage?.total_tokens || 0 };
  }
}
