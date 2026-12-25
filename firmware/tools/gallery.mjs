#!/usr/bin/env node
// Makes all pictures in docs/images/ and the page docs/figures.md. Usage: node firmware/tools/gallery.mjs
// It runs the real ui.c on the Mac, so it needs no display, but LVGL and ESP-IDF as ui.test.mjs does, and ffmpeg for the GIF.
// Every agent, project and computer in the pictures is made up.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validate } from "../../bridge/config.mjs";
import { createDesk } from "../../bridge/desk.mjs";
import { createFilter } from "../../bridge/filter.mjs";
import { createI18n } from "../../bridge/i18n.mjs";
import { applyItems, buildFrame, createKeys, createStore } from "../../bridge/state.mjs";
import { buildUi, noUi } from "./host.mjs";
import { encode, fromRgb565, place } from "./picture.mjs";

export const DOCS = new URL("../../docs/", import.meta.url).pathname;
const i18n = createI18n("en-US"), { t } = i18n;

// ---- Made-up agents ----
const NOW = Date.parse("2026-06-01T10:00:00Z"); // fixed, so every run gives the same pictures
const at = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
const working = (minutes) => ({ status: "running", latestRunId: "run", activityRunStartedAt: at(minutes) });
const done = (minutes) => ({ status: "completed", latestRunId: "run", latestRunCompletedAt: at(minutes) });
const failed = (minutes) => ({ status: "failed", latestRunId: "run", latestRunCompletedAt: at(minutes) });
const asks = (kind, minutes) => ({ pendingRuntimeRequest: { id: "request", kind, createdAt: at(minutes) } });
const claude = "claudeAgent", codex = "codex", other = "opencode";
const COMPUTERS = [["MacBook", [
  ["Client project", "Prepare the release", claude, asks("command", 4)],
  ["Website", "Choose colors for the home page", codex, asks("user_input", 1)],
  ["Web shop", "Rebuild the search with tests", claude, working(12)],
  ["Recipes", "Shopping list sorted", claude, done(3)],
  ["Notes", "Tidy up the filing", other, { updatedAt: at(50) }],
]], ["Studio", [
  ["Travel map", "Draw the route and the stops", codex, working(75)],
  ["Invoices", "Export canceled", codex, failed(30)],
  ["Photo archive", "Find duplicates in the 2025 folder", other, working(8)],
  ["Languages", "Translate the help pages into Spanish", claude, { updatedAt: at(180) }],
]]];
const SUBS_OF = "Web shop";
const SUBS = [
  ["Write tests for the search", claude, working(9)],
  ["Compare two search libraries", codex, working(6)],
  ["Read the old search code", claude, done(10)],
  ["List all pages with a search field", other, done(11)],
];
const QUESTION = { id: "q", question: "Which colors should the home page get?", options: [
  { label: "Dark blue", description: "calm, white text" }, { label: "Sand", description: "light, dark text" }, { label: "Keep it", description: "change nothing" },
] };

// The Mac side as in bridge.mjs, without T3: all it can do is write lines for the display.
function createMac(command) {
  const shared = { lineage: {}, status: "idle", createdAt: at(12), updatedAt: at(5) };
  const projection = async () => ({
    turnItems: [
      { type: "approval_request", ordinal: 1, requestId: "request", requestKind: "command", prompt: command, nativeItemRef: { driver: claude, nativeId: "native" } },
      { type: "user_input_request", ordinal: 2, requestId: "request", questions: [QUESTION] },
    ],
    runtimeRequests: [{ id: "request", status: "pending", responseCapability: { type: "live", supportsFeedback: true } }],
  });
  const hosts = COMPUTERS.map(([device, agents]) => {
    const store = createStore();
    const threads = agents.map(([project, title, providerInstanceId, more]) => ({ ...shared, id: project, projectId: project, title, providerInstanceId, ...more }));
    if (agents.some(([project]) => project === SUBS_OF)) {
      const lineage = { parentThreadId: SUBS_OF, relationshipToParent: "subagent" };
      SUBS.forEach(([title, providerInstanceId, more]) => threads.push({ ...shared, id: title, projectId: SUBS_OF, title, providerInstanceId, lineage, ...more }));
    }
    const projects = agents.map(([title]) => ({ id: title, title, workspaceRoot: "/demo/project" }));
    applyItems(store, [{ kind: "snapshot", snapshot: { projects, threads } }]);
    return { id: device, tag: "", label: device, device, ready: true, store, actions: { projection } };
  });
  const keys = createKeys(), sent = [], filter = createFilter({ hosts, isOpen: () => true });
  const desk = createDesk({
    config: validate({ language: "en-US" }), i18n, hosts, keys, voice: { available: true, quiet() {}, reading: () => false },
    now: () => NOW, random: () => 1, send: (line) => sent.push(line.trim()), isOpen: () => true, openOnMac() {},
  });
  return {
    list: (lock = 2) => buildFrame(hosts, { host: "MacBook", now: NOW, lock, keyOf: keys.keyOf, filter, i18n }).trim(),
    // The page behind the tile of this project
    async page(project) {
      const host = hosts.find((h) => h.store.threads.has(project));
      sent.length = 0;
      desk.fromBoard(`@open ${keys.keyOf({ host, t: { id: project } })}`);
      for (let i = 0; i < 100 && !sent.length; i++) await new Promise((r) => setTimeout(r, 5));
      if (!sent.length || JSON.parse(sent.at(-1)).y !== "d") throw new Error(`no page for ${project}`);
      return sent.at(-1);
    },
  };
}

// ---- The display ----
// The stored look, one byte each, see s_look in ui.c: sleep, world, set, typo, corner, tone, layout, version
const NEW = "0300010001000001";        // as on a new display: Lagoon, Chubby, Large
const LARGE = "0304010401000001";      // Cyber, Barlow, Large
const TECHNICAL = "0304010401000101";  // Cyber, Barlow, Technical
// The pictures at the top of the README, to show how different it can look
const TITLE = "0304060401000101";       // Cyber, Classic, Barlow, Technical
const THEMES = {
  "theme-monsters": LARGE,
  "theme-treats": "0303050001000001",   // Jellyfish, Treats, Chubby, Large
  "theme-space": "0301030401010101",    // Deep sea, calm, Space, Barlow, Technical
  "theme-sea": "0302020301010001",      // Algae, calm, Sea, Large
};
const CYBER = 4, BARLOW = 4;

function run(program, lines, look = TECHNICAL) {
  const input = lines.flat(Infinity).map((line) => `${line}\n`).join("");
  return execFileSync(program, ["", look], { input, encoding: "utf8", stdio: "pipe", maxBuffer: 1 << 26 });
}

async function screens(program, dir) {
  const raw = join(dir, "screen"), mac = createMac("npm run build && npm test"), forced = createMac("git push --force origin main");
  const shot = (lines, look) => {
    run(program, [mac.list(), "!wait 800", lines, `!shot ${raw}`], look);
    return fromRgb565(readFileSync(raw), 800, 480);
  };
  return {
    list: shot([]),
    approval: shot([await mac.page("Client project")]),
    locked: shot([await forced.page("Client project")]),
    question: shot([await mac.page("Website")]),
    subs: shot([await mac.page(SUBS_OF)]),
    filter: shot([`!tap ${t("board.filter")}`]),
    look: shot([`!tap ${t("board.look")}`]),
    sleep: shot(["!press 640 20"]),
    lock: shot([mac.list(1), "!press 400 240"]),
    "layout-large": shot([], NEW),
    ...Object.fromEntries(Object.entries(THEMES).map(([name, look]) => [name, shot([], look)])),
    main: shot([], TITLE), // for title.png and social.png, no file of its own
  };
}

// ---- Drawings ----
const KINDS = ["Claude", "Codex", "Other agents"];
const STATES = ["Waiting", "Error", "Working", "Done", "Idle"]; // in the order of agent_status_t
const SHOWN = [2, 0, 3, 1, 4]; // the order in the pictures
const PAPER = "020a12", INK = "e9faff", SOFT = "9fcbdd";

const paper = (w, h, color = PAPER) => `!paper ${w} ${h} ${color}`;
const rect = (x, y, w, h, color) => `!rect ${x} ${y} ${w} ${h} ${color}`;
const text = (x, y, w, align, size, color, words, { font = BARLOW, face = 0 } = {}) => `!text ${x} ${y} ${w} ${align} ${font} ${face} ${size} ${color} ${words}`;
const figure = (x, y, { set, kind, status, tick = -1, scale, zoom = 1, on }) => `!figure ${x} ${y} ${set} ${kind} ${status} ${tick} ${scale} ${zoom} ${on}`;

function looksOf(program) {
  const looks = { font: [], world: [] };
  for (const line of run(program, ["!looks"]).trim().split("\n")) {
    const [, word, rest] = /^(\w+) (.*)$/.exec(line);
    if (word === "font") looks.font.push(rest);
    else if (word === "world") looks.world.push({ name: rest, tones: [] });
    else {
      const [ground, ink, soft, ...colors] = rest.split(" ");
      looks.world.at(-1).tones.push({ ground, ink, soft, status: STATES.map((_, i) => ({ tile: colors[i * 3], stage: colors[i * 3 + 1], word: colors[i * 3 + 2] })) });
    }
  }
  return looks;
}

// The sets with the names of their figures, as looks.py writes them into looks.h
export function figureSets(header = readFileSync(new URL("../main/looks.h", import.meta.url), "utf8")) {
  const names = [...header.matchAll(/^ {8}\{0x.*\{ {3}\/\/ (\w+)$/gm)].map((m) => m[1]);
  const sets = ["monsters", "sea", "space", "ghosts", "treats", "classic"].map((id, i) => ({ id, name: t(`board.set_${id}`), figures: names.slice(i * 3, i * 3 + 3) }));
  if (names.length !== sets.length * 3) throw new Error("gallery.mjs does not know all sets in looks.h");
  return sets;
}

// One set: a row for each figure, a column for each state. ticks(status, kind) is the beat of the movement.
const SET_SIZE = [800, 600];
function setSheet(looks, set, ticks) {
  const colors = looks.world[CYBER].tones[0].status, names = figureSets()[set].figures;
  return [
    paper(...SET_SIZE),
    SHOWN.map((status, i) => text(i * 162, 4, 152, "c", 22, INK, STATES[status])),
    names.map((name, kind) => {
      const y = 36 + kind * 188;
      return [
        text(0, y, 800, "l", 22, SOFT, `${name} (${KINDS[kind].replace("Other", "other")})`),
        SHOWN.map((status, i) => {
          const on = colors[status].stage;
          return [rect(i * 162, y + 32, 152, 150, on), figure(i * 162 + 4, y + 35, { set, kind, status, tick: ticks(status, kind), scale: 4, zoom: 2, on })];
        }),
      ];
    }),
  ];
}
const STILL = [1, 20, 1, 5, 6]; // a typical beat of each state

// The movement over 40 beats of 0.4 s. The beats are chosen so that every state shows what it can do and the end leads back to the start.
export const BEATS = 40;
const START = [(kind) => kind, (kind) => 10 + kind * 8, (kind) => kind, (kind) => 35 + kind * 10, (kind) => 52 + kind * 8 + (kind === 1 ? 90 : 0)];

function allFigures(looks) {
  const status = 2, on = looks.world[CYBER].tones[0].status[status].stage;
  return [[800, 560], [paper(800, 560), figureSets().map(({ name, figures }, set) => {
    const x = set * 134;
    return [text(x, 4, 130, "c", 24, INK, name), figures.map((own, kind) => {
      const y = 40 + kind * 174;
      return [rect(x, y, 130, 130, on), figure(x + 5, y + 5, { set, kind, status, scale: 7, on }), text(x, y + 134, 130, "c", 20, SOFT, own)];
    })];
  })]];
}

function allColors(looks) {
  return [[800, 834], [
    paper(800, 834), [t("board.tone_bold"), t("board.tone_calm")].map((name, tone) => text(tone * 405, 4, 395, "l", 24, SOFT, name)),
    looks.world.map(({ name, tones }, set) => tones.map(({ ground, ink, status: colors }, tone) => {
      const x = tone * 405, y = 40 + set * 160;
      return [rect(x, y, 395, 150, ground), text(x + 9, y + 6, 370, "l", 24, ink, name), SHOWN.map((status, i) => {
        const left = x + 9 + i * 76, { tile, stage: on, word } = colors[status];
        return [
          rect(left, y + 42, 73, 100, tile), tone ? rect(left, y + 42, 3, 100, word) : [],
          rect(left + 6, y + 48, 61, 60, on), figure(left + 8, y + 50, { set, kind: i % 3, status, tick: STILL[status], scale: 3, on }),
          text(left, y + 115, 73, "c", 16, word, STATES[status], { face: 1 }),
        ];
      })];
    })),
  ]];
}

function allFonts(looks) {
  const { ground, ink, soft, status } = looks.world[CYBER].tones[0], height = looks.font.length * 100 - 8;
  return [[800, height], [paper(800, height), looks.font.map((name, font) => {
    const y = font * 100;
    return [
      rect(0, y, 800, 92, ground), text(20, y + 26, 200, "l", 32, status[2].tile, name, { font }),
      text(230, y + 12, 440, "l", 28, ink, "Client project", { font }), text(230, y + 52, 440, "l", 20, soft, "Prepare the release, 4 min", { font, face: 1 }),
      text(680, y + 8, 100, "c", 64, status[0].tile, "3", { font, face: 2 }),
    ];
  })]];
}

// The display in a plain drawn frame. It should look like a drawing and not like a photo.
const TABLE = "0a1822";
const frame = (x, y, w, h, edge) => [rect(x - edge - 4, y - edge - 4, w + 2 * edge + 8, h + 2 * edge + 8, "2a4556"), rect(x - edge, y - edge, w + 2 * edge, h + 2 * edge, "0a0e12")];
const title = () => [[1840, 1200], [paper(1840, 1200, TABLE), ...frame(120, 120, 1600, 960, 40)]];
function social(looks) {
  const status = 2, on = looks.world[CYBER].tones[0].status[status].stage;
  return [[1280, 640], [
    paper(1280, 640, TABLE), frame(440, 80, 800, 480, 20),
    text(40, 86, 360, "l", 64, INK, "Organics"), text(40, 154, 360, "l", 64, INK, "AI Table"),
    text(40, 250, 360, "l", 26, SOFT, "A touch display for the", { face: 1 }), text(40, 286, 360, "l", 26, SOFT, "coding agents in T3 Code", { face: 1 }),
    [0, 1, 2].map((kind) => [rect(40 + kind * 116, 370, 108, 108, on), figure(42 + kind * 116, 372, { set: 0, kind, status, scale: 6, on })]),
    text(40, 526, 360, "l", 20, SOFT, "Unofficial. Needs T3 Code.", { face: 1 }),
  ]];
}

// Draws everything: pictures by the name of their file, and the frames of the GIF.
export async function render() {
  const dir = mkdtempSync(join(tmpdir(), "gallery-")), raw = join(dir, "paper");
  try {
    const program = await buildUi(dir), looks = looksOf(program);
    const draw = ([[w, h], lines]) => {
      const out = run(program, [lines, `!save ${raw}`]);
      if (out) throw new Error(out);
      return fromRgb565(readFileSync(raw), w, h);
    };
    const { main, ...pictures } = await screens(program, dir);
    pictures.title = place(draw(title()), main, 120, 120, 2);
    pictures.social = place(draw(social(looks)), main, 440, 80);
    pictures.figures = draw(allFigures(looks));
    pictures.colors = draw(allColors(looks));
    pictures.fonts = draw(allFonts(looks));
    figureSets().forEach(({ id }, set) => (pictures[`figures-${id}`] = draw([SET_SIZE, setSheet(looks, set, (status) => STILL[status])])));
    const frames = Array.from({ length: BEATS }, (_, beat) => draw([SET_SIZE, setSheet(looks, 0, (status, kind) => START[status](kind) + beat)]));
    return { pictures, frames };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

function gif(frames) {
  const colors = "split[a][b];[a]palettegen=reserve_transparent=0[p];[b][p]paletteuse=dither=none:diff_mode=rectangle";
  const from = ["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", SET_SIZE.join("x"), "-r", "2.5", "-i", "-"];
  return execFileSync("ffmpeg", ["-v", "error", ...from, "-filter_complex", colors, "-f", "gif", "-"], { input: Buffer.concat(frames.map((f) => f.rgb)), maxBuffer: 1 << 26 });
}

// ---- docs/figures.md ----
export function figuresPage(sets = figureSets()) {
  const worlds = ["lagoon", "deep_sea", "algae", "jellyfish", "cyber"].map((id) => t(`board.world_${id}`)).join(", ").replace(/, (?=\w+$)/, " and ");
  const table = (...rows) => [rows[0], rows[0].map(() => "---"), ...rows.slice(1)].map((row) => `| ${row.join(" | ")} |`).join("\n");
  const names = (figures) => `${figures[0]} for Claude, ${figures[1]} for Codex and ${figures[2]} for other agents`;
  return `<!-- Written by firmware/tools/gallery.mjs, do not edit by hand. -->
# Figures

Every agent on the display has a figure. The figure tells you which kind of agent it is, its movement tells you the state. There are ${sets.length} sets with three figures each. You choose the set on the display under Look, Figures.

${table(["Set", ...KINDS], ...sets.map((s) => [`[${s.name}](#${s.id})`, ...s.figures]))}

The kind comes from the provider in T3 Code: Claude if its identifier contains "claude", Codex if it contains "codex". Every other agent, for example opencode, gets the third figure. The display does not show the names of the figures. They come from \`firmware/looks/figuren.txt\`.

## States

![The three figures of the set Monsters, moving in the states working, waiting, done, error and idle](images/figures.gif)

${table(["State", "What the figure does", "Sign"],
    ["Working", "Steps from one foot to the other and blinks now and then", "none"],
    ["Waiting", "Hops, because it needs you", "exclamation mark"],
    ["Done", "Breathes with closed eyes, now and then opens them and hops twice", "check mark"],
    ["Error", "Stands on its head, now and then kicks its feet", "cross"],
    ["Idle", "Sleeps and breathes, now and then wakes up, looks around or taps its feet, and yawns", "a growing Z while it sleeps"])}

The color behind a figure depends on the state and on the colors you choose. These pictures use the colors Cyber in the tone Bold.
${sets.map((s) => `
## ${s.name}

![The set ${s.name}: ${names(s.figures)}, each in the states working, waiting, done, error and idle](images/figures-${s.id}.png)
`).join("")}
## Colors and fonts

Figures, colors and fonts can be combined as you like, in the same menu. Every color world has a bold and a calm tone.

![The five color worlds ${worlds}, each in the tones Bold and Calm, with the five states](images/colors.png)

![The seven fonts of the display, each with a project, a title and a number](images/fonts.png)

## Making the pictures again

The figures are text, 16 x 16 characters each, in \`firmware/looks/figuren.txt\`. After a change there run:

\`\`\`sh
python3 firmware/looks/looks.py
node firmware/tools/gallery.mjs
\`\`\`

The second command makes all pictures in \`docs/images/\` and this page. It runs the interface of the firmware on the Mac, so it needs no display. It does need a C compiler, ESP-IDF, LVGL (\`firmware/tools/fetch-vendor.sh\`) and ffmpeg.
`;
}

if (import.meta.main) {
  if (noUi) throw new Error(noUi);
  const { pictures, frames } = await render(), images = join(DOCS, "images");
  mkdirSync(images, { recursive: true });
  for (const [name, picture] of Object.entries(pictures)) writeFileSync(join(images, `${name}.png`), encode(picture));
  writeFileSync(join(images, "figures.gif"), gif(frames));
  writeFileSync(join(DOCS, "figures.md"), figuresPage());
  console.log(`${Object.keys(pictures).length + 1} pictures in docs/images, and docs/figures.md`);
}
