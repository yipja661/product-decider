import { WebClient } from "@slack/web-api";
import { config, requireConfig } from "../config.js";

let botClient: WebClient | null = null;
let userClient: WebClient | null = null;

export function getBotClient(): WebClient {
  if (botClient) return botClient;
  const { slackBotToken } = requireConfig(["slackBotToken"]);
  botClient = new WebClient(slackBotToken);
  return botClient;
}

export function getUserClient(): WebClient {
  if (userClient) return userClient;
  const { slackUserToken } = requireConfig(["slackUserToken"]);
  userClient = new WebClient(slackUserToken);
  return userClient;
}

export function getPreferredReadClient(): WebClient {
  if (config.slackBotToken) return getBotClient();
  return getUserClient();
}
