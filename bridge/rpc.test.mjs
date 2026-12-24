import { test } from "node:test";
import assert from "node:assert/strict";
import { createRpcClient, RpcError } from "./rpc.mjs";

function fakeSocket() {
  const listeners = { message: [], close: [] };
  return {
    sent: [],
    closed: false,
    send(text) {
      this.sent.push(JSON.parse(text));
    },
    close() {
      this.closed = true;
    },
    addEventListener(type, fn) {
      listeners[type].push(fn);
    },
    emit(obj) {
      for (const fn of listeners.message) fn({ data: JSON.stringify(obj) });
    },
    emitClose() {
      for (const fn of listeners.close) fn({ code: 1006 });
    },
  };
}

test("request sends Request envelope", () => {
  const socket = fakeSocket();
  const client = createRpcClient(socket);
  client.request("orchestration.getThreadProjection", { threadId: "t1" }).catch(() => {});
  assert.deepEqual(socket.sent, [
    {
      _tag: "Request",
      id: "1",
      tag: "orchestration.getThreadProjection",
      payload: { threadId: "t1" },
      headers: [],
    },
  ]);
});

test("request resolves on Exit Success", async () => {
  const socket = fakeSocket();
  const client = createRpcClient(socket);
  const pending = client.request("x", {});
  socket.emit({ _tag: "Exit", requestId: "1", exit: { _tag: "Success", value: { sequence: 7 } } });
  assert.deepEqual(await pending, { sequence: 7 });
});

test("request rejects with RpcError on Exit Failure", async () => {
  const socket = fakeSocket();
  const client = createRpcClient(socket);
  const pending = client.request("x", {});
  const cause = [
    {
      _tag: "Fail",
      error: { _tag: "EnvironmentAuthorizationError", message: "nope", requiredScope: "orchestration:operate" },
    },
  ];
  socket.emit({ _tag: "Exit", requestId: "1", exit: { _tag: "Failure", cause } });
  await assert.rejects(pending, (err) => {
    assert.ok(err instanceof RpcError);
    assert.deepEqual(err.cause, cause);
    assert.match(err.message, /EnvironmentAuthorizationError/);
    return true;
  });
});

test("stream delivers chunk values and sends Ack", () => {
  const socket = fakeSocket();
  const client = createRpcClient(socket);
  const received = [];
  client.stream("orchestration.subscribeShell", {}, (values) => received.push(values));
  socket.emit({ _tag: "Chunk", requestId: "1", values: [{ kind: "snapshot" }, { kind: "synchronized" }] });
  assert.deepEqual(received, [[{ kind: "snapshot" }, { kind: "synchronized" }]]);
  assert.deepEqual(socket.sent.at(-1), { _tag: "Ack", requestId: "1" });
});

test("handles array frames", async () => {
  const socket = fakeSocket();
  const client = createRpcClient(socket);
  const first = client.request("a", {});
  const second = client.request("b", {});
  socket.emit([
    { _tag: "Exit", requestId: "1", exit: { _tag: "Success", value: "eins" } },
    { _tag: "Exit", requestId: "2", exit: { _tag: "Success", value: "zwei" } },
  ]);
  assert.deepEqual(await Promise.all([first, second]), ["eins", "zwei"]);
});

test("ignores unknown _tag", () => {
  const socket = fakeSocket();
  createRpcClient(socket);
  assert.doesNotThrow(() => socket.emit({ _tag: "SomethingNew", data: 1 }));
  assert.doesNotThrow(() => socket.emit({ _tag: "Exit", requestId: "99", exit: { _tag: "Success" } }));
});

test("sends Ping and never sends Pong", () => {
  const socket = fakeSocket();
  const client = createRpcClient(socket);
  client.ping();
  assert.deepEqual(socket.sent, [{ _tag: "Ping" }]);
  socket.emit({ _tag: "Pong" });
  socket.emit({ _tag: "Ping" });
  assert.deepEqual(socket.sent, [{ _tag: "Ping" }]);
});

test("rejects pending requests on close", async () => {
  const socket = fakeSocket();
  const client = createRpcClient(socket);
  const pending = client.request("x", {});
  socket.emitClose();
  await assert.rejects(pending, (err) => err instanceof RpcError && err.message === "closed");
});

test("rejects pending requests on Defect", async () => {
  const socket = fakeSocket();
  const client = createRpcClient(socket);
  const pending = client.request("x", {});
  socket.emit({ _tag: "Defect", defect: "Unknown request tag: Pong" });
  await assert.rejects(pending, (err) => err instanceof RpcError && /Defect/.test(err.message));
});

test("stream cancel sends Interrupt", () => {
  const socket = fakeSocket();
  const client = createRpcClient(socket);
  const handle = client.stream("orchestration.subscribeShell", {}, () => {});
  handle.cancel();
  assert.deepEqual(socket.sent.at(-1), { _tag: "Interrupt", requestId: "1" });
});
