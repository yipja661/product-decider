#!/usr/bin/env node
import { getDb, countMemories } from "../memory/db.js";
import { runBackfill } from "../ingest/backfill.js";
import { config } from "../config.js";

function parseChannelIds(argv: string[]): string[] | undefined {
  const eqArg = argv.find((arg) => arg.startsWith("--backfill-channel-ids="));
  if (eqArg) {
    return eqArg
      .slice("--backfill-channel-ids=".length)
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
  }

  const flagIndex = argv.indexOf("--backfill-channel-ids");
  if (flagIndex >= 0 && argv[flagIndex + 1] && !argv[flagIndex + 1].startsWith("--")) {
    return argv[flagIndex + 1]
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
  }

  return undefined;
}

async function main(): Promise<void> {
  getDb();

  const noExtract = process.argv.includes("--no-extract");
  const daysArg = process.argv.find((arg) => arg.startsWith("--days="));
  const days = daysArg ? Number(daysArg.split("=")[1]) : config.backfillDays;
  const channelIds = parseChannelIds(process.argv);

  const channelNote =
    channelIds && channelIds.length > 0
      ? ` in ${channelIds.join(", ")}`
      : config.backfillChannelIds.length > 0
        ? ` in ${config.backfillChannelIds.join(", ")}`
        : "";

  console.log(
    `Backfilling Slack messages for owner ${config.ownerUserId ?? "(unset)"} (last ${days} days${channelNote})…`,
  );

  const result = await runBackfill({
    days,
    channelIds,
    extract: !noExtract,
  });

  console.log(`Fetched matches: ${result.fetched}`);
  console.log(`New/updated messages: ${result.stored}`);
  console.log(`Already stored (skipped): ${result.skipped}`);
  console.log(`Extracted memories: ${result.extracted}`);
  console.log(`Total memories in DB: ${countMemories()}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
