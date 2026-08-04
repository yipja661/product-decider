import { config, requireConfig } from "../config.js";
import { getUserClient } from "../slack/clients.js";
import { listRawMessages, upsertRawMessage } from "../memory/db.js";
import { extractOpinionsFromMessages } from "./extract.js";

export type BackfillResult = {
  fetched: number;
  stored: number;
  extracted: number;
};

export async function runBackfill(options?: {
  days?: number;
  channelIds?: string[];
  extract?: boolean;
}): Promise<BackfillResult> {
  const { ownerUserId } = requireConfig(["ownerUserId", "slackUserToken"]);
  const client = getUserClient();
  const days = options?.days ?? config.backfillDays;
  const channelAllowlist =
    options?.channelIds && options.channelIds.length > 0
      ? new Set(options.channelIds)
      : new Set(config.backfillChannelIds);
  const oldest = Math.floor(Date.now() / 1000) - days * 24 * 60 * 60;

  let fetched = 0;
  let stored = 0;
  let cursor: string | undefined;

  // search.messages with from:<@USER> is the most reliable way to find the owner's posts.
  do {
    const result = await client.search.messages({
      query: `from:<@${ownerUserId}>`,
      sort: "timestamp",
      sort_dir: "desc",
      count: 100,
      page: cursor ? Number(cursor) : 1,
    });

    const matches = result.messages?.matches ?? [];
    fetched += matches.length;

    for (const match of matches) {
      if (!match.ts || !match.channel?.id || !match.text) continue;
      const channelId = match.channel.id;
      if (channelAllowlist.size > 0 && !channelAllowlist.has(channelId)) continue;

      const tsNumber = Number(match.ts);
      if (!Number.isNaN(tsNumber) && tsNumber < oldest) continue;

      const matchRecord = match as {
        thread_ts?: string;
        user?: string;
        permalink?: string;
      };

      upsertRawMessage({
        channelId,
        ts: match.ts,
        threadTs: matchRecord.thread_ts ?? null,
        userId: matchRecord.user ?? match.user ?? ownerUserId,
        text: match.text,
        permalink: matchRecord.permalink ?? match.permalink ?? null,
      });
      stored += 1;
    }

    const currentPage = result.messages?.paging?.page ?? 1;
    const totalPages = result.messages?.paging?.pages ?? 1;
    if (currentPage >= totalPages || matches.length === 0) {
      cursor = undefined;
    } else {
      cursor = String(currentPage + 1);
    }
  } while (cursor);

  let extracted = 0;
  if (options?.extract !== false) {
    const messages = listRawMessages(5000).filter((message) => {
      const tsNumber = Number(message.ts);
      return Number.isNaN(tsNumber) || tsNumber >= oldest;
    });
    extracted = await extractOpinionsFromMessages(messages);
  }

  return { fetched, stored, extracted };
}
