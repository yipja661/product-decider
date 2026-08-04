import type { WebClient } from "@slack/web-api";
import { getBotClient, getUserClient } from "./clients.js";
import {
  extractSlackPermalink,
  parseSlackPermalink,
  type SlackPermalinkTarget,
} from "./permalink.js";

export type ThreadMessage = {
  userId: string | null;
  ts: string;
  text: string;
  threadTs: string | null;
};

export type FetchedThread = {
  target: SlackPermalinkTarget;
  rootTs: string;
  messages: ThreadMessage[];
};

async function conversationsReplies(
  client: WebClient,
  channelId: string,
  ts: string,
): Promise<ThreadMessage[]> {
  const messages: ThreadMessage[] = [];
  let cursor: string | undefined;

  do {
    const result = await client.conversations.replies({
      channel: channelId,
      ts,
      cursor,
      limit: 200,
      inclusive: true,
    });

    for (const message of result.messages ?? []) {
      if (!message.ts) continue;
      messages.push({
        userId: message.user ?? null,
        ts: message.ts,
        text: message.text ?? "",
        threadTs: message.thread_ts ?? null,
      });
    }

    cursor = result.response_metadata?.next_cursor || undefined;
  } while (cursor);

  return messages;
}

async function tryFetch(
  client: WebClient,
  channelId: string,
  rootTs: string,
): Promise<ThreadMessage[] | null> {
  try {
    return await conversationsReplies(client, channelId, rootTs);
  } catch (error) {
    const code =
      typeof error === "object" && error && "data" in error
        ? (error as { data?: { error?: string } }).data?.error
        : undefined;
    if (
      code === "channel_not_found" ||
      code === "not_in_channel" ||
      code === "thread_not_found" ||
      code === "missing_scope"
    ) {
      return null;
    }
    throw error;
  }
}

export async function fetchThreadFromPermalink(
  permalinkOrText: string,
): Promise<FetchedThread> {
  const permalink = extractSlackPermalink(permalinkOrText) ?? permalinkOrText;
  const target = parseSlackPermalink(permalink);
  const rootTs = target.threadTs ?? target.messageTs;

  let messages =
    (await tryFetch(getBotClient(), target.channelId, rootTs)) ??
    (await tryFetch(getUserClient(), target.channelId, rootTs));

  if (!messages) {
    throw new Error(
      `Unable to read thread ${permalink}. Invite the bot to the channel or ensure the user token can access it.`,
    );
  }

  // If the link points at a single message without thread_ts, still return that message.
  if (!target.threadTs && messages.length === 0) {
    throw new Error(`No messages found for ${permalink}`);
  }

  return {
    target: { ...target, threadTs: target.threadTs ?? rootTs, isThread: true },
    rootTs,
    messages,
  };
}

export function formatThreadForPrompt(thread: FetchedThread): string {
  return thread.messages
    .map((message) => {
      const who = message.userId ?? "unknown";
      return `[${who} @ ${message.ts}] ${message.text}`;
    })
    .join("\n");
}
