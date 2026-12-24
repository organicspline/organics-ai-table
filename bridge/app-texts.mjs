#!/usr/bin/env node
// Prints the words of the windows in app-macos/main.applescript, one per line in this order. The app only shows them.
import { savedTexts } from "./config.mjs";
import { isMain } from "./terminal.mjs";

export const APP_TEXTS = ["app.stopped", "app.not_starting", "app.quit", "app.close", "app.restart"];
if (isMain(import.meta.url)) {
  const { t } = savedTexts();
  console.log(APP_TEXTS.map((key) => t(key)).join("\n"));
}
