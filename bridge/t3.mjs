// Connection to a T3 computer. What the display may trigger stands here as a fixed list, no other part builds more.
import { randomUUID } from "node:crypto";
import { createRpcClient } from "./rpc.mjs";

export const LOCAL = "http://127.0.0.1:3773";

export class HttpError extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

const askTicket = (base, token) => fetch(`${base}/api/auth/websocket-ticket/rpc`, {
  method: "POST",
  redirect: "error",
  headers: { authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(8000),
});

// The version of the T3 on this Mac, "" if it does not say, null if none is running. Needs no access.
export const localVersion = () => fetch(`${LOCAL}/.well-known/t3/environment`, { signal: AbortSignal.timeout(5000), redirect: "error" })
  .then((r) => r.json()).then((info) => (info.environmentId ? String(info.serverVersion ?? "") : null)).catch(() => null);
// Does the T3 on this Mac take this access? The error could contain it, so it only says no.
export const acceptsLocally = (token) => askTicket(LOCAL, token).then((r) => r.ok, () => false);

// base is http(s)://host[:port]. Returns the client as soon as the line is up.
export async function connect(base, token, onClose) {
  const response = await askTicket(base, token);
  if (!response.ok) throw new HttpError(response.status);
  const { ticket } = await response.json();
  const ws = new WebSocket(`${base.replace(/^http/, "ws")}/ws?orchestrationProtocol=2&wsTicket=${encodeURIComponent(ticket)}`);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => (ws.close(), reject(new Error("Socket"))), 8000);
    ws.addEventListener("open", () => (clearTimeout(timer), resolve()), { once: true });
    ws.addEventListener("error", () => (clearTimeout(timer), reject(new Error("Socket"))), { once: true });
  });
  const client = createRpcClient(ws);
  const ping = setInterval(() => {
    try { client.ping(); } catch {}
  }, 20_000);
  ws.addEventListener("close", () => {
    clearInterval(ping);
    onClose?.();
  }, { once: true });
  return client;
}

// Without an answer after 10 seconds a request counts as failed.
export function ask(client, tag, payload, ms = 10_000) {
  let timer;
  const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("no answer")), ms)));
  return Promise.race([client.request(tag, payload), late]).finally(() => clearTimeout(timer));
}

export const CONTINUE_TEXT = "Continue where you left off."; // T3 itself sends this after a limit

export function createActions(client, newId = randomUUID) {
  const dispatch = (command) => ask(client, "orchestration.dispatchCommand", { ...command, commandId: newId() });
  const message = (threadId, text, dispatchMode, extra = {}) =>
    dispatch({
      type: "message.dispatch", threadId, messageId: newId(), text, attachments: [],
      createdBy: "user", creationSource: "web", dispatchMode, ...extra,
    });
  return {
    projection: (threadId) => ask(client, "orchestration.getThreadProjection", { threadId, omitCheckpointFiles: true }),
    approve: (threadId, requestId) => dispatch({ type: "runtime-request.respond", threadId, requestId, decision: "accept" }),
    decline: (threadId, requestId, feedback) =>
      dispatch({ type: "runtime-request.respond", threadId, requestId, decision: "decline", ...(feedback ? { feedback } : {}) }),
    answer: (threadId, requestId, answers) => dispatch({ type: "runtime-request.respond", threadId, requestId, answers }),
    stop: (threadId, runId) => dispatch({ type: "run.interrupt", threadId, runId }),
    send: (threadId, text, busy) => message(threadId, text, { type: busy ? "queue_after_active" : "start_immediately" }),
    resume: (threadId, runId) =>
      message(threadId, CONTINUE_TEXT, { type: "start_immediately" }, { usageLimitContinuationOfRunId: runId }),
    // T3 then goes on by itself as soon as the limit is over.
    resumeLater: (threadId, runId, resetAt) =>
      dispatch({ type: "thread.metadata.update", threadId, limitRecovery: { runId, resetAt, autoResume: true, snooze: false } }),
    launch: ({ projectId, title, text, modelSelection, runtimeMode }) =>
      ask(client, "orchestration.launchThread", {
        commandId: newId(), creationSource: "web", projectId, title, generateTitle: true, modelSelection, runtimeMode,
        interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { text, attachments: [] },
      }, 30_000),
  };
}
