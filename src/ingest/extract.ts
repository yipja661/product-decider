import { completeJson } from "../llm/claude.js";
import { markRawMessagesExtracted, upsertMemory } from "../memory/db.js";
import type { MemoryKind, RawMessage } from "../memory/types.js";

type ExtractedMemory = {
  kind: MemoryKind;
  content: string;
  confidence: number;
};

export async function extractOpinionsFromMessages(
  messages: RawMessage[],
  batchSize = 25,
): Promise<number> {
  let created = 0;
  const totalBatches = Math.max(1, Math.ceil(messages.length / batchSize));

  for (let i = 0; i < messages.length; i += batchSize) {
    const batch = messages.slice(i, i + batchSize);
    const batchNumber = Math.floor(i / batchSize) + 1;
    const messageEnd = Math.min(i + batch.length, messages.length);

    console.log(
      `Extracting batch ${batchNumber}/${totalBatches} (messages ${i + 1}–${messageEnd} of ${messages.length})…`,
    );

    const payload = batch
      .map(
        (message, index) =>
          `${index + 1}. channel=${message.channelId} ts=${message.ts} permalink=${message.permalink ?? "n/a"}\n${message.text}`,
      )
      .join("\n\n");

    const { parsed } = await completeJson<{ memories: ExtractedMemory[] }>({
      system: `You extract durable product opinions, principles, style cues, and facts about ONE person from their Slack messages.
Only keep statements that reveal how they decide, what they value, or how they communicate.
Ignore logistics, greetings, acknowledgements, and one-off status updates.
Return JSON: {"memories":[{"kind":"opinion|principle|style|fact","content":"...","confidence":0.0-1.0}]}
Write each memory as a concise third-person or direct principle/opinion statement about this person.`,
      user: `Extract memories from these messages written by the person:\n\n${payload}`,
      maxTokens: 2500,
    });

    let batchCreated = 0;
    for (const memory of parsed.memories ?? []) {
      if (!memory.content?.trim()) continue;
      const kind = normalizeKind(memory.kind);
      upsertMemory({
        source: "slack",
        kind,
        content: memory.content.trim(),
        context: summarizeContext(batch),
        confidence: clampConfidence(memory.confidence),
      });
      created += 1;
      batchCreated += 1;
    }

    // Mark the batch processed even if Claude returned no memories — avoid re-paying for empties.
    markRawMessagesExtracted(batch.map((message) => message.id));
    console.log(
      `  batch ${batchNumber}/${totalBatches} done — ${batchCreated} memories (${created} total so far)`,
    );
  }

  return created;
}

function normalizeKind(kind: string | undefined): MemoryKind {
  switch ((kind ?? "").toLowerCase()) {
    case "principle":
      return "principle";
    case "style":
      return "style";
    case "fact":
      return "fact";
    default:
      return "opinion";
  }
}

function clampConfidence(value: number | undefined): number {
  if (typeof value !== "number" || Number.isNaN(value)) return 0.6;
  return Math.min(1, Math.max(0.1, value));
}

function summarizeContext(batch: RawMessage[]): string {
  const withLinks = batch.filter((message) => message.permalink).slice(0, 3);
  if (withLinks.length === 0) {
    return `derived from ${batch.length} slack messages`;
  }
  return `derived from slack: ${withLinks.map((message) => message.permalink).join(", ")}`;
}
