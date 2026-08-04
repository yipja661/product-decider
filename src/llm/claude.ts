import Anthropic from "@anthropic-ai/sdk";
import { config, requireConfig } from "../config.js";

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (client) return client;
  const { anthropicApiKey } = requireConfig(["anthropicApiKey"]);
  client = new Anthropic({ apiKey: anthropicApiKey });
  return client;
}

export async function completeJson<T>(params: {
  system: string;
  user: string;
  maxTokens?: number;
}): Promise<{ text: string; parsed: T }> {
  const response = await getClient().messages.create({
    model: config.anthropicModel,
    max_tokens: params.maxTokens ?? 2048,
    system: params.system,
    messages: [{ role: "user", content: params.user }],
  });

  const text = response.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();

  const jsonText = extractJson(text);
  return { text, parsed: JSON.parse(jsonText) as T };
}

export async function completeText(params: {
  system: string;
  user: string;
  maxTokens?: number;
}): Promise<string> {
  const response = await getClient().messages.create({
    model: config.anthropicModel,
    max_tokens: params.maxTokens ?? 2048,
    system: params.system,
    messages: [{ role: "user", content: params.user }],
  });

  return response.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();
}

function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) return text.slice(start, end + 1);

  const arrayStart = text.indexOf("[");
  const arrayEnd = text.lastIndexOf("]");
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    return text.slice(arrayStart, arrayEnd + 1);
  }

  throw new Error(`Model response was not valid JSON:\n${text}`);
}
