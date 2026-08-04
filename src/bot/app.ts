import { App } from "@slack/bolt";
import { config, requireConfig } from "../config.js";
import { getDb } from "../memory/db.js";
import { runDecision } from "../decide/pipeline.js";

export function createBotApp(): App {
  const { slackBotToken, slackAppToken, slackSigningSecret, quietChannelId } =
    requireConfig([
      "slackBotToken",
      "slackAppToken",
      "slackSigningSecret",
      "quietChannelId",
      "anthropicApiKey",
    ]);

  // Ensure DB schema exists before handling events.
  getDb();

  const app = new App({
    token: slackBotToken,
    appToken: slackAppToken,
    signingSecret: slackSigningSecret,
    socketMode: true,
  });

  app.event("app_mention", async ({ event, client, logger }) => {
    if (event.channel !== quietChannelId) {
      logger.info(
        `Ignoring mention outside quiet channel ${quietChannelId}: ${event.channel}`,
      );
      return;
    }

    // Only reply in the quiet channel, never the source thread.
    const replyTs = event.thread_ts ?? event.ts;

    try {
      await client.chat.postMessage({
        channel: event.channel,
        thread_ts: replyTs,
        text: "Reading the thread and drafting a take…",
      });

      const result = await runDecision({
        quietChannelId: event.channel,
        quietMessageTs: event.ts,
        mentionText: event.text ?? "",
      });

      await client.chat.postMessage({
        channel: event.channel,
        thread_ts: replyTs,
        text: `${result.slackText}\n\n_Source: ${result.targetPermalink}_\n_run: ${result.runId}_`,
        unfurl_links: false,
        unfurl_media: false,
      });
    } catch (error) {
      logger.error(error);
      const message =
        error instanceof Error ? error.message : "Unknown error while deciding.";
      await client.chat.postMessage({
        channel: event.channel,
        thread_ts: replyTs,
        text: `Could not produce a decision: ${message}`,
      });
    }
  });

  return app;
}

export async function startBot(): Promise<void> {
  const app = createBotApp();
  const port = Number(process.env.PORT ?? 3000);
  await app.start(port);
  console.log(
    `Product decider bot running (Socket Mode). Quiet channel: ${config.quietChannelId}`,
  );
}
