import fs from "node:fs";
import type { MemoryKind } from "./types.js";
import { upsertMemory } from "./db.js";

const HEADING_KIND: Record<string, MemoryKind> = {
  principle: "principle",
  principles: "principle",
  "product principles": "principle",
  style: "style",
  "writing style": "style",
  opinion: "opinion",
  opinions: "opinion",
  fact: "fact",
  facts: "fact",
};

function kindFromHeading(heading: string): MemoryKind {
  const key = heading.trim().toLowerCase().replace(/^#+/, "").trim();
  return HEADING_KIND[key] ?? "opinion";
}

export type ParsedMemory = {
  kind: MemoryKind;
  content: string;
};

export function parseMemoriesMarkdown(markdown: string): ParsedMemory[] {
  const lines = markdown.split(/\r?\n/);
  let currentKind: MemoryKind = "opinion";
  const items: ParsedMemory[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("#")) {
      currentKind = kindFromHeading(line);
      continue;
    }

    const bullet = line.match(/^[-*+]\s+(.+)$/) ?? line.match(/^\d+\.\s+(.+)$/);
    if (bullet) {
      const content = bullet[1].trim();
      if (content) items.push({ kind: currentKind, content });
      continue;
    }

    // Non-heading paragraph lines become memories under the current section.
    if (!line.startsWith("```")) {
      items.push({ kind: currentKind, content: line });
    }
  }

  return items;
}

export function importMemoriesFromMarkdownFile(filePath: string): {
  imported: number;
  kinds: Record<MemoryKind, number>;
} {
  const markdown = fs.readFileSync(filePath, "utf8");
  const parsed = parseMemoriesMarkdown(markdown);
  const kinds: Record<MemoryKind, number> = {
    opinion: 0,
    principle: 0,
    style: 0,
    fact: 0,
  };

  for (const item of parsed) {
    upsertMemory({
      source: "markdown",
      kind: item.kind,
      content: item.content,
      context: `imported from ${filePath}`,
      confidence: 0.9,
    });
    kinds[item.kind] += 1;
  }

  return { imported: parsed.length, kinds };
}
