#!/usr/bin/env node
import { startBot } from "../bot/app.js";

startBot().catch((error) => {
  console.error(error);
  process.exit(1);
});
