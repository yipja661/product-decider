#!/usr/bin/env node
import path from "node:path";
import { getDb, countMemories } from "../memory/db.js";
import { importMemoriesFromMarkdownFile } from "../memory/markdown.js";

async function main(): Promise<void> {
  const fileArg = process.argv[2];
  if (!fileArg) {
    console.error("Usage: pnpm memory:import <path-to-memories.md>");
    process.exit(1);
  }

  getDb();
  const filePath = path.resolve(fileArg);
  const result = importMemoriesFromMarkdownFile(filePath);

  console.log(`Imported ${result.imported} memories from ${filePath}`);
  console.log(`  principles: ${result.kinds.principle}`);
  console.log(`  style:      ${result.kinds.style}`);
  console.log(`  opinions:   ${result.kinds.opinion}`);
  console.log(`  facts:      ${result.kinds.fact}`);
  console.log(`Total memories in DB: ${countMemories()}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
