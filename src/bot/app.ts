import { App } from "@slack/bolt";
import { config, requireConfig } from "../config.js";
import {
  createFeedbackEvent,
  findDecisionRunForQuietThread,
  getDb,
} from "../memory/db.js";
import { runDecision } from "../decide/pipeline.js";
import { extractSlackPermalink } from "../slack/permalink.js";

export function createBotApp(): App {
  const {
    slackBotToken,
    slackAppToken,
    slackSigningSecret,
    quietChannelId,
    ownerUserId,
  } = requireConfig([
    "slackBotToken",
    "slackAppToken",
    "slackSigningSecret",
    "quietChannelId",
    "ownerUserId",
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

    const replyTs = event.thread_ts ?? event.ts;

    try {
      // Only reply in the quiet channel, never the source thread.
      const startsDecision = Boolean(extractSlackPermalink(event.text ?? ""));

      if (event.thread_ts && !startsDecision) {
        const run = findDecisionRunForQuietThread(
          event.channel,
          event.thread_ts,
        );
        if (run) {
          if (event.user !== ownerUserId) {
            logger.info(
              `Ignoring feedback from non-owner ${event.user} for run ${run.id}`,
            );
            return;
          }

          createFeedbackEvent({
            decisionRunId: run.id,
            quietChannelId: event.channel,
            quietThreadTs: event.thread_ts,
            slackMessageTs: event.ts,
            userId: event.user,
            messageText: event.text ?? "",
            eventPayload: JSON.stringify(event),
          });

          await client.chat.postMessage({
            channel: event.channel,
            thread_ts: event.thread_ts,
            text: `Jean captured feedback for _run: ${run.id}_. It will be applied to memory in a future learning session.`,
          });
          return;
        }
      }

      await client.chat.postMessage({
        channel: event.channel,
        thread_ts: replyTs,
        text: "Reading the thread and drafting a take…",
      });

      const result = await runDecision({
        quietChannelId: event.channel,
        quietMessageTs: replyTs,
        mentionText: event.text ?? "",
      });

      await client.chat.postMessage({
        channel: event.channel,
        thread_ts: replyTs,
        text: `${result.slackText}\n\n_Source: ${result.targetPermalink}_\n_run: ${result.runId}_`,
        unfurl_links: false,
        unfurl_media: false,
      });

      if (result.decision.ticketThisIssue) {
        if (config.linearSlackUserId) {
          await client.chat.postMessage({
            channel: event.channel,
            thread_ts: replyTs,
            text: `<@${config.linearSlackUserId}> ticket this issue under Go -> Context Graph`,
          });
        } else {
          logger.warn(
            `Decision run ${result.runId} requested a Linear handoff, but LINEAR_SLACK_USER_ID is not configured`,
          );
        }
      }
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
    `Jean (product-decider) running (Socket Mode). Quiet channel: ${config.quietChannelId}`,
  );
}
