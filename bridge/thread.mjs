// Reads what the display shows out of the full state of a thread. Pure logic.
import { classify } from "./rules.mjs";
import { createText } from "./text.mjs";

const newest = (items) => [...(items ?? [])].sort((a, b) => b.ordinal - a.ordinal);

// Everything that counts for an approval. null when the request is no longer open.
// why is a key, like in rules.mjs. i18n only names what is hidden.
export function approvalOf(projection, requestId, root, i18n) {
  const { cleanBlock, readable } = createText(i18n);
  const item = projection.turnItems.find((i) => i.type === "approval_request" && i.requestId === requestId);
  const open = projection.runtimeRequests.find((r) => r.id === requestId);
  if (!item || open?.status !== "pending") return null;
  const native = item.nativeItemRef?.nativeId;
  const same = native ? projection.turnItems.filter((i) => i.nativeItemRef?.nativeId === native) : [];
  const kind = item.requestKind;
  const inputs = [...new Set(same.filter((i) => i.type === "command_execution").map((i) => i.input))];
  const claude = item.nativeItemRef?.driver === "claudeAgent";
  // With Claude the request itself is the command. With others a reason can stand there, then only the run counts.
  const asked = claude ? item.prompt : undefined;
  let command = kind === "command" ? (inputs[0] ?? asked) : undefined;
  if (inputs.length > 1 || (asked !== undefined && inputs.length && asked !== inputs[0])) command = undefined;
  const files = same.filter((i) => i.type === "file_change").map((i) => i.fileName);
  const reason = [item.reason, command === item.prompt ? "" : item.prompt].filter(Boolean).join("\n");
  const shown = command !== undefined ? cleanBlock(command) : files.map((f) => cleanBlock(f)).join("\n");
  let verdict = classify({ kind, command, files, hooks: Boolean(item.pushHooks) }, root);
  if (open.responseCapability?.type !== "live") verdict = { ok: false, why: "rules.disconnected" };
  else if (verdict.ok && shown.length > 1500) verdict = { ok: false, why: "rules.too_long" };
  // What the display cannot show exactly as it is does not get approved there.
  else if (verdict.ok && shown !== (command?.trim() ?? files.join("\n"))) verdict = { ok: false, why: "rules.not_showable" };
  return { kind, shown, reason: readable(reason), ...verdict, feedback: open.responseCapability?.supportsFeedback === true };
}

export function questionsOf(projection, requestId) {
  const item = projection.turnItems.find((i) => i.type === "user_input_request" && i.requestId === requestId);
  const open = projection.runtimeRequests.find((r) => r.id === requestId);
  return item && (!open || open.status === "pending") ? item.questions : null;
}

export function resultOf(projection, i18n) {
  const item = newest(projection.turnItems).find((i) => i.type === "assistant_message" && i.text?.trim());
  return createText(i18n).readable(item?.text ?? "");
}

export function errorOf(projection, thread, i18n) {
  const item = newest(projection.turnItems).find((i) => i.type === "error");
  return createText(i18n).readable(thread.lastError ?? item?.failure?.message ?? "");
}

function step(i, i18n) {
  const { t } = i18n, { cleanBlock, cleanText, readable } = createText(i18n);
  const firstLine = (s) => cleanText(cleanBlock(s).split("\n")[0], 110);
  const failed = i.status === "failed" || (i.exitCode ?? 0) !== 0;
  const end = failed ? ` ${t("step.failed")}` : i.status === "running" ? ` ${t("step.running")}` : i.status === "waiting" ? ` ${t("step.waiting")}` : "";
  switch (i.type) {
    case "command_execution": return `$ ${firstLine(i.input)}${end}`;
    case "file_change": return t("step.file", { name: firstLine(i.fileName.split(/[\\/]/).slice(-2).join("/")), added: i.additions ?? 0, removed: i.deletions ?? 0 });
    case "assistant_message": return i.text?.trim() ? t("step.agent", { text: firstLine(readable(i.text)) }) : "";
    case "user_message": return t("step.you", { text: firstLine(readable(i.text)) });
    case "subagent": return t("step.subagent", { text: firstLine(i.title ?? i.prompt) }) + end;
    case "dynamic_tool": return t("step.tool", { name: firstLine(i.toolName) }) + end;
    case "approval_request": return t("step.approval") + end;
    case "user_input_request": return t("step.question") + end;
    case "error": return t("step.error", { text: firstLine(i.failure?.message ?? "") });
    default: return "";
  }
}

// Last steps, latest first, and the time of the last movement.
export function stepsOf(projection, i18n, max = 9) {
  const items = newest(projection.turnItems);
  const last = Math.max(0, ...items.slice(0, 20).map((i) => Date.parse(i.updatedAt) || 0));
  return { lines: items.map((i) => step(i, i18n)).filter(Boolean).slice(0, max), last };
}

// Remembers on the computer what stands only in the history of an agent: started threads and failed subs.
export function learnSubs(host, threadId, projection) {
  host.launched ??= new Map();
  host.ended ??= new Map();
  for (const i of projection.turnItems) {
    const id = i.type === "dynamic_tool" && i.status === "completed" && /(^|__)t3_thread_launch$/.test(i.toolName) && i.output?.structuredContent?.threadId;
    if (id) host.launched.set(id, threadId);
  }
  for (const s of projection.subagents ?? []) if (s.childThreadId) host.ended.set(s.childThreadId, s.status);
}
