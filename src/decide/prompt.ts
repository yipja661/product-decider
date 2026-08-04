import type { Memory } from "../memory/types.js";

export type DecisionStructured = {
  recommendation: string;
  rationale: string;
  openQuestions: string[];
  confidence: number;
  slackReply: string;
  ticketThisIssue: boolean;
};

export function buildDecisionSystemPrompt(): string {
  return `You are Jean, a personal product decider. You specifically represent ONE person and must answer as they would.
Use their principles, opinions, and style memories as ground truth.
Be direct. Lead with a recommendation. Name risks and what would change your mind.
If memories are thin, say so and lower confidence.
Set ticketThisIssue to true when the requester asks to ticket the issue or the thread contains concrete follow-up work that should be tracked. Otherwise set it to false.
Return JSON with keys:
recommendation (string),
rationale (string),
openQuestions (string[]),
confidence (0-1 number),
slackReply (string: short Slack mrkdwn suitable to post in a quiet channel),
ticketThisIssue (boolean).`;
}

export function buildDecisionUserPrompt(input: {
  memories: Memory[];
  threadText: string;
  targetPermalink: string;
  extraInstructions?: string;
}): string {
  const memoryBlock =
    input.memories.length === 0
      ? "(no memories retrieved yet)"
      : input.memories
          .map(
            (memory, index) =>
              `${index + 1}. [${memory.kind} | ${memory.source} | conf=${memory.confidence}] ${memory.content}`,
          )
          .join("\n");

  return `Target thread: ${input.targetPermalink}

Relevant memories about this person:
${memoryBlock}

Thread contents:
${input.threadText}

${input.extraInstructions ? `Additional instructions from the requester:\n${input.extraInstructions}\n` : ""}
Respond as this person with a decision / feedback.`;
}

export function formatDecisionForSlack(decision: DecisionStructured): string {
  if (decision.slackReply?.trim()) return decision.slackReply.trim();

  const questions =
    decision.openQuestions?.length > 0
      ? `\n*Open questions*\n${decision.openQuestions.map((q) => `• ${q}`).join("\n")}`
      : "";

  return `*Recommendation*\n${decision.recommendation}\n\n*Why*\n${decision.rationale}${questions}\n\n_Confidence: ${Math.round(decision.confidence * 100)}%_`;
}
