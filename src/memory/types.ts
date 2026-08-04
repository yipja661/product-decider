export type MemorySource = "slack" | "markdown" | "feedback";
export type MemoryKind = "opinion" | "principle" | "style" | "fact";

export type Memory = {
  id: string;
  source: MemorySource;
  kind: MemoryKind;
  content: string;
  context: string | null;
  confidence: number;
  createdAt: string;
  updatedAt: string;
};

export type RawMessage = {
  id: string;
  channelId: string;
  ts: string;
  threadTs: string | null;
  userId: string;
  text: string;
  permalink: string | null;
  createdAt: string;
  extractedAt: string | null;
};

export type DecisionRun = {
  id: string;
  quietChannelId: string;
  quietMessageTs: string;
  targetPermalink: string;
  targetChannelId: string | null;
  targetThreadTs: string | null;
  promptSnapshot: string;
  modelOutput: string;
  actualResponse: string | null;
  createdAt: string;
};

export type FeedbackEvent = {
  id: string;
  decisionRunId: string;
  quietChannelId: string;
  quietThreadTs: string;
  slackMessageTs: string;
  userId: string;
  messageText: string;
  eventPayload: string;
  createdAt: string;
};
