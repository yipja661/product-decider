export type SlackPermalinkTarget = {
  permalink: string;
  teamOrWorkspace?: string;
  channelId: string;
  messageTs: string;
  threadTs?: string;
  isThread: boolean;
};

/**
 * Parses Slack message / thread permalinks such as:
 * https://workspace.slack.com/archives/C0123/p1712345678901234
 * https://workspace.slack.com/archives/C0123/p1712345678901234?thread_ts=1712345678.901234
 */
export function extractSlackPermalink(text: string): string | null {
  const match = text.match(
    /https?:\/\/[a-z0-9.-]+\.slack\.com\/archives\/[A-Z0-9]+\/p\d+(?:\?[^\s>|]*)?/i,
  );
  return match?.[0] ?? null;
}

export function parseSlackPermalink(url: string): SlackPermalinkTarget {
  const parsed = new URL(url);
  const parts = parsed.pathname.split("/").filter(Boolean);
  // archives / CHANNEL / pTIMESTAMP
  const archivesIdx = parts.indexOf("archives");
  if (archivesIdx < 0 || parts.length < archivesIdx + 3) {
    throw new Error(`Unrecognized Slack permalink: ${url}`);
  }

  const channelId = parts[archivesIdx + 1];
  const pTs = parts[archivesIdx + 2];
  if (!channelId || !pTs?.startsWith("p")) {
    throw new Error(`Unrecognized Slack permalink: ${url}`);
  }

  const digits = pTs.slice(1);
  if (!/^\d+$/.test(digits) || digits.length < 7) {
    throw new Error(`Invalid Slack message timestamp in permalink: ${url}`);
  }

  const messageTs = `${digits.slice(0, -6)}.${digits.slice(-6)}`;
  const threadTs = parsed.searchParams.get("thread_ts") ?? undefined;

  return {
    permalink: url,
    teamOrWorkspace: parsed.hostname.split(".")[0],
    channelId,
    messageTs,
    threadTs,
    isThread: Boolean(threadTs),
  };
}
