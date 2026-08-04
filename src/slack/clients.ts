import { WebClient, WebClientEvent, LogLevel } from "@slack/web-api";
import { config, requireConfig } from "../config.js";

let botClient: WebClient | null = null;
let userClient: WebClient | null = null;

function createClient(token: string): WebClient {
  const client = new WebClient(token, {
    // Keep Slack calls serial so retries don't stampede the rate limiter.
    maxRequestConcurrency: 1,
    // Built-in policy already waits Retry-After on 429; keep the patient default.
    rejectRateLimitedCalls: false,
    logLevel: LogLevel.WARN,
  });

  client.on(WebClientEvent.RATE_LIMITED, (retryAfter) => {
    const seconds =
      typeof retryAfter === "number" && Number.isFinite(retryAfter)
        ? retryAfter
        : 30;
    console.warn(
      `Slack rate limited — waiting ${seconds}s before retrying…`,
    );
  });

  return client;
}

export function getBotClient(): WebClient {
  if (botClient) return botClient;
  const { slackBotToken } = requireConfig(["slackBotToken"]);
  botClient = createClient(slackBotToken);
  return botClient;
}

export function getUserClient(): WebClient {
  if (userClient) return userClient;
  const { slackUserToken } = requireConfig(["slackUserToken"]);
  userClient = createClient(slackUserToken);
  return userClient;
}

export function getPreferredReadClient(): WebClient {
  if (config.slackBotToken) return getBotClient();
  return getUserClient();
}
