// Effect RPC client (JSON) over a socket that is passed in.

export class RpcError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = "RpcError";
    this.cause = cause;
  }
}

function describeFailure(cause) {
  if (!Array.isArray(cause)) return "T3 error";
  return cause
    .map((part) => {
      if (part?._tag === "Fail") {
        const error = part.error ?? {};
        const tag = error._tag ?? "Fail";
        return error.message ? `${tag}: ${error.message}` : tag;
      }
      if (part?._tag === "Die") return `Die: ${JSON.stringify(part.defect)}`;
      if (part?._tag === "Interrupt") return "Interrupt";
      return JSON.stringify(part);
    })
    .join("; ");
}

export function createRpcClient(socket) {
  let nextId = 1;
  let closed = false;
  // id -> { resolve, reject } or { onValues, onEnd }
  const pending = new Map();

  const send = (message) => {
    if (closed) throw new RpcError("closed");
    socket.send(JSON.stringify(message));
  };

  const failAll = (error) => {
    const entries = [...pending.values()];
    pending.clear();
    for (const entry of entries) {
      if (entry.reject) entry.reject(error);
      else entry.onEnd?.(error);
    }
  };

  const handleExit = (message) => {
    const id = String(message.requestId);
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    const exit = message.exit ?? {};
    const error =
      exit._tag === "Success" ? null : new RpcError(describeFailure(exit.cause), exit.cause);
    if (entry.resolve) {
      if (error) entry.reject(error);
      else entry.resolve(exit.value);
    } else {
      entry.onEnd?.(error);
    }
  };

  const handleChunk = (message) => {
    const id = String(message.requestId);
    const entry = pending.get(id);
    if (!entry?.onValues) return;
    entry.onValues(Array.isArray(message.values) ? message.values : []);
    if (!closed) send({ _tag: "Ack", requestId: id });
  };

  const handle = (message) => {
    switch (message?._tag) {
      case "Exit":
        return handleExit(message);
      case "Chunk":
        return handleChunk(message);
      case "Defect":
        return failAll(new RpcError(`Defect: ${JSON.stringify(message.defect)}`, message.defect));
      case "ClientProtocolError":
        return failAll(new RpcError("ClientProtocolError", message));
      default:
        // Pong and anything unknown: ignore. Never send a Pong.
        return;
    }
  };

  socket.addEventListener("message", (event) => {
    let decoded;
    try {
      decoded = JSON.parse(typeof event.data === "string" ? event.data : String(event.data));
    } catch {
      return;
    }
    for (const message of Array.isArray(decoded) ? decoded : [decoded]) {
      try {
        handle(message);
      } catch {
        // A faulty entry must not stop the others.
      }
    }
  });

  socket.addEventListener("close", () => {
    closed = true;
    failAll(new RpcError("closed"));
  });

  const openRequest = (tag, payload) => {
    const id = String(nextId++);
    send({ _tag: "Request", id, tag, payload, headers: [] });
    return id;
  };

  return {
    request(tag, payload) {
      return new Promise((resolve, reject) => {
        if (closed) return reject(new RpcError("closed"));
        const id = String(nextId);
        pending.set(id, { resolve, reject });
        try {
          openRequest(tag, payload);
        } catch (error) {
          pending.delete(id);
          reject(error);
        }
      });
    },
    stream(tag, payload, onValues, onEnd) {
      const id = String(nextId);
      pending.set(id, { onValues, onEnd });
      openRequest(tag, payload);
      return {
        cancel() {
          if (!pending.delete(id) || closed) return;
          send({ _tag: "Interrupt", requestId: id });
        },
      };
    },
    ping() {
      send({ _tag: "Ping" });
    },
    close() {
      closed = true;
      socket.close();
      failAll(new RpcError("closed"));
    },
  };
}
