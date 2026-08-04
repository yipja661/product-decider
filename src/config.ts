import { config as loadEnv } from "dotenv";
import { z } from "zod";

loadEnv();

const envSchema = z.object({
  SLACK_BOT_TOKEN: z.string().min(1).optional(),
  SLACK_USER_TOKEN: z.string().min(1).optional(),
  SLACK_APP_TOKEN: z.string().min(1).optional(),
  SLACK_SIGNING_SECRET: z.string().min(1).optional(),
  OWNER_USER_ID: z.string().min(1).optional(),
  QUIET_CHANNEL_ID: z.string().min(1).optional(),
  LINEAR_SLACK_USER_ID: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-4-20250514"),
  DATABASE_PATH: z.string().default("./data/decider.db"),
  BACKFILL_DAYS: z.coerce.number().int().positive().default(90),
  BACKFILL_CHANNEL_IDS: z.string().optional(),
});

const parsed = envSchema.parse(process.env);

export type AppConfig = {
  slackBotToken?: string;
  slackUserToken?: string;
  slackAppToken?: string;
  slackSigningSecret?: string;
  ownerUserId?: string;
  quietChannelId?: string;
  linearSlackUserId?: string;
  anthropicApiKey?: string;
  anthropicModel: string;
  databasePath: string;
  backfillDays: number;
  backfillChannelIds: string[];
};

export const config: AppConfig = {
  slackBotToken: parsed.SLACK_BOT_TOKEN,
  slackUserToken: parsed.SLACK_USER_TOKEN,
  slackAppToken: parsed.SLACK_APP_TOKEN,
  slackSigningSecret: parsed.SLACK_SIGNING_SECRET,
  ownerUserId: parsed.OWNER_USER_ID,
  quietChannelId: parsed.QUIET_CHANNEL_ID,
  linearSlackUserId: parsed.LINEAR_SLACK_USER_ID,
  anthropicApiKey: parsed.ANTHROPIC_API_KEY,
  anthropicModel: parsed.ANTHROPIC_MODEL,
  databasePath: parsed.DATABASE_PATH,
  backfillDays: parsed.BACKFILL_DAYS,
  backfillChannelIds: parsed.BACKFILL_CHANNEL_IDS
    ? parsed.BACKFILL_CHANNEL_IDS.split(",")
        .map((id) => id.trim())
        .filter(Boolean)
    : [],
};

export function requireConfig<K extends keyof AppConfig>(
  keys: K[],
): { [P in K]-?: NonNullable<AppConfig[P]> } {
  const missing = keys.filter((key) => {
    const value = config[key];
    return value === undefined || value === null || value === "";
  });
  if (missing.length > 0) {
    throw new Error(
      `Missing required config: ${missing.join(", ")}. Copy .env.example to .env and fill values.`,
    );
  }
  return Object.fromEntries(keys.map((key) => [key, config[key]])) as {
    [P in K]-?: NonNullable<AppConfig[P]>;
  };
}
