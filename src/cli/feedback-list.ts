#!/usr/bin/env node
import { getDb, listFeedbackEvents } from "../memory/db.js";
import { config } from "../config.js";

function stripBotMention(text: string): string {
  return text.replace(/<@[A-Z0-9]+>/g, "").trim();
}

async function main(): Promise<void> {
  getDb();
  const events = listFeedbackEvents();

  if (events.length === 0) {
    console.log(`No feedback_events in ${config.databasePath}`);
    console.log(
      "Jean stores owner @mentions from quiet-channel decision threads here.",
    );
    process.exit(0);
  }

  console.log(
    `${events.length} feedback event(s) in ${config.databasePath} (newest first):\n`,
  );

  for (const [index, event] of events.entries()) {
    console.log(`${index + 1}. ${event.id}`);
    console.log(`   run:     ${event.decisionRunId}`);
    console.log(`   when:    ${event.createdAt}`);
    console.log(`   user:    ${event.userId}`);
    console.log(`   channel: ${event.quietChannelId}`);
    console.log(`   thread:  ${event.quietThreadTs}`);
    console.log(`   text:    ${stripBotMention(event.messageText)}`);
    console.log("");
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
