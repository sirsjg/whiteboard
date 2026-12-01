import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { promises as fs, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { createRecognitionService } from "./recognition.mjs";
import { defaultDataDir, initializeStorage } from "./storage.mjs";
import { createUpdateService } from "./update.mjs";
import packageJson from "../package.json" with { type: "json" };
import {
  applyOperation,
  operationSchema,
  validateBoard,
  nodeSchema,
} from "./model.mjs";

const root =
  process.env.WHITEBOARD_APP_ROOT ||
  fileURLToPath(new URL("../", import.meta.url));
const data = path.resolve(process.env.DATA_DIR || defaultDataDir());
await initializeStorage(
  data,
  process.env.LEGACY_DATA_DIR ||
    (!process.env.DATA_DIR ? path.join(root, "data") : undefined),
);
const port = Number(process.env.PORT || 4310);
await fs.mkdir(path.join(data, "files"), { recursive: true });
await fs.mkdir(path.join(data, "boards"), { recursive: true });
const boards = new Map();
const validId = (id) =>
  typeof id === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(id);
function hydrate(id, value) {
  const parsed = validateBoard(value);
  return {
    id,
    name: parsed.name,
    nodes: new Map(parsed.nodes.map((n) => [n.id, n])),
    seen: new Set(parsed.seen || []),
    updatedAt:
      typeof value.updatedAt === "string"
        ? value.updatedAt
        : new Date().toISOString(),
  };
}
try {
  for (const filename of await fs.readdir(path.join(data, "boards"))) {
    if (!filename.endsWith(".json") || !validId(filename.slice(0, -5)))
      continue;
    const id = filename.slice(0, -5);
    boards.set(
      id,
      hydrate(
        id,
        JSON.parse(
          await fs.readFile(path.join(data, "boards", filename), "utf8"),
        ),
      ),
    );
  }
  if (!boards.size) {
    let initial = { name: "My whiteboard", nodes: [], seen: [] };
    try {
      initial = JSON.parse(
        await fs.readFile(path.join(data, "board.json"), "utf8"),
      );
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const board = hydrate("default", initial);
    await persist(board, board.nodes, board.name, board.seen, board.updatedAt);
    boards.set("default", board);
  }
} catch (error) {
  console.error(
    "Cannot read saved boards. Refusing to overwrite them.",
    error.message,
  );
  process.exit(1);
}
const app = express();
const server = createServer(app);
const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 8 * 1024 * 1024,
});
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  next();
});
const listBoards = () =>
  [...boards.values()]
    .map((b) => ({
      id: b.id,
      name: b.name,
      updatedAt: b.updatedAt,
      count: b.nodes.size,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
const broadcast = (message, except, boardId) => {
  const value = JSON.stringify(message);
  for (const client of wss.clients)
    if (
      client !== except &&
      client.readyState === WebSocket.OPEN &&
      (!boardId || client.boardId === boardId)
    )
      client.send(value);
};
const libraryChanged = () =>
  broadcast({ type: "library", boards: listBoards() });
const urls = () =>
  Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === "IPv4" && !n.internal)
    .map((n) => `http://${n.address}:${port}`);
const recognition = createRecognitionService({
  binary: path.join(root, "native/recognize"),
});
function getBoard(req, res) {
  const id = req.query.board || "default";
  const board = validId(id) ? boards.get(id) : undefined;
  if (!board)
    res.status(404).json({ error: "This whiteboard does not exist." });
  return board;
}
app.get("/api/health", (_req, res) =>
  res.json({ service: "whiteboard", version: 1 }),
);
app.get("/api/info", async (_req, res) => {
  const status = await recognition.status();
  res.json({
    urls: urls(),
    ocr: status.available,
    ocrModel: status.model,
    ocrApple: status.apple,
    platform: process.platform,
    version: packageJson.version,
  });
});
const updates = createUpdateService({
  version: packageJson.version,
  logFile: path.join(data, "update.log"),
  appPid: Number(process.env.WHITEBOARD_PARENT_PID),
});
const isLocal = (req) =>
  ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
app.get("/api/update", async (req, res) =>
  res.json(await updates.status(isLocal(req))),
);
app.post("/api/update", express.json({ limit: "1kb" }), (req, res) => {
  // JSON-only requests force a CORS preflight, so other sites cannot trigger this.
  if (!isLocal(req) || !req.is("application/json"))
    return res
      .status(403)
      .json({ error: "Update Whiteboard from the Mac it runs on." });
  try {
    updates.install();
    res.status(202).json({ status: "running" });
  } catch (error) {
    res.status(409).json({ error: error.message });
  }
});
app.get("/api/boards", (_req, res) => res.json({ boards: listBoards() }));
app.post(
  "/api/boards",
  express.json({ limit: "2kb" }),
  async (req, res, next) => {
    try {
      const name =
        typeof req.body?.name === "string"
          ? req.body.name.trim().slice(0, 100)
          : "";
      const board = hydrate(randomUUID(), {
        name: name || "Untitled whiteboard",
        nodes: [],
        seen: [],
      });
      await persist(
        board,
        board.nodes,
        board.name,
        board.seen,
        board.updatedAt,
      );
      boards.set(board.id, board);
      libraryChanged();
      res.status(201).json({ id: board.id, name: board.name });
    } catch (error) {
      next(error);
    }
  },
);
app.delete("/api/boards/:id", (req, res) => {
  const board = validId(req.params.id) ? boards.get(req.params.id) : undefined;
  if (!board)
    return res.status(404).json({ error: "This whiteboard does not exist." });
  if (boards.size <= 1)
    return res.status(409).json({ error: "Keep at least one whiteboard." });
  enqueue(async () => {
    try {
      // Stop queued edits from writing the board back after it is removed.
      board.deleted = true;
      await fs.rm(path.join(data, "boards", board.id + ".json"), {
        force: true,
      });
      boards.delete(board.id);
      for (const client of wss.clients)
        if (client.boardId === board.id) {
          client.send(JSON.stringify({ type: "deleted" }));
          client.close(4004, "Board deleted");
        }
      libraryChanged();
      res.status(204).end();
    } catch (error) {
      board.deleted = false;
      console.error("Could not delete board:", error.message);
      res.status(500).json({ error: "Could not delete this whiteboard." });
    }
  });
});
app.get("/api/board", (req, res) => {
  const board = getBoard(req, res);
  if (board) res.json({ name: board.name, nodes: [...board.nodes.values()] });
});
app.get("/api/export", async (req, res, next) => {
  const board = getBoard(req, res);
  if (!board) return;
  try {
    const snapshot = [...board.nodes.values()],
      assets = {};
    for (const url of new Set(snapshot.map((n) => n.url).filter(Boolean)))
      assets[url] = (
        await fs.readFile(path.join(data, "files", path.basename(url)))
      ).toString("base64");
    res.attachment("whiteboard.json").json({
      format: "whiteboard-v1",
      name: board.name,
      nodes: snapshot,
      assets,
    });
  } catch (error) {
    next(error);
  }
});
app.post(
  "/api/import",
  express.json({ limit: "100mb" }),
  async (req, res, next) => {
    const parsed = nodeSchema.array().max(5000).safeParse(req.body?.nodes);
    if (!parsed.success)
      return res.status(400).json({
        error: "This is not a valid whiteboard backup (maximum 5,000 objects).",
      });
    try {
      const imported = parsed.data,
        replacements = new Map();
      for (const url of new Set(imported.map((n) => n.url).filter(Boolean))) {
        const encoded = req.body.assets?.[url];
        if (typeof encoded === "string") {
          if (
            encoded.length > 28 * 1024 * 1024 ||
            !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)
          )
            return res.status(400).json({
              error:
                "An attachment in this backup is invalid or larger than 20 MB.",
            });
          const buffer = Buffer.from(encoded, "base64");
          if (buffer.length > 20 * 1024 * 1024)
            return res
              .status(400)
              .json({ error: "An attachment exceeds 20 MB." });
          const filename = randomUUID() + path.extname(url);
          await fs.writeFile(path.join(data, "files", filename), buffer);
          replacements.set(url, "/files/" + filename);
        } else if (!existsSync(path.join(data, "files", path.basename(url))))
          return res
            .status(400)
            .json({ error: "This backup is missing an image or file." });
      }
      res.json({
        nodes: imported.map((n) =>
          n.url && replacements.has(n.url)
            ? { ...n, url: replacements.get(n.url) }
            : n,
        ),
      });
    } catch (error) {
      next(error);
    }
  },
);
app.post(
  "/api/files",
  express.raw({ type: "application/octet-stream", limit: "20mb" }),
  async (req, res, next) => {
    try {
      if (!Buffer.isBuffer(req.body) || !req.body.length)
        return res.status(400).json({ error: "Choose a nonempty file." });
      let name;
      try {
        name = decodeURIComponent(
          String(req.headers["x-file-name"] || "attachment"),
        );
      } catch {
        name = "attachment";
      }
      const ext = path
        .extname(name)
        .toLowerCase()
        .replace(/[^a-z0-9.]/g, "")
        .slice(0, 12);
      const filename = randomUUID() + ext;
      await fs.writeFile(path.join(data, "files", filename), req.body);
      res.json({ url: "/files/" + filename, name: name.slice(0, 500) });
    } catch (error) {
      next(error);
    }
  },
);
app.use(
  "/files",
  (req, res, next) => {
    if (!/\.(png|jpe?g|gif|webp|avif)$/i.test(req.path))
      res.setHeader("Content-Disposition", "attachment");
    next();
  },
  express.static(path.join(data, "files"), { dotfiles: "deny" }),
);
let recognizing = 0;
app.post(
  "/api/recognize",
  express.raw({ type: "image/png", limit: "12mb" }),
  async (req, res, next) => {
    if (recognizing >= 2)
      return res
        .status(429)
        .json({ error: "Recognition is busy. Try again in a moment." });
    if (
      !Buffer.isBuffer(req.body) ||
      !req.body
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    )
      return res.status(400).json({ error: "A PNG image is required." });
    const filename = path.join(data, randomUUID() + ".png");
    recognizing++;
    try {
      await fs.writeFile(filename, req.body);
      res.json(await recognition.recognize(req.body, filename));
    } catch (error) {
      res.status(503).json({
        error:
          error.message || "Recognition could not finish. Your ink was kept.",
      });
    } finally {
      recognizing--;
      await fs.unlink(filename).catch(() => {});
    }
  },
);
let queue = Promise.resolve();
function enqueue(work) {
  queue = queue
    .then(work)
    .catch((error) => console.error("Board operation failed:", error));
}
async function persist(board, nextNodes, nextName, nextSeen, updatedAt) {
  if (board.deleted) throw new Error("This whiteboard was deleted.");
  const snapshot = JSON.stringify({
    name: nextName,
    nodes: [...nextNodes.values()],
    seen: [...nextSeen].slice(-5000),
    updatedAt,
  });
  const base = path.join(data, "boards", board.id);
  await fs.writeFile(base + ".tmp", snapshot);
  await fs.rename(base + ".tmp", base + ".json");
}
server.on("upgrade", (req, socket, head) => {
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch {
    socket.destroy();
    return;
  }
  if (url.pathname === "/sync")
    wss.handleUpgrade(req, socket, head, (client) =>
      wss.emit("connection", client, req),
    );
});
function presence(boardId) {
  broadcast(
    {
      type: "presence",
      count: [...wss.clients].filter((c) => c.boardId === boardId).length,
    },
    undefined,
    boardId,
  );
}
wss.on("connection", (socket, req) => {
  try {
    if (
      req.headers.origin &&
      new URL(req.headers.origin).host !== req.headers.host
    )
      return socket.close(1008, "Origin mismatch");
  } catch {
    return socket.close(1008, "Invalid origin");
  }
  const id =
    new URL(req.url, "http://localhost").searchParams.get("board") || "default";
  const board = validId(id) ? boards.get(id) : undefined;
  if (!board) {
    socket.send(JSON.stringify({ type: "missing" }));
    return socket.close(1008, "Board does not exist");
  }
  socket.boardId = id;
  const peer = randomUUID();
  socket.isAlive = true;
  socket.on("pong", () => {
    socket.isAlive = true;
  });
  socket.send(
    JSON.stringify({
      type: "snapshot",
      nodes: [...board.nodes.values()],
      name: board.name,
      peer,
    }),
  );
  presence(id);
  socket.on("message", (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (message.type === "preview") {
      const result = nodeSchema.array().max(5000).safeParse(message.nodes);
      if (result.success)
        broadcast({ type: "preview", peer, nodes: result.data }, socket, id);
      return;
    }
    if (message.type === "cursor") {
      if (Number.isFinite(message.x) && Number.isFinite(message.y))
        broadcast(
          { type: "cursor", peer, x: message.x, y: message.y },
          socket,
          id,
        );
      return;
    }
    if (
      message.type === "rename" &&
      typeof message.name === "string" &&
      message.name.trim() &&
      message.name.length <= 100
    ) {
      enqueue(async () => {
        try {
          const now = new Date().toISOString();
          await persist(
            board,
            board.nodes,
            message.name.trim(),
            board.seen,
            now,
          );
          board.name = message.name.trim();
          board.updatedAt = now;
          broadcast({ type: "renamed", name: board.name }, undefined, id);
          libraryChanged();
        } catch {
          socket.send(
            JSON.stringify({
              type: "error",
              error: "Could not save board name.",
            }),
          );
        }
      });
      return;
    }
    const parsed = operationSchema.safeParse(message);
    if (!parsed.success)
      return socket.send(
        JSON.stringify({
          type: "error",
          error: "This board change is invalid or too large.",
        }),
      );
    const operation = parsed.data;
    enqueue(async () => {
      if (board.seen.has(operation.id)) {
        socket.send(JSON.stringify({ type: "ack", id: operation.id }));
        return;
      }
      const nextNodes = applyOperation(new Map(board.nodes), operation);
      if (nextNodes.size > 50000)
        return socket.send(
          JSON.stringify({
            type: "error",
            error: "The board has reached its object limit.",
          }),
        );
      const nextSeen = new Set([...board.seen, operation.id].slice(-5000)),
        now = new Date().toISOString();
      try {
        await persist(board, nextNodes, board.name, nextSeen, now);
        board.nodes = nextNodes;
        board.seen = nextSeen;
        board.updatedAt = now;
        broadcast({ ...operation, type: "delta", peer }, undefined, id);
        libraryChanged();
      } catch {
        socket.send(
          JSON.stringify({
            type: "error",
            error: "Could not save. Your changes are waiting on this device.",
          }),
        );
      }
    });
  });
  socket.on("close", () => {
    broadcast({ type: "leave", peer }, undefined, id);
    presence(id);
  });
  socket.on("error", () => {});
});
const heartbeat = setInterval(() => {
  for (const client of wss.clients) {
    if (!client.isAlive) client.terminate();
    else {
      client.isAlive = false;
      client.ping();
    }
  }
}, 15000);
heartbeat.unref();
let viteServer;
if (process.argv.includes("--dev")) {
  const { createServer: createViteServer } = await import("vite");
  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: { server } },
    appType: "spa",
  });
  viteServer = vite;
  app.use(vite.middlewares);
} else {
  app.use(express.static(path.join(root, "dist")));
  app.get("/{*path}", (_req, res) =>
    res.sendFile(path.join(root, "dist/index.html")),
  );
}
app.use((error, _req, res, _next) => {
  console.error(error.message);
  res.status(error.status || 500).json({
    error:
      error.type === "entity.too.large"
        ? "This upload is too large."
        : "The request could not be completed.",
  });
});
server.on("error", (error) => {
  console.error(
    error.code === "EADDRINUSE"
      ? `Port ${port} is already in use. Choose another with PORT=4311 npm run dev.`
      : error.message,
  );
  process.exit(1);
});
server.listen(port, "0.0.0.0", () => {
  console.log(
    `\n  Whiteboard is ready\n  Laptop: http://localhost:${port}\n  Other devices: ${urls().join(", ") || "Connect to Wi-Fi to get a network address"}\n`,
  );
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    clearInterval(heartbeat);
    await queue;
    for (const client of wss.clients) client.close();
    await viteServer?.close();
    server.close(() => process.exit(0));
    server.closeAllConnections();
  });

// A force-quit wrapper must not leave an orphan server behind.
if (process.env.WHITEBOARD_PARENT_PID) {
  const parent = Number(process.env.WHITEBOARD_PARENT_PID);
  const monitor = setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch (error) {
      if (error.code === "ESRCH") process.kill(process.pid, "SIGTERM");
    }
  }, 2000);
  monitor.unref();
}
