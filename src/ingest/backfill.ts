import type { WebClient } from "@slack/web-api";
import { config, requireConfig } from "../config.js";
import { getUserClient } from "../slack/clients.js";
import {
  getRawMessageWatermark,
  listUnextractedRawMessages,
  upsertRawMessage,
} from "../memory/db.js";
import { extractOpinionsFromMessages } from "./extract.js";

/** search.messages is Tier 2; pace pages to avoid 429s. */
const SEARCH_PAGE_DELAY_MS = 3_000;

export type BackfillResult = {
  fetched: number;
  stored: number;
  skipped: number;
  extracted: number;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Slack search `after:`/`before:` take YYYY-MM-DD. */
function toSearchDate(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toISOString().slice(0, 10);
}

function tsNumber(ts: string): number {
  const value = Number(ts);
  return Number.isFinite(value) ? value : NaN;
}

type SearchPass = {
  label: string;
  query: string;
  /** Stop paging once we see messages older than this (exclusive). */
  stopBelowTs?: number;
};

async function searchAndStore(options: {
  client: WebClient;
  ownerUserId: string;
  channelAllowlist: Set<string>;
  pass: SearchPass;
}): Promise<{ fetched: number; stored: number; skipped: number }> {
  const { client, ownerUserId, channelAllowlist, pass } = options;
  let fetched = 0;
  let stored = 0;
  let skipped = 0;
  let page = 1;
  let stop = false;

  while (!stop) {
    if (page > 1) {
      await sleep(SEARCH_PAGE_DELAY_MS);
    }

    console.log(`${pass.label} (page ${page})…`);
    const result = await client.search.messages({
      query: pass.query,
      sort: "timestamp",
      sort_dir: "desc",
      count: 100,
      page,
    });

    const matches = result.messages?.matches ?? [];
    fetched += matches.length;

    if (matches.length === 0) break;

    let inScopeOnPage = 0;
    let newOnPage = 0;

    for (const match of matches) {
      if (!match.ts || !match.channel?.id || !match.text) continue;
      const channelId = match.channel.id;
      if (channelAllowlist.size > 0 && !channelAllowlist.has(channelId)) continue;

      const messageTs = tsNumber(match.ts);
      if (
        pass.stopBelowTs != null &&
        !Number.isNaN(messageTs) &&
        messageTs < pass.stopBelowTs
      ) {
        stop = true;
        continue;
      }

      inScopeOnPage += 1;

      const matchRecord = match as {
        thread_ts?: string;
        user?: string;
        permalink?: string;
      };

      const { isNew, textChanged } = upsertRawMessage({
        channelId,
        ts: match.ts,
        threadTs: matchRecord.thread_ts ?? null,
        userId: matchRecord.user ?? match.user ?? ownerUserId,
        text: match.text,
        permalink: matchRecord.permalink ?? match.permalink ?? null,
      });

      if (isNew || textChanged) {
        stored += 1;
        newOnPage += 1;
      } else {
        skipped += 1;
      }
    }

    // Caught up with already-stored history for this pass.
    if (inScopeOnPage > 0 && newOnPage === 0) {
      stop = true;
    }

    const currentPage = result.messages?.paging?.page ?? page;
    const totalPages = result.messages?.paging?.pages ?? 1;
    if (stop || currentPage >= totalPages) break;
    page = currentPage + 1;
  }

  return { fetched, stored, skipped };
}

export async function runBackfill(options?: {
  days?: number;
  channelIds?: string[];
  extract?: boolean;
}): Promise<BackfillResult> {
  const { ownerUserId } = requireConfig(["ownerUserId", "slackUserToken"]);
  const client = getUserClient();
  const days = options?.days ?? config.backfillDays;
  const channelIds =
    options?.channelIds && options.channelIds.length > 0
      ? options.channelIds
      : config.backfillChannelIds;
  const channelAllowlist = new Set(channelIds);
  const requestedOldest = Math.floor(Date.now() / 1000) - days * 24 * 60 * 60;
  const watermark = getRawMessageWatermark(channelIds);

  let fetched = 0;
  let stored = 0;
  let skipped = 0;

  const baseQuery = `from:<@${ownerUserId}>`;
  const passes: SearchPass[] = [];

  if (!watermark.newestTs) {
    passes.push({
      label: "Searching owner messages",
      query: baseQuery,
      stopBelowTs: requestedOldest,
    });
  } else {
    const newest = tsNumber(watermark.newestTs);
    // Overlap one day so borderline messages aren't missed across date filters.
    const afterTs = Math.max(requestedOldest, newest - 24 * 60 * 60);
    passes.push({
      label: "Searching for messages newer than last backfill",
      query: `${baseQuery} after:${toSearchDate(afterTs)}`,
      stopBelowTs: requestedOldest,
    });

    const oldestStored = watermark.oldestTs ? tsNumber(watermark.oldestTs) : NaN;
    if (
      !Number.isNaN(oldestStored) &&
      requestedOldest < oldestStored - 1
    ) {
      passes.push({
        label: "Filling older history beyond previous backfill",
        query: `${baseQuery} before:${toSearchDate(oldestStored)} after:${toSearchDate(requestedOldest)}`,
        stopBelowTs: requestedOldest,
      });
    } else {
      console.log(
        `Already have history back to ${toSearchDate(oldestStored)}; skipping older fetch.`,
      );
    }
  }

  for (const pass of passes) {
    const result = await searchAndStore({
      client,
      ownerUserId,
      channelAllowlist,
      pass,
    });
    fetched += result.fetched;
    stored += result.stored;
    skipped += result.skipped;
  }

  let extracted = 0;
  if (options?.extract !== false) {
    const messages = listUnextractedRawMessages({
      oldestTs: requestedOldest,
      channelIds: channelIds.length > 0 ? channelIds : undefined,
    });
    if (messages.length === 0) {
      console.log("No new messages to extract.");
    } else {
      console.log(`Extracting opinions from ${messages.length} new/updated messages…`);
      extracted = await extractOpinionsFromMessages(messages);
    }
  }

  return { fetched, stored, skipped, extracted };
}
