import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:net";
import { WebSocket } from "ws";
import { applyOperation, operationSchema } from "../server/model.mjs";
import {
  boundsOf,
  equalNode,
  hitNode,
  inPolygon,
  strokeFromPoints,
} from "../src/geometry.ts";

const makeNode = (id, x = 0) => ({
  id,
  type: "text",
  x,
  y: 5,
  w: 100,
  h: 40,
  color: "#303b35",
  width: 1,
  text: id,
});
test("stroke bounds, precise hit testing, and lasso geometry", () => {
  const stroke = strokeFromPoints(
    [
      { x: 10, y: 20 },
      { x: 110, y: 120 },
    ],
    "#303b35",
    4,
    "ink",
  );
  assert.equal(stroke.x, 8);
  assert.equal(stroke.w, 104);
  assert.equal(hitNode(stroke, { x: 60, y: 70 }), true);
  assert.equal(
    hitNode(stroke, { x: 15, y: 115 }),
    false,
    "empty parts of a stroke bounding box must not erase it",
  );
  assert.equal(
    inPolygon({ x: 3, y: 3 }, [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]),
    true,
  );
  assert.deepEqual(boundsOf([makeNode("a"), makeNode("b", 200)]), {
    x: 0,
    y: 5,
    w: 300,
    h: 40,
  });
});
test("operations preserve unrelated objects and reject invalid inputs", () => {
  const nodes = new Map([
    ["a", makeNode("a")],
    ["b", makeNode("b")],
  ]);
  applyOperation(nodes, { upserts: [makeNode("a", 100)], removes: [] });
  assert.equal(nodes.get("b").x, 0);
  assert.equal(nodes.get("a").x, 100);
  assert.equal(
    operationSchema.safeParse({
      type: "commit",
      id: "x",
      upserts: [{ ...makeNode("bad"), x: Infinity }],
      removes: [],
    }).success,
    false,
  );
  assert.equal(
    operationSchema.safeParse({
      type: "commit",
      id: "x",
      upserts: [{ ...makeNode("bad"), url: "/files/../../secrets" }],
      removes: [],
    }).success,
    false,
  );
});
test("recognition undo compares node values after the server normalizes property order", () => {
  const node = { ...makeNode("text"), fontSize: 24, text: "HELLO" };
  const normalized = operationSchema.parse({
    type: "commit",
    id: "ocr",
    upserts: [node],
    removes: [],
  }).upserts[0];
  assert.equal(equalNode(node, normalized), true);
  assert.equal(
    equalNode(node, { ...normalized, text: "Edited elsewhere" }),
    false,
  );
  assert.equal(
    equalNode(
      { ...node, points: [{ x: 1, y: 2 }] },
      { ...node, points: [{ y: 2, x: 1 }] },
    ),
    true,
  );
});

async function freePort() {
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  return port;
}
async function start(dir, port) {
  const child = spawn(process.execPath, ["server/index.mjs"], {
    env: { ...process.env, DATA_DIR: dir, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (b) => {
    output += b;
  });
  child.stderr.on("data", (b) => {
    output += b;
  });
  const deadline = Date.now() + 10000;
  while (!output.includes("Whiteboard is ready")) {
    if (Date.now() > deadline || child.exitCode !== null)
      throw new Error(output || "Server did not start");
    await new Promise((r) => setTimeout(r, 30));
  }
  return child;
}
async function stop(child) {
  if (child.exitCode !== null) return;
  const done = new Promise((r) => child.once("exit", r));
  child.kill("SIGTERM");
  await done;
}
function connect(port, origin, boardId) {
  const socket = new WebSocket(
    `ws://127.0.0.1:${port}/sync${boardId ? "?board=" + boardId : ""}`,
    origin ? { origin } : {},
  );
  const messages = [],
    waiters = [];
  socket.on("message", (raw) => {
    const m = JSON.parse(raw);
    messages.push(m);
    for (const check of [...waiters]) check();
  });
  return {
    socket,
    next(type, id) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`Timed out waiting for ${type}`));
        }, 4000);
        const check = () => {
          const i = messages.findIndex(
            (m) => m.type === type && (!id || m.id === id),
          );
          if (i >= 0) {
            clearTimeout(timer);
            waiters.splice(waiters.indexOf(check), 1);
            resolve(messages.splice(i, 1)[0]);
          }
        };
        waiters.push(check);
        check();
      });
    },
  };
}
test("LAN sync, durable commits, reconnection, attachments, portable backup and restart", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "whiteboard-test-")),
    port = await freePort();
  let child;
  const sockets = [];
  try {
    child = await start(dir, port);
    const a = connect(port),
      b = connect(port);
    sockets.push(a.socket, b.socket);
    await Promise.all([a.next("snapshot"), b.next("snapshot")]);
    const send = (client, id, node) =>
      client.socket.send(
        JSON.stringify({ type: "commit", id, upserts: [node], removes: [] }),
      );
    send(a, "op-a", makeNode("a"));
    send(b, "op-b", makeNode("b", 200));
    await Promise.all([
      a.next("delta", "op-a"),
      a.next("delta", "op-b"),
      b.next("delta", "op-a"),
      b.next("delta", "op-b"),
    ]);
    const disk = JSON.parse(
      await readFile(path.join(dir, "boards", "default.json"), "utf8"),
    );
    assert.equal(
      disk.nodes.length,
      2,
      "independent device commits both survive",
    );
    send(a, "op-a", makeNode("a", 999));
    await a.next("ack", "op-a");
    const saved = await (
      await fetch(`http://localhost:${port}/api/board`)
    ).json();
    assert.equal(
      saved.nodes.find((n) => n.id === "a").x,
      0,
      "replayed operations are idempotent",
    );
    a.socket.send(
      JSON.stringify({
        type: "commit",
        id: "invalid",
        removes: [],
        upserts: [{ ...makeNode("bad"), x: "wrong" }],
      }),
    );
    await a.next("error");
    const attachment = await (
      await fetch(`http://localhost:${port}/api/files`, {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-File-Name": "project.txt",
        },
        body: "project content",
      })
    ).json();
    send(a, "file-op", { ...makeNode("file"), type: "file", ...attachment });
    await a.next("delta", "file-op");
    const backup = await (
      await fetch(`http://localhost:${port}/api/export`)
    ).json();
    assert.equal(
      Buffer.from(backup.assets[attachment.url], "base64").toString(),
      "project content",
    );
    const imported = await (
      await fetch(`http://localhost:${port}/api/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(backup),
      })
    ).json();
    const restored = imported.nodes.find((n) => n.id === "file");
    assert.notEqual(restored.url, attachment.url);
    assert.equal(
      await (await fetch(`http://localhost:${port}${restored.url}`)).text(),
      "project content",
    );
    const html = await (
      await fetch(`http://localhost:${port}/api/files`, {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-File-Name": "test.html",
        },
        body: "<script>alert(1)</script>",
      })
    ).json();
    assert.equal(
      (await fetch(`http://localhost:${port}${html.url}`)).headers.get(
        "content-disposition",
      ),
      "attachment",
    );
    const alien = connect(port, "https://unrelated.example");
    sockets.push(alien.socket);
    await new Promise((resolve) =>
      alien.socket.once("close", (code) => {
        assert.equal(code, 1008);
        resolve();
      }),
    );
    const createdResponse = await fetch(`http://localhost:${port}/api/boards`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Second whiteboard" }),
    });
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json();
    const other = connect(port, undefined, created.id);
    sockets.push(other.socket);
    assert.equal((await other.next("snapshot")).nodes.length, 0);
    send(other, "other-board-op", makeNode("separate"));
    await other.next("delta", "other-board-op");
    assert.equal(
      (await (await fetch(`http://localhost:${port}/api/board`)).json()).nodes
        .length,
      3,
      "edits stay in their own whiteboard",
    );
    other.socket.send(
      JSON.stringify({ type: "rename", name: "Renamed board" }),
    );
    await other.next("renamed");
    const library = await (
      await fetch(`http://localhost:${port}/api/boards`)
    ).json();
    assert.equal(
      library.boards.find((b) => b.id === created.id).name,
      "Renamed board",
    );
    for (const socket of sockets) socket.close();
    await stop(child);
    child = await start(dir, port);
    const c = connect(port);
    sockets.push(c.socket);
    const snapshot = await c.next("snapshot");
    assert.equal(snapshot.nodes.length, 3);
    const restoredOther = connect(port, undefined, created.id);
    sockets.push(restoredOther.socket);
    const otherSnapshot = await restoredOther.next("snapshot");
    assert.equal(otherSnapshot.nodes.length, 1);
    assert.equal(otherSnapshot.name, "Renamed board");
    restoredOther.socket.close();
    c.socket.close();
  } finally {
    for (const socket of sockets) socket.terminate();
    if (child) await stop(child);
    await rm(dir, { recursive: true, force: true });
  }
});
test("deleting a whiteboard removes it everywhere and keeps at least one", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "whiteboard-test-")),
    port = await freePort();
  let child;
  const sockets = [];
  const api = (p, init) => fetch(`http://localhost:${port}${p}`, init);
  try {
    child = await start(dir, port);
    assert.equal(
      (await api("/api/boards/default", { method: "DELETE" })).status,
      409,
    );
    const created = await (
      await api("/api/boards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Scratch" }),
      })
    ).json();
    const viewer = connect(port, undefined, created.id),
      library = connect(port);
    sockets.push(viewer.socket, library.socket);
    await Promise.all([viewer.next("snapshot"), library.next("snapshot")]);
    assert.equal(
      (await api(`/api/boards/${created.id}`, { method: "DELETE" })).status,
      204,
    );
    await viewer.next("deleted");
    const update = await library.next("library");
    assert.deepEqual(
      update.boards.map((b) => b.id),
      ["default"],
    );
    await assert.rejects(
      readFile(path.join(dir, "boards", created.id + ".json")),
    );
    assert.equal(
      (await api(`/api/boards/${created.id}`, { method: "DELETE" })).status,
      404,
    );
    await stop(child);
    child = await start(dir, port);
    const after = await (await api("/api/boards")).json();
    assert.deepEqual(
      after.boards.map((b) => b.id),
      ["default"],
    );
  } finally {
    for (const socket of sockets) socket.terminate();
    if (child) await stop(child);
    await rm(dir, { recursive: true, force: true });
  }
});
