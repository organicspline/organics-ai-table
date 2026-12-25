// Leads through the pages on the display. The board only sends numbers, and only the Mac knows what they mean.
import { randomInt } from "node:crypto";
import { agentOf, byActivity, isActive, isNative, labelsOf, listRows, projectOf as projectIn, rowOf, time, SUB, waitingRows } from "./state.mjs";
import { LANGUAGES } from "./i18n.mjs";
import { PROTOCOL } from "./lock.mjs";
import { approvalOf, errorOf, learnSubs, questionsOf, resultOf, stepsOf } from "./thread.mjs";
import { narrow } from "./limits.mjs";
import { createText, paginate } from "./text.mjs";

export const HOLD = 1, MAIN = 2, MIC = 4;
export const DONE = 1, FAILED = 2; // kinds of a big note
export const MAX_TEXT = 2600;
export const MAX_BUTTONS = 8;
export const MAX_NAME = 26; // button label
export const MAX_HINT = 30; // second line of a button on a question layer
const MAX_ROWS = 24; // rows in the list of subs
const REASONS = ["other_way", "explain", "not_now"]; // fixed reasons for a refusal, reasons.* in locales/
const PRESETS = [1, 2, 3, 4, 5, 6, 7]; // presets.* in locales/
const REQUESTS = { command: "page.command", "file-change": "page.file_change", "file-read": "page.file_read" };
// Which switch in the settings each action on T3 needs. An action missing here never runs.
const NEEDS = { approve: "approve", decline: null, answer: "answer", stop: "stop", send: "send", resume: "send", resumeLater: "send", launch: "newTask" };
const CONTROLS = [...new Set(Object.values(NEEDS))].filter(Boolean); // with all of them off the display only shows

// Builds a line that is sure to fit into the buffer of the board.
export function pageLine(page) {
  for (let max = MAX_TEXT, rows = page.r?.length; ; page.r ? rows-- : (max -= 200)) {
    const line = `${JSON.stringify({ ...page, b: page.b.length > max ? `${page.b.slice(0, max)}...` : page.b, r: page.r?.slice(0, rows) })}\n`;
    if (Buffer.byteLength(line) <= 8000) return line;
  }
}

// hosts: [{ id, tag, label, store, ready, actions }], keys: createKeys(), send(line), isOpen(): is the lock open?
// unconfirmed(): names of linked computers that nobody confirmed on this Mac yet. They are only named, never used.
// i18n: from i18n.mjs. Every text is made at the moment it is sent, so a page only has to be drawn again in a new language.
// saveLanguage(code): throws an error with a readable message if it cannot. languageChanged(): the list needs the new language too.
// config: from config.mjs. It is a parameter because config.mjs imports this file. Without it nothing starts, so "everything on" is never a fallback.
export function createDesk({ config, i18n, hosts, unconfirmed = () => [], keys, send, isOpen, openOnMac, voice, saveLanguage = () => {}, languageChanged = () => {}, say = () => {}, now = Date.now, random = () => randomInt(1, 2 ** 31 - 1) }) {
  if (!config?.features || !config.approvals) throw new TypeError("createDesk needs a config");
  if (!i18n) throw new TypeError("createDesk needs texts");
  const { t, clock } = i18n, { cleanBlock, cleanText, readable } = createText(i18n);
  const projectOf = (row) => projectIn(row, i18n);
  const agentName = (kind) => ({ claude: "Claude", codex: "Codex" })[kind] ?? t("agent.other");
  // form: "ago" for a state that lasts, "past" for something that is over
  const ago = (ms, form = "ago") => {
    const [unit, size] = ms < 60_000 ? ["now", 1] : ms < 3_600_000 ? ["minutes", 60_000] : ms < 86_400_000 ? ["hours", 3_600_000] : ["days", 86_400_000];
    return form === "past" ? t(`past.${unit}`, { count: Math.floor(ms / size) }) : t(`ago.${unit}`, { count: Math.floor(ms / size) });
  };
  const presets = () => config.presets ?? PRESETS.map((n) => ({ name: t(`presets.${n}.name`), text: t(`presets.${n}.text`) }));
  const on = (feature) => config.features[feature] === true;
  const canRecord = () => on("voice") && voice.available === true;
  let page = null; // { nonce, buttons, follow, targets, same }
  let turn = 0; // counts changes, so late answers do not overwrite a new page
  let recording = null;
  let awaySince = now();
  let skipped = new Set();
  let origin = null; // the page came from this list of subs

  // A small line for by the way. big: DONE or FAILED covers the display instead, for everything the person has to know.
  // An older firmware ignores k and t and shows the small line.
  const note = (text, big, detail = "") => send(`${JSON.stringify({ v: PROTOCOL, y: "m", b: cleanText(text, 90), ...(big && { k: big, t: cleanText(detail, 90) }) })}\n`);
  const failed = (text) => note(text, FAILED, t("note.failed_detail"));
  const close = () => {
    turn++;
    page = origin = null;
    dropRecording();
  };
  const home = () => {
    close();
    send(`${JSON.stringify({ v: PROTOCOL, y: "c" })}\n`);
  };
  const dropRecording = () => {
    recording?.cancel();
    recording = null;
    voice.quiet();
  };

  // follow: { ref, key } ties the page to a state. When that changes, the page is drawn again.
  // rows: lines of the subs instead of text, targets: where a tap on them leads.
  // same: draws this page again with the same data, for the same request.
  // ask: a question before something happens. head is then the question, and buttons may have a hint.
  function show(spec, same) {
    const { head, sub = "", text = "", buttons, agent = "other", status = "idle", follow = null, rows: lines, targets = [], ask = false } = spec;
    if (!isOpen()) return;
    const list = buttons.filter(Boolean).slice(0, MAX_BUTTONS);
    page = { nonce: random(), buttons: list, follow, targets, same };
    send(pageLine({
      v: PROTOCOL, y: "d", x: page.nonce, g: agent, s: status, p: cleanText(head, 40), c: cleanText(sub, 80), b: text,
      a: list.map(({ name, flags = 0, hint }) => ({ n: cleanText(name, MAX_NAME), f: flags, h: ask && hint ? cleanText(hint, MAX_HINT) : undefined })), r: lines,
      w: ask ? 1 : undefined, // a layer with an exclamation mark
      i: lines && keys.keyOf({ host: follow.ref.host, t: { id: follow.ref.threadId } }), // tells the board which list it is
    }));
  }

  const rows = () => listRows(hosts, now());
  const current = ({ host, threadId }) => {
    const thread = host.store.threads.get(threadId);
    return thread ? rowOf(host, thread, now()) : null;
  };
  const waiting = () => waitingRows(rows()).sort((a, b) => a.since - b.since);
  const face = (row) => ({ agent: agentOf(row.t.providerInstanceId), status: row.status, head: projectOf(row) });
  const stateKey = (row) => `${row.t.pendingRuntimeRequest?.id ?? ""}|${row.status}|${row.t.latestRunId ?? ""}`;
  const refOf = (row) => ({ host: row.host, threadId: row.t.id });
  const subsOf = (row) => rows().find((r) => r.host === row.host && r.t.id === row.t.id)?.subs ?? [];
  const subsButton = (row) => {
    const list = subsOf(row), active = list.filter(isActive).length;
    return list.length > 0 && { name: active ? t("button.subs_active", { count: active }) : t("button.subs"), run: () => subsPage(refOf(row)) };
  };
  const listButton = (row) => origin && origin.threadId !== row.t.id && { name: t("button.back_to_list"), run: () => subsPage(origin) };
  // openOnMac is missing in the demo, there is no T3 to open.
  const macButton = (row, flags = 0) => openOnMac && ({ flags, name: t("button.open_on_mac"), run: () => (openOnMac(row.host.id, row.t.id), note(t("note.opened_on_mac")), again()) });
  // Every press of a button has already ended the reading, so the stop button only has to redraw.
  const readButton = (text, redraw) => on("voice") && (voice.reading()
    ? { name: t("button.stop_reading"), flags: MAIN, run: redraw }
    : { name: t("button.read_aloud"), run: () => (on("voice") ? (voice.read(text), redraw(), note(t("note.reading"))) : (redraw(), note(t("note.switched_off")))) });
  const root = (row) => row.t.worktreePath || row.host.store.projects.get(row.t.projectId)?.workspaceRoot;
  let again = () => {};
  const safe = (work) => void Promise.resolve().then(work).catch(() => say(t("log.page_failed")));

  // Runs an action and always says what became of it. The log only names the kind.
  // kind: log.action.* in locales/
  async function perform(kind, work, done, after = home, detail = "") {
    const mine = ++turn;
    page = null;
    try {
      await work();
      say(t("log.done", { action: t(`log.action.${kind}`) }));
      note(done, DONE, detail);
    } catch (error) {
      say(t("log.failed", { action: t(`log.action.${kind}`), reason: error.stale ? t("log.reason_stale") : error.off ? t("log.reason_off") : error.name }));
      failed(t(error.stale ? "note.changed_meanwhile" : error.off ? "note.switched_off" : "note.refused_by_t3"));
    }
    if (mine === turn && isOpen()) await after();
  }
  const stale = () => Object.assign(new Error("outdated"), { stale: true });
  const actions = (row) => {
    if (!row.host.ready || !row.host.actions) throw stale();
    return row.host.actions;
  };
  const need = (feature) => {
    if (!on(feature)) throw Object.assign(new Error("switched off"), { off: true });
  };
  // The only way to change anything on T3. Hidden buttons are not enough, so the switch is checked right before sending.
  async function act(row, name, ...args) {
    // A reason in free words is an instruction to the agent. A plain no and the fixed reasons always work.
    // Fixed reasons come as { fixed: code }, spoken ones as text. Only the codes decide, never the words.
    const fixed = name === "decline" && REASONS.includes(args[2]?.fixed);
    if (fixed) args[2] = t(`reasons.${args[2].fixed}.text`);
    const instructs = name === "decline" && args[2] !== undefined && !fixed;
    const feature = instructs ? "send" : NEEDS[name];
    if (feature !== null) need(feature);
    return actions(row)[name](...args);
  }
  // New agents always ask first, whatever rights the last one had.
  const launch = (row, task) => act(row, "launch", { ...task, runtimeMode: "approval-required" });
  // What the rules say, minus what the settings switch off.
  const judge = (projection, requestId, folder) => {
    const a = approvalOf(projection, requestId, folder, i18n);
    if (!a?.ok) return a;
    return on("approve") ? narrow(a, config.approvals) : { ...a, ok: false, off: true, why: "limits.off_approve" };
  };

  const reasonOf = (a) => t(a.why, { kinds: a.kinds?.map((kind) => t(`kinds.${kind}`)).join(", ") });

  // Gets the full state and draws it, unless something else was chosen in the meantime.
  async function load(ref, draw) {
    const mine = ++turn;
    page = null;
    again = () => load(ref, draw);
    let row = current(ref), projection;
    try {
      if (!row) throw stale();
      projection = await actions(row).projection(ref.threadId);
    } catch {
      if (mine === turn && isOpen()) (failed(t("note.agent_unreachable")), home());
      return;
    }
    row = current(ref);
    if (mine !== turn || !isOpen()) return;
    if (!row) return home();
    try {
      learnSubs(row.host, ref.threadId, projection);
      await draw(row, projection);
    } catch {
      say(t("log.page_failed"));
      failed(t("note.cannot_show"));
      home();
    }
  }

  const openThread = (ref) => load(ref, (row, projection) => {
    const request = row.t.pendingRuntimeRequest;
    if (request?.kind === "user_input") return questionPage(row, projection, request, 0, {});
    if (request) return approvalPage(row, projection, request);
    if (!origin && subsOf(row).some(isActive)) return subsPage(ref);
    return ownPage(row, projection);
  });
  const ownPage = (row, projection) => (row.status === "run" ? runPage(row, projection) : resultPage(row, projection, 0));

  // Who is working for this agent right now? Only from the stream, so the list stays current without loading again.
  function subsPage(ref, all = false) {
    const row = current(ref);
    if (!row) return home();
    turn++;
    origin = ref;
    again = () => subsPage(ref, all);
    const subs = subsOf(row), active = subs.filter(isActive), ended = subs.filter((s) => !isActive(s));
    const broken = ended.filter((s) => s.status === "err").length;
    const count = (status) => active.filter((s) => s.status === status).length;
    const list = [...active, ...(all ? ended : ended.slice(0, 3))].slice(0, MAX_ROWS);
    const request = row.t.pendingRuntimeRequest?.id;
    show({
      ...face(row), sub: [count("wait") && t("count.waiting_for_you", { count: count("wait") }), t("count.working", { count: count("run") }), broken && t("count.failed", { count: broken }), t("count.done", { count: ended.length - broken })].filter(Boolean).join(", "),
      text: list.length ? "" : t("page.subs_none"),
      rows: list.map((s) => ({ g: agentOf(s.t.providerInstanceId), s: s.status, t: cleanText(s.t.title, 90), ...labelsOf(s, i18n), m: Math.max(0, Math.min(99999, Math.floor((now() - s.since) / 60_000))), k: s.kind })),
      targets: list.map(refOf),
      buttons: [
        { name: t("button.main_agent"), flags: MAIN, run: () => load(ref, ownOrRequest) },
        ended.length > 3 && { name: all ? t("button.show_less") : t("button.show_done", { count: ended.length }), run: () => subsPage(ref, !all) },
        macButton(row),
      ],
      follow: {
        ref, keyOf: listKey, key: listKey(row),
        redraw: () => (current(ref).t.pendingRuntimeRequest?.id ?? request) === request ? subsPage(ref, all) : openThread(ref),
      },
    }, () => subsPage(ref, all));
  }
  // with the minute, so the times are right
  const listKey = (row) => [stateKey(row), Math.floor(now() / 60_000), ...subsOf(row).map((s) => `${s.t.id} ${s.label} ${s.until ?? s.days} ${s.t.title}`)].join("|");
  const ownOrRequest = (row, projection) => (row.t.pendingRuntimeRequest ? openThread(refOf(row)) : ownPage(row, projection));

  // After a decision straight to the next open request, otherwise back to the overview.
  function nextDecision() {
    origin = null;
    const next = waiting().find((r) => !skipped.has(r.t.pendingRuntimeRequest.id));
    if (next) return openThread(refOf(next));
    skipped = new Set();
    home();
  }
  const later = (request) => ({ name: t("button.later"), run: () => (skipped.add(request.id), nextDecision()) });

  function approvalPage(row, projection, request) {
    const a = judge(projection, request.id, root(row));
    const ref = refOf(row), same = () => approvalPage(row, projection, request);
    if (!a) {
      return show({ ...face(row), sub: t("sub.wants_something"), text: t("page.request_on_computer"), buttons: [macButton(row), later(request)], follow: { ref, key: stateKey(row) } }, same);
    }
    const approve = () => perform("approve", async () => {
      const fresh = current(ref);
      if (fresh?.t.pendingRuntimeRequest?.id !== request.id) throw stale();
      const check = judge(await actions(fresh).projection(ref.threadId), request.id, root(fresh));
      if (check?.off) throw Object.assign(new Error("switched off"), { off: true });
      if (!check?.ok || check.shown !== a.shown || !isOpen()) throw stale();
      skipped.add(request.id);
      await act(fresh, "approve", ref.threadId, request.id);
    }, t("note.approved"), nextDecision);
    show({
      ...face(row), sub: t(a.ok ? "sub.approve" : "sub.approve_on_computer", { ago: ago(now() - row.since) }),
      text: [a.ok ? "" : a.off ? reasonOf(a) : t("page.locked", { reason: reasonOf(a) }), t(REQUESTS[a.kind] ?? "page.request", { text: a.shown || t("page.unreadable") }), a.reason && t("page.reason", { text: a.reason }), t("page.task", { title: cleanText(row.t.title, 120) })].filter(Boolean).join("\n\n"),
      buttons: [
        a.ok ? { name: t("button.approve"), flags: HOLD | MAIN, run: approve } : macButton(row, MAIN),
        { name: t("button.decline"), run: () => declinePage(row, request, a.feedback) },
        { name: t("button.last_steps"), run: () => load(ref, runPage) },
        a.ok && macButton(row),
        subsButton(row),
        listButton(row),
        later(request),
      ],
      follow: { ref, key: stateKey(row) },
    }, same);
  }

  function declinePage(row, request, feedback) {
    const ref = refOf(row);
    const decline = (why) => perform("decline", async () => {
      const fresh = current(ref);
      if (fresh?.t.pendingRuntimeRequest?.id !== request.id) throw stale();
      skipped.add(request.id);
      await act(fresh, "decline", ref.threadId, request.id, why);
    }, t("note.declined"), nextDecision, t("note.declined_detail"));
    show({
      ...face(row), ask: true, head: t("head.decline"), sub: t("sub.nothing_sent"), text: t(feedback ? "page.decline_with_reason" : "page.decline_plain"),
      buttons: [
        { name: t("button.confirm_no"), flags: MAIN, run: () => decline() },
        ...(feedback ? REASONS.map((fixed) => ({ name: t(`reasons.${fixed}.name`), hint: t(`reasons.${fixed}.hint`), run: () => decline({ fixed }) })) : []),
        feedback && on("send") && canRecord() && { name: t("button.speak_reason"), hint: t("hint.speak_reason"), flags: MIC, spoken: (text) => confirmText(row, text, "button.send_reason", () => decline(text), ref) },
        { name: t("button.back_unsent"), run: () => openThread(ref) },
      ],
      follow: { ref, key: stateKey(row) },
    }, () => declinePage(row, request, feedback));
  }

  function questionPage(row, projection, request, index, answers) {
    const questions = questionsOf(projection, request.id);
    const ref = refOf(row);
    const follow = { ref, key: stateKey(row) }, same = () => questionPage(row, projection, request, index, answers);
    if (!questions?.length) return show({ ...face(row), sub: t("sub.asks_something"), text: t("page.question_on_computer"), buttons: [macButton(row), later(request)], follow }, same);
    if (!on("answer")) {
      const text = [t("limits.off_answer"), ...questions.map((q) => `${readable(q.question)}\n${q.options.map((o) => `- ${readable(o.label)}`).join("\n")}`)].join("\n\n");
      return show({ ...face(row), sub: t("sub.answer_on_computer"), text, buttons: [macButton(row, MAIN), later(request)], follow }, same);
    }
    if (index >= questions.length) return answerPage(row, projection, request, questions, answers);
    const q = questions[index];
    const chosen = answers[q.id] ?? [];
    const go = (value) => questionPage(row, projection, request, index + 1, { ...answers, [q.id]: value });
    const room = q.multiSelect ? 5 : 6;
    const options = q.options.slice(0, room);
    const value = (o) => o.value ?? o.label;
    const pick = (o) => {
      if (!q.multiSelect) return go([value(o)]);
      const set = chosen.includes(value(o)) ? chosen.filter((v) => v !== value(o)) : [...chosen, value(o)];
      questionPage(row, projection, request, index, { ...answers, [q.id]: set });
    };
    const lines = options.map((o, i) => `${i + 1}. ${readable(o.label)}${o.description && o.description !== o.label ? `: ${readable(o.description)}` : ""}`);
    show({
      ...face(row), sub: t(questions.length > 1 ? "sub.question_of" : "sub.question", { number: index + 1, count: questions.length, ago: ago(now() - row.since) }),
      text: [readable(q.question), lines.join("\n"), q.options.length > room && t("page.more_on_computer")].filter(Boolean).join("\n\n"),
      buttons: [
        ...options.map((o, i) => ({ name: `${i + 1}. ${o.label}`, flags: chosen.includes(value(o)) ? MAIN : 0, run: () => pick(o) })),
        q.multiSelect && chosen.length >= (q.minSelections ?? 1) && { name: t("button.go_on_with_these"), flags: MAIN, run: () => go(chosen) },
        q.allowCustomAnswer !== false && canRecord() && { name: t("button.speak_answer"), flags: MIC, spoken: (text) => confirmText(row, text, "button.answer_this", () => go([text]), ref) },
        options.length < 5 && macButton(row),
        { name: t("button.later"), run: later(request).run },
      ],
      follow,
    }, same);
  }

  function answerPage(row, projection, request, questions, answers) {
    const ref = refOf(row);
    const label = (q, v) => q.options.find((o) => (o.value ?? o.label) === v)?.label ?? v;
    const send = () => perform("answer", async () => {
      const fresh = current(ref);
      if (fresh?.t.pendingRuntimeRequest?.id !== request.id) throw stale();
      skipped.add(request.id);
      await act(fresh, "answer", ref.threadId, request.id, Object.fromEntries(questions.map((q) => [q.id, q.multiSelect ? answers[q.id] : answers[q.id][0]])));
    }, t("note.answered"), nextDecision);
    show({
      ...face(row), sub: t("sub.check_answers"),
      text: questions.map((q) => `${readable(q.question)}\n-> ${answers[q.id].map((v) => readable(label(q, v))).join(", ")}`).join("\n\n"),
      buttons: [{ name: t("button.send"), flags: HOLD | MAIN, run: send }, { name: t("button.choose_again"), run: () => questionPage(row, projection, request, 0, {}) }],
      follow: { ref, key: stateKey(row) },
    }, () => answerPage(row, projection, request, questions, answers));
  }

  // A subagent inside the thread only listens to its agent.
  const talkButton = (row) => on("send") && canRecord() && !isNative(row.t) && ({ name: t("button.speak"), flags: MIC, spoken: (text) => confirmText(row, text, "button.send", () => sendText(row, text), refOf(row)) });
  const sendText = (row, text) => perform("send", async () => {
    const fresh = current(refOf(row));
    if (!fresh) throw stale();
    await act(fresh, "send", row.t.id, text, fresh.status === "run" || fresh.status === "wait");
  }, t(row.status === "run" ? "note.queued" : "note.sent"));

  // name: key of the button that sends. The text stays word for word, whatever the language: it is what goes out.
  function confirmText(row, text, name, run, ref) {
    show({
      ...(row ? face(row) : { head: t("head.new_task") }), sub: t("sub.check_speech"), text: cleanBlock(text),
      buttons: [{ name: t(name), flags: HOLD | MAIN, run }, { name: t("button.discard"), run: () => (ref ? openThread(ref) : menu()) }],
    }, () => confirmText(row, text, name, run, ref));
  }

  const presetButton = (row) => on("send") && !isNative(row.t) && { name: t("button.preset"), run: () => presetPage(row) };
  const presetPage = (row) => show({
    ...face(row), sub: t("sub.preset"), text: t("page.preset"),
    buttons: [
      ...presets().slice(0, MAX_BUTTONS - 1).map((p) => ({ name: p.name, run: () => confirmText(row, p.text, "button.send", () => sendText(row, p.text), refOf(row)) })),
      { name: t("button.back"), run: () => openThread(refOf(row)) },
    ],
  }, () => presetPage(row));

  function runPage(row, projection) {
    const ref = refOf(row), running = row.status === "run";
    const { lines, last } = stepsOf(projection, i18n);
    const still = running && last && now() - last > 5 * 60_000 ? `${t("page.no_sign", { count: Math.floor((now() - last) / 60_000) })}\n\n` : "";
    const runId = row.t.activeRunId ?? row.t.latestRunId;
    show({
      ...face(row), sub: running ? t("sub.working", { ago: ago(now() - row.since) }) : t("sub.last_steps", { ago: ago(now() - row.since, "past") }),
      text: `${still}${t("page.task", { title: cleanText(row.t.title, 120) })}\n\n${lines.join("\n") || t("page.no_steps")}`,
      buttons: [
        talkButton(row),
        presetButton(row),
        { name: t("button.last_answer"), run: () => load(ref, (r, p) => resultPage(r, p, 0)) },
        running && { name: t("button.refresh"), run: () => load(ref, runPage) },
        subsButton(row),
        listButton(row),
        macButton(row),
        running && runId && on("stop") && { name: t("button.stop"), flags: HOLD, run: () => perform("stop", async () => {
          const fresh = current(ref);
          if (fresh?.status !== "run" || (fresh.t.activeRunId ?? fresh.t.latestRunId) !== runId) throw stale();
          await act(fresh, "stop", ref.threadId, runId);
        }, t("note.stopped")) },
        !running && { name: t("button.back"), run: () => load(ref, ownOrRequest) },
      ],
      follow: { ref, key: stateKey(row) },
    }, () => runPage(row, projection));
  }

  function resultPage(row, projection, part) {
    const ref = refOf(row), failed = row.t.status === "failed", limit = failed && row.t.lastErrorClass === "usage_limit";
    const reset = time(row.t.usageLimitResetAt), auto = row.t.limitRecovery?.autoResume && row.t.limitRecovery.runId === row.t.latestRunId;
    const subs = subsButton(row), list = listButton(row);
    const error = failed ? errorOf(projection, row.t, i18n) : "";
    const parts = paginate(resultOf(projection, i18n) || t("page.no_answer"), MAX_TEXT - 500);
    part = Math.min(part, parts.length - 1); // another language can need fewer
    const intro = [
      limit && (reset > now() ? [t("page.limit_until", { time: clock(reset) }), auto && t("page.limit_auto")].filter(Boolean).join(" ") : t("page.limit_over")),
      error && !limit && t("page.error", { text: cleanText(error, 400) }),
    ].filter(Boolean).join("\n");
    const resume = () => perform("resume", async () => {
      const fresh = current(ref);
      if (fresh?.t.latestRunId !== row.t.latestRunId || fresh.t.status !== "failed") throw stale();
      await act(fresh, "resume", ref.threadId, row.t.latestRunId);
    }, t("note.resumed"));
    const arm = () => perform("resume", async () => {
      const fresh = current(ref);
      if (fresh?.t.latestRunId !== row.t.latestRunId || fresh.t.status !== "failed") throw stale();
      await act(fresh, "resumeLater", ref.threadId, row.t.latestRunId, row.t.usageLimitResetAt);
    }, t("note.resumes_at", { time: clock(reset) }));
    show({
      ...face(row), sub: parts.length > 1 ? t("sub.part", { title: cleanText(row.t.title, 50), part: part + 1, parts: parts.length }) : cleanText(row.t.title, 50),
      text: [part === 0 && intro, parts[part]].filter(Boolean).join("\n\n"),
      buttons: [
        limit && reset <= now() && on("send") && { name: t("button.resume"), flags: HOLD | MAIN, run: resume },
        limit && reset > now() && !auto && on("send") && { name: t("button.resume_at", { time: clock(reset) }), flags: HOLD | MAIN, run: arm },
        part + 1 < parts.length && { name: t("button.read_on"), flags: MAIN, run: () => resultPage(row, projection, part + 1) },
        talkButton(row),
        presetButton(row),
        readButton(parts[part], () => resultPage(row, projection, part)),
        { name: t("button.last_steps"), run: () => load(ref, runPage) },
        subs,
        list,
        !limit && !subs && !list && on("newTask") && { name: t("button.opinion"), run: () => opinionPage(row, projection) },
        macButton(row),
      ],
      follow: { ref, key: stateKey(row) },
    }, () => resultPage(row, projection, part));
  }

  // The other provider checks the result in a thread of its own and asks before every change.
  function opinionPage(row, projection) {
    const other = agentOf(row.t.providerInstanceId) === "codex" ? "claude" : "codex";
    const model = [...row.host.store.threads.values()].filter((thread) => agentOf(thread.providerInstanceId) === other && thread.modelSelection)
      .sort((a, b) => time(b.updatedAt) - time(a.updatedAt))[0]?.modelSelection;
    const ref = refOf(row);
    const agent = agentName(other), text = t("opinion.prompt", { title: row.t.title, result: resultOf(projection, i18n).slice(0, 6000) });
    show({
      ...face(row), sub: t("sub.opinion"), text: t(model ? "page.opinion" : "page.opinion_missing", { agent }),
      buttons: [
        model && { name: t("button.ask_agent", { agent }), flags: HOLD | MAIN, run: () => perform("opinion", () =>
          launch(row, { projectId: row.t.projectId, title: t("opinion.title", { title: row.t.title }).slice(0, 100), text, modelSelection: model }), t("note.opinion", { agent })) },
        { name: t("button.back"), run: () => openThread(ref) },
      ],
    }, () => opinionPage(row, projection));
  }

  const listed = (list, max = 12) => list.slice(0, max).map((r) => `- ${cleanText(projectOf(r), 28)}: ${cleanText(r.t.title, 60)}`).join("\n") + (list.length > max ? `\n${t("page.more", { count: list.length - max })}` : "");
  const back = () => ({ name: t("button.back"), run: () => menu() });
  const info = (same, head, sub, text, buttons = []) => show({ head, sub, text, buttons: [...buttons, back()] }, same);
  const jump = (row) => ({ name: cleanText(projectOf(row), 26), run: () => openThread(refOf(row)) });

  function menu() {
    turn++;
    origin = null;
    const all = rows(), count = (s) => (s === "wait" ? waitingRows(all) : all.filter((r) => r.status === s)).length;
    again = menu;
    const lost = hosts.filter((h) => !h.ready);
    show({
      head: t("head.menu"), sub: t("sub.time", { time: clock(now()) }), status: count("wait") ? "wait" : "done",
      text: [t("page.menu", { waiting: t("count.waiting_for_you", { count: count("wait") }), working: t("count.working", { count: count("run") }), done: t("count.done_unread", { count: count("done") }) }), lost.length && t("page.not_connected", { names: lost.map((h) => h.label).join(", ") })].filter(Boolean).join("\n\n"),
      buttons: [
        { name: count("wait") ? t("button.decisions_count", { count: count("wait") }) : t("button.decisions"), flags: count("wait") ? MAIN : 0, run: () => (skipped = new Set(), count("wait") ? nextDecision() : nothingPage()) },
        on("newTask") && canRecord() && { name: t("button.new_task"), run: taskPage }, // the task can only be spoken
        { name: t("button.away"), run: awayPage },
        { name: t("button.short_time"), run: timePage },
        { name: t("button.evening"), run: eveningPage },
        { name: t("button.computers"), run: machinesPage },
        on("stop") && { name: t("button.stop_all"), run: stopAllPage },
      ],
    }, menu);
  }
  const nothingPage = () => info(nothingPage, t("head.decisions"), "", t("page.no_decisions"));

  function taskPage() {
    const recent = new Map();
    for (const r of rows().filter((x) => x.host.ready && x.t.modelSelection).sort(byActivity(now()))) {
      const key = `${r.host.id} ${r.t.projectId}`;
      if (r.host.store.projects.has(r.t.projectId) && !recent.has(key)) recent.set(key, r);
    }
    show({
      head: t("head.new_task"), sub: t("sub.which_project"), text: t("page.new_task"),
      buttons: [...[...recent.values()].slice(0, 7).map((r) => ({ name: projectOf(r), run: () => speakTask(r) })), back()],
    }, taskPage);
  }
  const speakTask = (r) => {
    const agent = agentName(agentOf(r.t.providerInstanceId)), { model } = r.t.modelSelection;
    const start = (text) => () => perform("new_task", () => launch(r, {
      projectId: r.t.projectId, title: cleanText(text, 60), text, modelSelection: r.t.modelSelection,
    }), t("note.task_started"));
    show({
      head: projectOf(r), sub: t("sub.new_task"), agent: agentOf(r.t.providerInstanceId), status: "done", text: t("page.speak_task", { agent, model }),
      buttons: [canRecord() && { name: t("button.speak"), flags: MIC | MAIN, spoken: (text) => confirmText(null, text, "button.start_task", start(text)) }, { name: t("button.other_project"), run: taskPage }, back()],
    }, () => speakTask(r));
  };

  function awayPage() {
    const since = awaySince, news = rows().filter((r) => r.since >= since && ["wait", "err", "done"].includes(r.status)).sort((a, b) => b.since - a.since);
    const group = (status, title) => {
      const list = news.filter((r) => r.status === status);
      return list.length ? `${title}\n${listed(list, 6)}` : "";
    };
    info(awayPage, t("head.away"), t("sub.away_since", { time: clock(since) }), [group("wait", t("page.away_waiting")), group("err", t("page.away_failed")), group("done", t("page.away_done"))].filter(Boolean).join("\n\n") || t("page.away_nothing"), news.slice(0, 6).map(jump));
  }

  function timePage() {
    const cost = { wait: 1, done: 3, err: 5 };
    const plan = (minutes) => {
      let left = minutes;
      const list = rows().filter((r) => cost[r.status] && now() - r.since < 7 * 86_400_000)
        .sort((a, b) => cost[a.status] - cost[b.status] || b.since - a.since)
        .filter((r) => left >= cost[r.status] && ((left -= cost[r.status]), true));
      info(() => plan(minutes), t("head.minutes", { count: minutes }), t("sub.fits"), list.length ? listed(list) : t("page.nothing_to_do"), list.slice(0, 6).map(jump));
    };
    info(timePage, t("head.short_time"), "", t("page.short_time"), [5, 15, 30].map((m) => ({ name: t("button.minutes", { count: m }), run: () => plan(m) })));
  }

  function eveningPage() {
    const midnight = new Date(now()).setHours(0, 0, 0, 0);
    const today = rows().filter((r) => time(r.t.latestRunCompletedAt) >= midnight && r.t.status === "completed");
    const open = rows().filter((r) => ["wait", "run"].includes(r.status) || (r.status === "err" && r.since >= midnight));
    const text = t("page.evening", { done: today.length, doneList: listed(today.sort(byActivity(now())), 8), open: open.length, openList: listed(open, 8) });
    info(eveningPage, t("head.evening"), t("sub.evening"), text, [readButton(text, eveningPage)]);
  }

  const machinesPage = () => info(machinesPage, t("head.computers"), t("sub.computers"), [...hosts.map((h) => {
    const list = listRows([h], now()), count = (s) => list.filter((r) => r.status === s).length;
    return h.ready ? t("page.computer_connected", { name: h.label, waiting: t("count.waiting", { count: count("wait") }), working: t("count.working", { count: count("run") }) }) : t("page.computer_unreachable", { name: h.label });
  }), ...unconfirmed().map((name) => t("page.computer_unconfirmed", { name }))].join("\n"));

  function stopAllPage() {
    const canStop = (r) => r.status === "run" && r.host.ready && (r.t.activeRunId ?? r.t.latestRunId);
    const agents = rows().filter(canStop), subs = rows().flatMap((r) => r.subs).filter((s) => s.kind === SUB.task && canStop(s));
    const running = [...agents, ...subs];
    if (!running.length) return info(stopAllPage, t("head.stop_all"), "", t("page.stop_nobody"));
    const targets = running.map((r) => ({ ref: refOf(r), runId: r.t.activeRunId ?? r.t.latestRunId }));
    let stopped = 0;
    const count = [agents.length !== 0 && t("count.agents", { count: agents.length }), subs.length !== 0 && t("count.subs", { count: subs.length })].filter(Boolean).join(", ");
    show({ ask: true, status: "err", head: t("head.stop_all_ask"), sub: count, text: t("page.stop_all", { list: listed(running, 4) }), buttons: [{ name: t("button.stop_listed"), flags: MAIN, run: () => perform("stop_all", async () => {
      need("stop");
      // only exactly the runs from the preview
      const results = await Promise.allSettled(targets.map(async ({ ref, runId }) => {
        const fresh = current(ref);
        if ((fresh?.t.activeRunId ?? fresh?.t.latestRunId) !== runId) return;
        await act(fresh, "stop", ref.threadId, runId);
        stopped++;
      }));
      const broken = results.filter((r) => r.status === "rejected").map((r) => r.reason);
      if (broken.length) throw broken.every((error) => error.off) ? broken[0] : new Error("partly");
    }, t("note.all_stopped")) }, back()] }, stopAllPage);
  }

  async function finishRecording() {
    const { capture, button, retry } = recording;
    recording = null;
    const mine = ++turn;
    const moment = () => show({ head: t("head.moment"), sub: t("sub.transcribing"), text: t("page.transcribing"), buttons: [] }, moment);
    moment();
    let text = "";
    try {
      text = await capture.finish();
    } catch {
      say(t("log.speech_failed"));
    }
    if (mine !== turn || !isOpen()) return;
    if (!canRecord()) return note(t("note.switched_off")), home();
    if (text) return button.spoken(text);
    note(t("note.not_understood"), FAILED, t("note.not_understood_detail"));
    retry();
  }

  // Counts like every other action of the display. A language that cannot be saved is not used either.
  function changeLanguage(code) {
    const before = i18n.language;
    if (!LANGUAGES.includes(code) || code === before) return;
    if (!CONTROLS.some(on)) return note(t("note.switched_off"));
    try {
      i18n.set(code);
      saveLanguage(code);
    } catch (error) {
      i18n.set(before);
      say(error.message);
      return note(t("note.language_not_saved"));
    }
    config.language = code;
    languageChanged();
    if (!recording) page?.same();
  }

  return {
    get page() { return page; },
    home,
    // Locking throws everything away. After that begins the time that "While you were away" means.
    lock() {
      close();
      awaySince = now();
      again = () => {};
      skipped = new Set();
    },
    // After every change from T3: does the open page still fit?
    changed() {
      if (!page?.follow || recording) return;
      const row = current(page.follow.ref);
      if (!row) return home();
      const { ref, key, keyOf = stateKey, redraw = () => openThread(ref) } = page.follow;
      if (keyOf(row) !== key) safe(redraw);
    },
    fromBoard(line) {
      if (!isOpen()) return;
      if (recording && !canRecord()) dropRecording();
      if (line[0] === "#") return void recording?.capture.add(line.slice(1));
      const [, language] = /^@lang ([A-Za-z-]{2,5})$/.exec(line) ?? [];
      if (language) return safe(() => changeLanguage(language));
      if (line === "@close") return close();
      if (line === "@menu") return menu();
      if (line === "@end") return recording ? safe(finishRecording) : undefined;
      if (line === "@drop") {
        const retry = recording?.retry;
        dropRecording();
        return retry?.();
      }
      const [, nonce, place] = /^@row (\d{1,10}) (\d{1,2})$/.exec(line) ?? [];
      if (nonce) {
        const ref = Number(nonce) === page?.nonce && page.targets[Number(place)];
        if (!ref) return;
        page = null;
        return safe(() => openThread(ref));
      }
      const [, word, first, second] = /^@(open|act|rec) (\d{1,10})(?: (\d))?$/.exec(line) ?? [];
      if (word === "open" && second === undefined) {
        const ref = keys.find(Number(first));
        origin = null;
        return ref ? safe(() => openThread(ref)) : undefined;
      }
      // A page number counts only for the page on the display right now, and only once.
      if (!word || second === undefined || !page || Number(first) !== page.nonce) return;
      const button = page.buttons[Number(second)];
      if (!button || Boolean(button.flags & MIC) !== (word === "rec")) return;
      if (word === "rec") {
        if (!canRecord()) return;
        const saved = page;
        dropRecording();
        recording = { button, capture: voice.record(), cancel: () => {}, retry: saved.same };
        recording.cancel = recording.capture.cancel;
        return;
      }
      page = null;
      voice.quiet();
      safe(() => button.run());
    },
  };
}
