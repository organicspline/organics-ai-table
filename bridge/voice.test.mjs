import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { inTailnet, trusted } from "./peers.mjs";
import { validate } from "./config.mjs";
import { createI18n } from "./i18n.mjs";
import * as speech from "./voice.mjs";
import { level } from "./voice.mjs";

// Never starts "say", not even for the list of voices.
const createVoice = (options) => speech.createVoice({ i18n: createI18n("en-US"), voices: "", speak: () => assert.fail("read aloud"), ...options });

const tone = (seconds, height) => {
  const b = Buffer.alloc(seconds * 32_000);
  for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round(Math.sin(i / 8) * height) + 300, i * 2);
  return b;
};

test("a recording is converted as WAV and deleted afterwards", async () => {
  let seen;
  const voice = createVoice({ transcribe: async (file, dir) => {
    seen = { dir, head: readFileSync(file).toString("latin1", 0, 4), size: statSync(file).size, mode: statSync(dir).mode & 0o777 };
    return " Hallo \n Welt ";
  } });
  const r = voice.record();
  r.add(tone(1, 2000).toString("base64"));
  r.add("kein base64!");
  assert.equal(await r.finish(), "Hallo Welt");
  assert.deepEqual([seen.head, seen.size, seen.mode], ["RIFF", 32_044, 0o700]);
  assert.equal(existsSync(seen.dir), false);
});
test("no sound is left behind after an error either", async () => {
  let dir;
  const r = createVoice({ transcribe: async (_, d) => ((dir = d), Promise.reject(new Error("x"))) }).record();
  r.add(tone(1, 2000).toString("base64"));
  await assert.rejects(r.finish());
  assert.equal(existsSync(dir), false);
});
test("quitting during the transcription leaves neither the sound nor a listening Whisper", async () => {
  const place = mkdtempSync(join(tmpdir(), "table-voice-")), note = join(place, "note");
  const whisper = executable(place, `echo "$$ $1" > "${note}.new"\nmv "${note}.new" "${note}"\nexec sleep 30\n`);
  const program = `
    import { createVoice, discardAtExit } from ${JSON.stringify(new URL("voice.mjs", import.meta.url).href)};
    const voice = createVoice({ i18n: { language: "en-US" }, voices: "", whisper: ${JSON.stringify(whisper)} });
    discardAtExit(voice);
    const recording = voice.record();
    recording.add(${JSON.stringify(tone(1, 2000).toString("base64"))});
    await recording.finish();`;
  for (const name of ["SIGTERM", "SIGINT", "SIGHUP"]) {
    const child = spawn(process.execPath, ["--input-type=module", "-e", program], { stdio: "inherit" });
    const ended = once(child, "exit");
    for (let i = 0; i < 200 && !existsSync(note); i++) await new Promise((r) => setTimeout(r, 25));
    const [, pid, file] = /^(\d+) (.+)\n$/.exec(readFileSync(note, "utf8"));
    assert.ok(existsSync(file));
    child.kill(name);
    await ended;
    assert.equal(existsSync(dirname(file)), false, `${name}: the sound is still there`);
    const runs = () => {
      try { return process.kill(Number(pid), 0); } catch { return false; }
    };
    for (let i = 0; i < 40 && runs(); i++) await new Promise((r) => setTimeout(r, 25));
    assert.equal(runs(), false, `${name}: Whisper still runs`);
    rmSync(note);
  }
  rmSync(place, { recursive: true });
  assert.match(readFileSync(new URL("bridge.mjs", import.meta.url), "utf8"), /^discardAtExit\(voice\);$/m);
});
test("silence and recordings that are too short do not go to the transcription", async () => {
  assert.equal(level(tone(1, 10)), null);
  assert.equal(level(tone(0.2, 5000)), null);
  assert.equal(level(Buffer.alloc(0)), null);
  const r = createVoice({ transcribe: async () => "erfunden" }).record();
  assert.equal(await r.finish(), "");
});
test("a recording is limited to a good minute, quiet ones are raised", () => {
  const out = level(tone(1, 200));
  assert.ok(Math.max(...new Int16Array(out.buffer, out.byteOffset, out.length / 2)) > 3000);
});
test("access goes only to addresses in the tailnet", () => {
  for (const u of ["https://home.tail0.ts.net", "https://home.tail0.ts.net:8443", "http://100.99.1.2:3773"]) assert.equal(trusted(u), true, u);
  for (const u of ["http://home.tail0.ts.net", "https://fremd.example", "http://192.168.1.2:3773", "http://101.1.1.1", "https://ts.net", "https://a.b.ts.net.fremd.example", "https://x@home.tail0.ts.net", "ftp://home.tail0.ts.net", "", "http://100.1.1.1"]) assert.equal(trusted(u), false, u);
});
test("the address must belong to a device in the running tailnet", () => {
  const status = { BackendState: "Running", Peer: { a: { DNSName: "home.tail0.ts.net.", TailscaleIPs: ["100.99.1.2", "fd7a::1"] } } };
  for (const u of ["https://home.tail0.ts.net:8443", "http://100.99.1.2:3773"]) {
    assert.equal(inTailnet(u, status), true, u);
    assert.equal(inTailnet(u, { ...status, BackendState: "Stopped" }), false, u);
    assert.equal(inTailnet(u, null), false, u);
    assert.equal(inTailnet(u, { BackendState: "Running" }), false, u);
  }
  for (const u of ["https://weg.tail0.ts.net", "http://100.99.1.3:3773", "https://fremd.example"]) assert.equal(inTailnet(u, status), false, u);
});
test("reading counts as ended after a stop or at the end of the text, an old reader does not end a new one", () => {
  const readers = [];
  const voice = createVoice({ speak: () => {
    const r = { kill: () => (r.killed = true), on: (_, f) => (r.end = f) };
    readers.push(r);
    return r;
  } });
  assert.equal(voice.reading(), false);
  voice.read("eins");
  assert.equal(voice.reading(), true);
  voice.read("zwei");
  assert.ok(readers[0].killed);
  readers[0].end();
  assert.equal(voice.reading(), true);
  readers[1].end();
  assert.equal(voice.reading(), false);
  voice.read("drei");
  voice.quiet();
  assert.ok(readers[2].killed);
  assert.equal(voice.reading(), false);
});

const executable = (dir, text = "") => {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "mlx_whisper");
  writeFileSync(path, `#!/bin/sh\n${text}`);
  chmodSync(path, 0o755);
  return path;
};
test("whisper is searched in the usual folders, newest Python first", () => {
  const home = mkdtempSync(join(tmpdir(), "table-voice-")), versions = join(home, "Versions");
  for (const v of ["3.9", "3.12", "Current"]) mkdirSync(join(versions, v, "bin"), { recursive: true });
  const dirs = speech.whisperDirs(home, versions);
  assert.deepEqual(dirs, [join(home, ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", join(versions, "3.12/bin"), join(versions, "3.9/bin")]);
  assert.equal(speech.whisperDirs(home, join(home, "none")).length, 3);
  const own = [dirs[0], dirs[3], dirs[4]];
  assert.equal(speech.findWhisper(null, own), null);
  const old = executable(own[2]);
  assert.equal(speech.findWhisper(null, own), old);
  mkdirSync(join(own[0], "mlx_whisper"), { recursive: true }); // a folder of that name is no program
  const recent = executable(own[1]);
  assert.equal(speech.findWhisper(null, own), recent);
  chmodSync(recent, 0o644);
  assert.equal(speech.findWhisper(null, own), old);
});
test("a configured whisper path is used as it is, never replaced by another program", () => {
  const dir = mkdtempSync(join(tmpdir(), "table-voice-")), found = executable(dir);
  assert.equal(speech.findWhisper(found, []), found);
  assert.equal(speech.findWhisper(join(dir, "missing"), [dir]), null);
});
test("without whisper voice input is unavailable and a recording fails cleanly", async () => {
  const voice = createVoice({ config: validate({}), whisper: null });
  assert.equal(voice.available, false);
  const r = voice.record();
  r.add(tone(1, 2000).toString("base64"));
  await assert.rejects(r.finish(), /whisper/i);
});
test("whisper gets the configured language", async () => {
  const whisper = executable(mkdtempSync(join(tmpdir(), "table-voice-")),
    'while [ $# -gt 0 ]; do case "$1" in --language) l=$2;; --output-dir) d=$2;; esac; shift; done; echo "heard $l" > "$d/text.txt"\n');
  for (const [language, code] of [["de", "de"], ["en-US", "en"], ["en-GB", "en"], ["it", "it"], ["es", "es"]]) {
    const voice = createVoice({ i18n: createI18n(language, { onMissing() {} }), whisper });
    assert.equal(voice.available, true);
    const r = voice.record();
    r.add(tone(1, 2000).toString("base64"));
    assert.equal(await r.finish(), `heard ${code}`);
  }
});
// Lines as "say -v ?" prints them. The part in brackets is in the language of the system.
const listing = (uk, us) => `Alice               it_IT    # Ciao! Mi chiamo Alice.
Anna (Premium)      de_DE    # Hallo! Ich heisse Anna.
Anna                de_DE    # Hallo! Ich heisse Anna.
Eddy (${us}) en_US    # Hello! My name is Eddy.
Eddy (${uk}) en_GB    # Hello! My name is Eddy.
Eddy (Deutsch (Deutschland)) de_DE    # Hallo! Ich heisse Eddy.
Mo\u0301nica              es_ES    # Hola! Me llamo Monica.
Samantha            en_US    # Hello! en_GB    # My name is Samantha.
`;
const voiceFor = (language, list) => speech.voiceArgs(null, language, list);
test("reading aloud uses a voice of the language, whatever the system calls it", () => {
  const german = listing("Englisch (UK)", "Englisch (USA)"), english = listing("English (UK)", "English (US)");
  assert.deepEqual(voiceFor("en-GB", german), ["-v", "Eddy (Englisch (UK))"]);
  assert.deepEqual(voiceFor("en-GB", english), ["-v", "Eddy (English (UK))"]);
  assert.deepEqual(["de", "en-US", "it", "es"].map((language) => voiceFor(language, german)[1]), ["Anna", "Samantha", "Alice", "Mo\u0301nica"]);
  assert.deepEqual(voiceFor("de", german.replace(/^Anna  .*\n/m, "")), ["-v", "Anna (Premium)"]);
});
test("without a fitting voice the system voice reads", () => {
  for (const list of ["", "nonsense\n", "Eddy (English (US)) en_US    # Hello\n", "Eddyson en_GB    # Hello\n"]) assert.deepEqual(voiceFor("en-GB", list), []);
});
test("a configured voice is used as it is", () => {
  assert.deepEqual(speech.voiceArgs("Petra", "de", listing("", "")), ["-v", "Petra"]);
});
test("the list of voices is waited for, a stop before that reads nothing", async () => {
  const spoken = [];
  let arrive;
  const i18n = createI18n("en-US");
  const voice = createVoice({ i18n, voices: new Promise((resolve) => (arrive = resolve)), speak: (text, args) => (spoken.push([text, args]), { kill() {}, on() {} }) });
  voice.read("stopped");
  voice.quiet();
  voice.read("first");
  assert.equal(voice.reading(), true);
  assert.deepEqual(spoken, []);
  arrive(listing("Englisch (UK)", "Englisch (USA)"));
  await new Promise(setImmediate);
  i18n.set("de");
  voice.read("second");
  assert.deepEqual(spoken, [["first", ["-v", "Samantha"]], ["second", ["-v", "Anna"]]]);
});
test("the log names the program without the home folder, or what is wrong", () => {
  const texts = createI18n("en-US"), line = (program, whisperPath) => speech.voiceLine({ program }, { whisperPath }, texts, "/Users/x");
  assert.equal(line("/Users/x/tools/mlx_whisper"), "Voice input uses ~/tools/mlx_whisper");
  assert.match(line(null, null), /mlx_whisper not found/);
  assert.match(line(null, "/x"), /"whisperPath" is not a program/);
});
