// Turns the T3 shell stream of all computers into the list the board gets. Pure logic.
import { PROTOCOL } from "./lock.mjs";
import { createText } from "./text.mjs";

export const LIMITS = { agents: 36, project: 40, device: 12, devices: 4, title: 120, host: 20, frameBytes: 15000 };
const KEEP = { wait: 0, run: 1 }; // the last ones to drop out when shortening
const RUNNING = new Set(["preparing", "queued", "starting", "running", "waiting"]);

export const createStore = () => ({ threads: new Map(), projects: new Map() });

export function applyItems(store, items) {
  for (const item of items) {
    switch (item?.kind) {
      case "snapshot":
        // With this field it is only an addition about projects, without threads. Only without the field is it the full state.
        if (item.resolvedRepositoryIdentityRoots === undefined) {
          store.threads.clear();
          store.projects.clear();
        }
        for (const p of item.snapshot?.projects ?? []) store.projects.set(p.id, p);
        for (const t of item.snapshot?.threads ?? []) store.threads.set(t.id, t);
        break;
      case "project.updated":
        store.projects.set(item.project.id, item.project);
        break;
      case "project.removed":
        store.projects.delete(item.projectId);
        break;
      case "thread.updated":
        if (item.location === "archive") store.threads.delete(item.thread.id);
        else store.threads.set(item.thread.id, item.thread);
        break;
      case "thread.removed":
        store.threads.delete(item.threadId);
        break;
    }
  }
}

export const time = (value) => (value ? Date.parse(value) || 0 : 0);

const DAY = 86_400_000;
function limitLabel(t, now) {
  const reset = time(t.usageLimitResetAt);
  if (!reset) return { label: "limit" };
  if (reset <= now) return { label: "limit_over" };
  if (reset - now < DAY) return { label: "limit_time", until: reset };
  const days = Math.ceil((reset - now) / DAY);
  return { label: days < 10 ? "limit_days" : "limit_long", days }; // two digits need a shorter word
}

// label is a code. labelsOf() turns it into words.
export function statusOf(t, now = Date.now()) {
  const request = t.pendingRuntimeRequest;
  if (request) {
    const label = request.kind === "user_input" ? "question" : request.kind === "auth_refresh" ? "login" : "approval";
    return { status: "wait", label, since: time(request.createdAt) };
  }
  if (RUNNING.has(t.status)) {
    return { status: "run", label: "working", since: time(t.activityRunStartedAt ?? t.latestRunStartedAt) };
  }
  const ended = time(t.latestRunCompletedAt) || time(t.updatedAt);
  if (t.settledAt) return { status: "idle", label: "closed", since: ended };
  if (t.status === "failed") {
    return { status: "err", ...(t.lastErrorClass === "usage_limit" ? limitLabel(t, now) : { label: "failed" }), since: ended };
  }
  if (t.status === "completed" && time(t.latestRunCompletedAt) > time(t.lastVisitedAt)) {
    return { status: "done", label: "done", since: ended };
  }
  return { status: "idle", label: "idle", since: ended };
}
// l: playful, j: sober. At most 12 characters, otherwise the duration no longer fits on the tile.
export function labelsOf({ label, until, days }, { t, clock }) {
  const vars = { count: days, time: until && clock(until, "short") };
  return { l: t(`status.${label}.playful`, vars), j: t(`status.${label}.sober`, vars) };
}

const isSub = (t) => t.lineage?.relationshipToParent === "subagent";
// A subagent inside the thread has no run of its own, T3 always reports it as "idle". A delegated task (delegate_task) has runs.
export const isNative = (t) => isSub(t) && !t.latestRunId && !RUNNING.has(t.status);
const isGone = (t) => Boolean(t.archivedAt || t.deletedAt);
function isListed(t, now) {
  const l = t.lineage ?? {};
  return !isSub(t) && !l.sideChat && !l.workflowStep && !isGone(t) && !(time(t.snoozedUntil) > now);
}

// Nearest ancestor for which ok is true
function above(store, t, ok) {
  for (let i = 0; t && i < 10; i++) {
    t = store.threads.get(t.lineage?.parentThreadId);
    if (t && ok(t)) return t;
  }
  return null;
}

const FRESH = 10 * 60_000;
function subStatus(host, t, now) {
  if (t.pendingRuntimeRequest || RUNNING.has(t.status)) return statusOf(t, now);
  const since = time(t.latestRunCompletedAt) || time(t.settledAt) || time(t.updatedAt);
  let end = t.status;
  if (isNative(t)) {
    const runner = above(host.store, t, (p) => !isNative(p));
    const began = time(runner?.activityRunStartedAt), born = time(t.createdAt);
    const busy = !t.settledAt && runner && ["run", "wait"].includes(statusOf(runner, now).status);
    if (busy && ((began && born >= began) || now - time(t.updatedAt) < FRESH)) return { status: "run", label: "working", since: born };
    end = host.ended?.get(t.id);
  }
  if (end === "failed") return { ...statusOf({ ...t, status: end, settledAt: null }, now), since };
  if (end === "interrupted" || end === "cancelled") return { status: "idle", label: "stopped", since };
  return { status: "done", label: "done", since };
}
export const rowOf = (host, t, now) => ({ host, t, ...(isSub(t) ? subStatus(host, t, now) : statusOf(t, now)) });

export const agentOf = (id) => (/codex/i.test(id ?? "") ? "codex" : /claude/i.test(id ?? "") ? "claude" : "other");

export const SUB = { native: 0, task: 1, thread: 2 }; // inside the thread, delegated task, thread of its own with a tile of its own
const SUB_ORDER = { wait: 0, run: 1, err: 2, done: 2, idle: 2 };
export const isActive = (r) => r.status === "wait" || r.status === "run";
const bySub = (a, b) => SUB_ORDER[a.status] - SUB_ORDER[b.status] || (a.status === "wait" ? a.since - b.since : b.since - a.since);

// All visible agents of all computers, each with its subs including grandchildren.
// hosts: [{ tag, device, store }], tag is empty for this Mac. envId, launched and ended are optional.
export function listRows(hosts, now) {
  const rows = [], byId = new Map(), rest = [];
  const place = (host, id) => `${host.envId ?? host.id} ${id}`;
  for (const host of hosts)
    for (const t of host.store.threads.values()) {
      if (isListed(t, now)) {
        const row = { ...rowOf(host, t, now), subs: [] };
        rows.push(row);
        byId.set(place(host, t.id), row);
      } else if (isSub(t) && !isGone(t)) rest.push(rowOf(host, t, now));
    }
  const add = (owner, row, kind) => (isActive(row) || now - row.since < DAY) && owner.subs.push({ ...row, kind });
  for (const row of rows.slice()) {
    const from = row.t.delegatedFrom, id = row.host.launched?.get(row.t.id);
    const owner = byId.get(from ? `${from.environmentId} ${from.threadId}` : place(row.host, id));
    if (owner && owner !== row) add(owner, row, SUB.thread);
  }
  for (const row of rest) {
    const top = above(row.host.store, row.t, (p) => !isSub(p)), owner = top && byId.get(place(row.host, top.id));
    if (owner) add(owner, row, isNative(row.t) ? SUB.native : SUB.task);
    else if (row.status === "wait") rows.push({ ...row, subs: [] }); // otherwise nobody would see it
  }
  for (const row of rows) row.subs.sort(bySub);
  return rows;
}
// Threads of their own do not count here, they already wait on their own tile.
const waitingSubs = (row) => row.subs.filter((s) => s.status === "wait" && s.kind !== SUB.thread);
export const waitingRows = (rows) => rows.flatMap((r) => [...(r.status === "wait" ? [r] : []), ...waitingSubs(r)]);

// devices: names from the config, { [label]: name }. Otherwise the last part of the label.
export const deviceOf = (label, devices = {}, otherwise = label.split("-").at(-1)) =>
  Object.entries(devices).find(([key]) => key.toLowerCase() === label.toLowerCase())?.[1] ?? otherwise;
// The display shows the host name of this Mac with spaces, so both spellings count in the config.
export const localLabel = (hostName) => hostName.split(".")[0].replace(/-/g, " ");
export const localDeviceOf = (hostName, devices) => deviceOf(hostName.split(".")[0], devices, deviceOf(localLabel(hostName), devices, "Mac"));

const titleOf = ({ host, t }) => host.store.projects.get(t.projectId)?.title ?? null; // null: no project
const nameOf = (title, i18n) => title ?? i18n.t("text.no_project");
export const projectOf = (row, i18n) => `${row.host.tag ? `${row.host.tag}: ` : ""}${nameOf(titleOf(row), i18n)}`;
const active = (r, now) => (r.status === "run" ? now + r.since / 1e6 : r.since);
export const byActivity = (now) => (a, b) => active(b, now) - active(a, now);

// Order of the list: latest activity first. The board filters by status itself.
// filter: optional, see filter.mjs. The number of those waiting still counts all.
// z: language of the display. It keeps it, so the lock and a lost connection show it too.
// lock: 0 without a lock, 1 locked (then only the number of those waiting), 2 open. keyOf gives out the tile numbers.
export function buildFrame(hosts, { host, now, lock = 0, keyOf, filter, i18n }) {
  const { cleanText } = createText(i18n);
  const rows = listRows(hosts, now);
  const count = (status) => rows.filter((r) => r.status === status).length;
  const waiting = waitingRows(rows).length;
  const keep = (r) => (waitingSubs(r).length ? 0 : KEEP[r.status] ?? 2);
  if (lock === 1) return `${JSON.stringify({ v: PROTOCOL, y: "l", z: i18n.language, k: 1, h: "", n: 0, w: waiting, r: 0, a: [] })}\n`;
  const found = filter?.apply([...rows].sort(byActivity(now)), titleOf, (title) => nameOf(title, i18n));
  const chosen = [...(found?.rows ?? rows)]
    .sort((a, b) => keep(a) - keep(b) || byActivity(now)(a, b))
    .slice(0, LIMITS.agents);
  const numbers = (row) => {
    const u = row.subs.filter(isActive).length, w = waitingSubs(row).length;
    return { ...(u && { u }), ...(w && { w }) };
  };
  const entry = (row, title) => ({
    i: keyOf(row),
    p: cleanText(nameOf(titleOf(row), i18n), LIMITS.project),
    d: cleanText(row.host.device, LIMITS.device),
    t: cleanText(row.t.title, title),
    g: agentOf(row.t.providerInstanceId),
    s: row.status,
    ...labelsOf(row, i18n),
    m: row.since ? Math.max(0, Math.min(99999, Math.floor((now - row.since) / 60000))) : 0,
    ...numbers(row),
  });
  const head = { v: PROTOCOL, y: "l", z: i18n.language, k: lock, h: cleanText(host, LIMITS.host), n: rows.length, w: waiting, r: count("run") };
  if (found) {
    const { device, text, project, devices, names, numbers: places } = found.view;
    const short = (name) => cleanText(name, LIMITS.project);
    head.f = { d: device, t: text, c: short(project), m: found.rows.length, v: devices.slice(0, LIMITS.devices).map((d) => cleanText(d, LIMITS.device)), p: names.map(short), q: places };
  }
  // Whoever waits never drops out. If only those are left, all titles get shorter.
  for (let title = LIMITS.title; ;) {
    const line = `${JSON.stringify({ ...head, a: [...chosen].sort(byActivity(now)).map((row) => entry(row, title)) })}\n`;
    if (Buffer.byteLength(line) <= LIMITS.frameBytes || title <= 10) return line;
    if (keep(chosen.at(-1)) > 0) chosen.pop();
    else title -= 10;
  }
}

// Gives out fixed small numbers for threads, so the board never sees an id.
export function createKeys() {
  const numbers = new Map(), rows = [];
  return {
    keyOf({ host, t }) {
      const id = `${host.id} ${t.id}`;
      if (!numbers.has(id)) {
        numbers.set(id, rows.length + 1);
        rows.push({ host, threadId: t.id });
      }
      return numbers.get(id);
    },
    find: (key) => rows[key - 1] ?? null,
  };
}
