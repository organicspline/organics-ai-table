// Compares docs/network.md with the code: only a few files open connections, every fixed address is listed there,
// and the firmware has no Wi-Fi and no Bluetooth. It searches the text for the usual ways. It cannot see what a started
// program does, and it is no protection against someone who hides a connection.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (name) => readFileSync(join(root, name), "utf8");
const LEFT_OUT = new Set(["node_modules", "build", "dist", "managed_components", "__pycache__", ".venv", ".git"]);
const CODE = /\.([cm]?js|ts|sh|py|swift|applescript|[ch])$/;

// Everything that is run or shown: no tests, no licenses, no documentation, nothing downloaded.
// Of hidden files and folders only code counts, the rest are settings of tools.
function files(folder = root, hidden = false) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (LEFT_OUT.has(entry.name) || entry.name.startsWith(".vendor")) return [];
    const path = join(folder, entry.name), secret = hidden || entry.name.startsWith(".");
    if (entry.isDirectory()) return files(path, secret);
    if (secret && !CODE.test(entry.name)) return [];
    return /\.(md|test\.mjs|ttf|icns|png|gif|log)$|^(LICENSE|NOTICE)|-OFL\.txt$|^sdkconfig$/.test(entry.name) ? [] : [relative(root, path).split(sep).join("/")];
  });
}
const code = files().map((name) => ({ name, text: read(name) }));
const using = (pattern) => code.filter(({ text }) => pattern.test(text)).map(({ name }) => name).sort();

test("only these files open connections", () => {
  assert.ok(code.length > 50, "the files of the project were found");
  // Also when fetch gets another name or is handed on.
  const FETCH = /\bfetch\s*\(|globalThis\W+fetch\b|[=,:({]\s*fetch\b/g;
  // Every single call, so that none is added unnoticed. The bridge itself only asks the T3 on this Mac.
  const CALLS = {
    "bridge/bridge.mjs": ["fetch(`${LOCAL}/.well-known/t3/environment`"],
    "bridge/flash.mjs": ["fetch(url"],
    "bridge/peers.mjs": ["fetch(`${url}/oauth/token`", "fetch(`${url}/.well-known/t3/environment`"],
    "bridge/t3.mjs": ["fetch(`${base}/api/auth/websocket-ticket/rpc`", "fetch(`${LOCAL}/.well-known/t3/environment`"],
  };
  assert.deepEqual(using(new RegExp(FETCH.source)), Object.keys(CALLS));
  for (const [name, calls] of Object.entries(CALLS)) {
    assert.deepEqual(read(name).match(/\bfetch\s*\([^,)]*/g), calls, name);
    assert.equal(read(name).match(/\bfetch\b/g).length, calls.length, `${name}: fetch under another name`);
  }
  assert.deepEqual(using(/\bWebSocket\b/), ["bridge/t3.mjs"]);
  assert.match(read("bridge/t3.mjs"), /^export const LOCAL = "http:\/\/127\.0\.0\.1:3773";$/m);
});

test("nothing uses another way into the network", () => {
  assert.deepEqual(using(/["'`](node:)?(http|https|http2|net|tls|dgram|dns|dns\/promises|undici)["'`]|\b(EventSource|XMLHttpRequest|WebTransport|sendBeacon)\b/), [], "Node");
  assert.deepEqual(using(/\b(URLSession|NSURLConnection|NWConnection|NWListener|CFSocket|CFStream\w*)\b|\bcontentsOf:|\bsocket\s*\(|^\s*import Network\b|\bopen location\b|\bURL Access\b/m), [], "Swift and AppleScript");
  assert.deepEqual(using(/^\s*(import|from)\s+(urllib|http|socket|ssl|requests|ftplib|smtplib|asyncio)\b/m), [], "Python");
  assert.deepEqual(using(/\b(curl|wget|netcat|telnet|scp|sftp|rsync)\b|["'`/ ](nc|ssh)["'` ]/).filter((name) => name !== "bridge/rules.mjs"), [], "programs");
  // rules.mjs only judges commands. It must not be able to start one.
  assert.doesNotMatch(read("bridge/rules.mjs"), /child_process/);
  // Git loads only the display drivers, and only from one fixed commit.
  assert.deepEqual(using(/^\s*(g|git)\b.*\b(fetch|clone|pull|push|ls-remote|submodule)\b/m), ["firmware/tools/fetch-vendor.sh"]);
  assert.match(read("firmware/build.sh"), /^export IDF_COMPONENT_MANAGER=0\b/m);
  assert.match(read("bridge/voice.mjs"), /HF_HUB_OFFLINE: "1"/);
});

// Addresses as they stand in the code, and hosts that a text for people only names.
const addresses = code.flatMap(({ name, text }) => {
  const full = [...text.matchAll(/\b(?:https?|wss?|git|ssh|ftp):\/\/[a-z0-9][^\s"'`<>()\\,;]*/gi)].map(([url]) => url.replace(/[./]+$/, ""));
  const hosts = name.startsWith("locales/") ? [...text.matchAll(/(?<![\w./-])(?:[a-z0-9-]+\.)+(?:com|org|net|io|co|dev|ai|codes)\b/gi)].map(([host]) => host) : [];
  return [...full, ...hosts].map((address) => ({ address, name }));
});
test("docs/network.md names every fixed address", () => {
  const text = read("docs/network.md");
  // With or without https://. Another host that only begins or ends the same does not count.
  const listed = (address) => new RegExp(`(?<![\\w.-])${RegExp.escape(address.replace(/^https?:\/\//, ""))}(?![\\w-]|[.:]\\w)`).test(text);
  assert.deepEqual(addresses.filter(({ address }) => !listed(address)).map(({ address, name }) => `${address} in ${name}`), []);
});
test("the search for addresses finds the known ones", () => {
  const found = new Set(addresses.map(({ address }) => address));
  for (const address of ["http://127.0.0.1:3773", "https://github.com/espressif/esptool/releases/download/v5.7.0", "https://github.com/waveshareteam/ESP32-S3-Touch-LCD-4.3C.git", "https://nodejs.org", "pypi.org", "huggingface.co"])
    assert.ok(found.has(address), address);
});

test("the firmware has no Wi-Fi, no Bluetooth and no network", () => {
  const RADIO = /\b(esp_wifi\w*|esp_netif\w*|esp_eth\w*|esp_now\w*|esp_http\w*|esp_https\w*|esp-tls|esp_tls|esp_bt\w*|esp_ble\w*|bt|nimble\w*|lwip|wpa_supplicant|mqtt|esp_phy\w*|ieee802154\w*|openthread|sockets?)\b/i;
  assert.match(read("firmware/main/CMakeLists.txt"), /\bREQUIRES\b/);
  for (const { name, text } of code.filter(({ name }) => /^firmware\/.*CMakeLists\.txt$/.test(name))) assert.doesNotMatch(text, RADIO, name);
  // Only what main asks for is built, otherwise ESP-IDF would add all its parts.
  assert.match(read("firmware/CMakeLists.txt"), /^set\(COMPONENTS main\)$/m);
  for (const { name, text } of code.filter(({ name }) => name.startsWith("firmware/sdkconfig")))
    assert.doesNotMatch(text, /^CONFIG_\w*(WIFI|BT_|BLUEDROID|NIMBLE|ETH_|NETIF|LWIP|IEEE802154|OPENTHREAD)\w*=/m, name);
  const sources = code.filter(({ name }) => /^firmware\/main\/.*\.[ch]$/.test(name));
  assert.ok(sources.length > 5);
  for (const { name, text } of sources) for (const [, header] of text.matchAll(/^\s*#\s*include\s+[<"]([^>"]+)/gm)) assert.doesNotMatch(header, RADIO, name);
});
