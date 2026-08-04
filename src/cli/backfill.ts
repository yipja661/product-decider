#!/usr/bin/env node
import { getDb, countMemories } from "../memory/db.js";
import { runBackfill } from "../ingest/backfill.js";
import { config } from "../config.js";

async function main(): Promise<void> {
  getDb();

  const noExtract = process.argv.includes("--no-extract");
  const daysArg = process.argv.find((arg) => arg.startsWith("--days="));
  const days = daysArg ? Number(daysArg.split("=")[1]) : config.backfillDays;

  console.log(
    `Backfilling Slack messages for owner ${config.ownerUserId ?? "(unset)"} (last ${days} days)…`,
  );

  const result = await runBackfill({
    days,
    extract: !noExtract,
  });

  console.log(`Fetched matches: ${result.fetched}`);
  console.log(`Stored messages: ${result.stored}`);
  console.log(`Extracted memories: ${result.extracted}`);
  console.log(`Total memories in DB: ${countMemories()}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
