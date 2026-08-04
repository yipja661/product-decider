import { completeJson } from "../llm/claude.js";
import { createDecisionRun, searchMemories } from "../memory/db.js";
import {
  fetchThreadFromPermalink,
  formatThreadForPrompt,
} from "../slack/threads.js";
import { extractSlackPermalink } from "../slack/permalink.js";
import {
  buildDecisionSystemPrompt,
  buildDecisionUserPrompt,
  formatDecisionForSlack,
  type DecisionStructured,
} from "./prompt.js";

export type DecideRequest = {
  quietChannelId: string;
  quietMessageTs: string;
  mentionText: string;
};

export type DecideResult = {
  targetPermalink: string;
  decision: DecisionStructured;
  slackText: string;
  runId: string;
  promptSnapshot: string;
};

export async function runDecision(request: DecideRequest): Promise<DecideResult> {
  const permalink = extractSlackPermalink(request.mentionText);
  if (!permalink) {
    throw new Error(
      "No Slack thread/message link found. Mention me with a permalink to the thread.",
    );
  }

  const thread = await fetchThreadFromPermalink(permalink);
  const threadText = formatThreadForPrompt(thread);
  const memories = searchMemories(`${threadText}\n${request.mentionText}`, 16);

  const promptSnapshot = buildDecisionUserPrompt({
    memories,
    threadText,
    targetPermalink: permalink,
    extraInstructions: stripLinkAndMention(request.mentionText, permalink),
  });

  const { parsed, text } = await completeJson<DecisionStructured>({
    system: buildDecisionSystemPrompt(),
    user: promptSnapshot,
    maxTokens: 2000,
  });

  const decision: DecisionStructured = {
    recommendation: parsed.recommendation?.trim() || "No clear recommendation.",
    rationale: parsed.rationale?.trim() || text,
    openQuestions: Array.isArray(parsed.openQuestions)
      ? parsed.openQuestions.map(String)
      : [],
    confidence:
      typeof parsed.confidence === "number" ? parsed.confidence : 0.4,
    slackReply: parsed.slackReply?.trim() || "",
    ticketThisIssue:
      typeof parsed.ticketThisIssue === "boolean"
        ? parsed.ticketThisIssue
        : false,
  };

  const slackText = formatDecisionForSlack(decision);
  const run = createDecisionRun({
    quietChannelId: request.quietChannelId,
    quietMessageTs: request.quietMessageTs,
    targetPermalink: permalink,
    targetChannelId: thread.target.channelId,
    targetThreadTs: thread.rootTs,
    promptSnapshot,
    modelOutput: JSON.stringify(decision),
  });

  return {
    targetPermalink: permalink,
    decision,
    slackText,
    runId: run.id,
    promptSnapshot,
  };
}

function stripLinkAndMention(text: string, permalink: string): string {
  return text
    .replace(permalink, " ")
    .replace(/<@[A-Z0-9]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
