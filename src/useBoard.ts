import { useEffect, useRef, useState } from "react";
import { type BoardNode, type Operation, uid } from "./model";
type Remote = { nodes?: BoardNode[]; x?: number; y?: number; time: number };
const load = (key: string, storage: Storage) => {
  try {
    return JSON.parse(storage.getItem(key) || "null");
  } catch {
    return null;
  }
};
export function useBoard(
  boardId: string,
  onError: (message: string) => void,
  onLibrary: (
    boards: { id: string; name: string; updatedAt: string; count: number }[],
  ) => void,
  onGone: () => void,
) {
  const cacheKey = `whiteboard-cache:${boardId}`,
    pendingKey = `whiteboard-pending:${boardId}`;
  const initial = useRef<BoardNode[]>(load(cacheKey, localStorage) || []);
  const authoritative = useRef(
    new Map<string, BoardNode>(initial.current.map((n) => [n.id, n])),
  );
  const pending = useRef<Operation[]>(load(pendingKey, sessionStorage) || []);
  const [nodes, setNodes] = useState<BoardNode[]>(initial.current);
  const nodesRef = useRef(nodes);
  const [name, setName] = useState("My whiteboard");
  const [status, setStatus] = useState<
    "connecting" | "offline" | "saving" | "saved"
  >("connecting");
  const [count, setCount] = useState(1);
  const [remotes, setRemotes] = useState<Record<string, Remote>>({});
  const socket = useRef<WebSocket | null>(null);
  const ready = useRef(false);
  const errors = useRef(onError);
  errors.current = onError;
  const gone = useRef(onGone);
  gone.current = onGone;
  const refresh = () => {
    const merged = new Map(authoritative.current);
    for (const op of pending.current) {
      for (const id of op.removes) merged.delete(id);
      for (const n of op.upserts) merged.set(n.id, n);
    }
    nodesRef.current = [...merged.values()];
    setNodes(nodesRef.current);
    try {
      localStorage.setItem(cacheKey, JSON.stringify(nodesRef.current));
      sessionStorage.setItem(pendingKey, JSON.stringify(pending.current));
    } catch {
      errors.current(
        "Browser storage is full. Keep this tab open until changes are saved.",
      );
    }
    setStatus(
      ready.current ? (pending.current.length ? "saving" : "saved") : "offline",
    );
  };
  useEffect(() => {
    let stopped = false,
      retry: ReturnType<typeof setTimeout>;
    const connect = () => {
      const ws = new WebSocket(
        `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/sync?board=${encodeURIComponent(boardId)}`,
      );
      socket.current = ws;
      ws.onmessage = (event) => {
        if (stopped) return;
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        if (message.type === "snapshot") {
          authoritative.current = new Map(
            message.nodes.map((n: BoardNode) => [n.id, n]),
          );
          ready.current = true;
          setName(message.name);
          setRemotes({});
          refresh();
          for (const op of pending.current) ws.send(JSON.stringify(op));
        } else if (message.type === "delta") {
          for (const id of message.removes) authoritative.current.delete(id);
          for (const n of message.upserts) authoritative.current.set(n.id, n);
          pending.current = pending.current.filter((p) => p.id !== message.id);
          setRemotes((prev) => ({
            ...prev,
            [message.peer]: {
              ...prev[message.peer],
              nodes: [],
              time: Date.now(),
            },
          }));
          refresh();
        } else if (message.type === "ack") {
          pending.current = pending.current.filter((p) => p.id !== message.id);
          refresh();
        } else if (message.type === "renamed") setName(message.name);
        else if (message.type === "library") onLibrary(message.boards);
        else if (message.type === "presence") setCount(message.count);
        else if (message.type === "preview" || message.type === "cursor")
          setRemotes((prev) => ({
            ...prev,
            [message.peer]: {
              ...prev[message.peer],
              ...(message.type === "preview"
                ? { nodes: message.nodes }
                : { x: message.x, y: message.y }),
              time: Date.now(),
            },
          }));
        else if (message.type === "leave")
          setRemotes((prev) => {
            const next = { ...prev };
            delete next[message.peer];
            return next;
          });
        else if (message.type === "error") errors.current(message.error);
        else if (message.type === "deleted" || message.type === "missing") {
          // The board no longer exists: stop reconnecting and drop local copies.
          stopped = true;
          pending.current = [];
          localStorage.removeItem(cacheKey);
          localStorage.removeItem(`whiteboard-view:${boardId}`);
          sessionStorage.removeItem(pendingKey);
          gone.current();
        }
      };
      ws.onclose = () => {
        ready.current = false;
        if (!stopped) {
          setStatus("offline");
          setCount(1);
          setRemotes({});
          retry = setTimeout(connect, 1500);
        }
      };
      ws.onerror = () => ws.close();
    };
    connect();
    const cleanup = setInterval(
      () =>
        setRemotes((prev) =>
          Object.fromEntries(
            Object.entries(prev).filter(([, r]) => Date.now() - r.time < 10000),
          ),
        ),
      3000,
    );
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(cleanup);
      socket.current?.close();
    };
  }, []);
  const send = (message: unknown) => {
    if (ready.current && socket.current?.readyState === WebSocket.OPEN)
      socket.current.send(JSON.stringify(message));
  };
  return {
    nodes,
    nodesRef,
    name,
    status,
    count,
    remotes,
    commit(upserts: BoardNode[], removes: string[] = []) {
      if (!upserts.length && !removes.length) return;
      const operation: Operation = {
        type: "commit",
        id: uid(),
        upserts,
        removes,
      };
      pending.current.push(operation);
      refresh();
      send(operation);
    },
    preview: (nodes: BoardNode[]) => send({ type: "preview", nodes }),
    cursor: (x: number, y: number) => send({ type: "cursor", x, y }),
    rename: (name: string) => send({ type: "rename", name }),
  };
}
