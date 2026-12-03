import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  CheckCheck,
  ChevronDown,
  CircleHelp,
  Copy,
  Download,
  Eraser,
  FileUp,
  Hand,
  Highlighter,
  ImagePlus,
  Layers2,
  Lasso,
  LoaderCircle,
  Maximize,
  Minus,
  MousePointer2,
  Pencil,
  Plus,
  Redo2,
  ScanText,
  Settings2,
  Smartphone,
  Sparkles,
  SquareDashed,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import QRCode from "qrcode";
import { useBoard } from "./useBoard";
import { createAutoTextQueue, type AutoTextState } from "./autoText";
import {
  type BoardNode,
  type Bounds,
  type Point,
  type Tool,
  type View,
  uid,
} from "./model";
import {
  boundsOf,
  contains,
  equalNode,
  hitNode,
  inside,
  inPolygon,
  pathOf,
  strokeFromPoints,
} from "./geometry";
import { NodeView, rasterize, wrapText } from "./render";
import {
  fromDom,
  hasAll,
  normalizeMarks,
  setAll,
  toHtml,
  type Mark,
  type StyleKey,
} from "./richText";
import "./style.css";

const COLORS = [
  ["Charcoal", "#303b35"],
  ["Forest", "#3c7356"],
  ["Blue", "#4d78b2"],
  ["Coral", "#d87561"],
  ["Yellow", "#e8bd35"],
  ["Purple", "#9274b8"],
];
const NOTE_COLORS = ["#fff0b3", "#dcebdc", "#dce8f6", "#f5dcd5", "#e9dff3"];
const TOOLS: { id: Tool; label: string; key: string; icon: typeof Pencil }[] = [
  { id: "select", label: "Select", key: "V", icon: MousePointer2 },
  { id: "hand", label: "Pan", key: "H", icon: Hand },
  { id: "pen", label: "Pen", key: "P", icon: Pencil },
  { id: "highlighter", label: "Highlighter", key: "M", icon: Highlighter },
  { id: "eraser", label: "Eraser", key: "E", icon: Eraser },
  { id: "lasso", label: "Lasso", key: "L", icon: Lasso },
  { id: "text", label: "Text", key: "T", icon: Type },
  { id: "note", label: "Sticky note", key: "N", icon: StickyNote },
  { id: "frame", label: "Section", key: "F", icon: SquareDashed },
];
type History = { before: BoardNode[]; after: BoardNode[] };
type Gesture = {
  kind:
    | "stroke"
    | "pan"
    | "pinch"
    | "move"
    | "resize"
    | "lasso"
    | "box"
    | "frame"
    | "erase";
  start: Point;
  screen: Point;
  view: View;
  points: Point[];
  originals: BoardNode[];
  id?: string;
  distance?: number;
  bounds?: Bounds;
  erased?: Set<string>;
  shift?: boolean;
};
const isInput = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  Boolean(target.closest('input, textarea, [contenteditable="true"]'));
const saveBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
const same = equalNode;
type UpdateStatus = {
  version: string;
  latest: string | null;
  available: boolean;
  canInstall: boolean;
  status: "idle" | "running" | "failed";
  error: string | null;
};
type BoardSummary = {
  id: string;
  name: string;
  updatedAt: string;
  count: number;
};
export default function App() {
  const [activeBoard, setActiveBoard] = useState(
    () =>
      new URLSearchParams(location.search).get("board") ||
      localStorage.getItem("whiteboard-active") ||
      "default",
  );
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  useEffect(() => {
    fetch("/api/boards")
      .then((r) => r.json())
      .then((result) => {
        setBoards(result.boards);
        setActiveBoard((current) =>
          result.boards.some((b: BoardSummary) => b.id === current)
            ? current
            : result.boards[0]?.id || "default",
        );
      })
      .catch(() => {});
    const pop = () =>
      setActiveBoard(
        new URLSearchParams(location.search).get("board") || "default",
      );
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  useEffect(() => {
    localStorage.setItem("whiteboard-active", activeBoard);
  }, [activeBoard]);
  const selectBoard = (id: string, replace = false) => {
    const url = new URL(location.href);
    url.searchParams.set("board", id);
    history[replace ? "replaceState" : "pushState"](null, "", url);
    setActiveBoard(id);
  };
  const deleteBoard = async (id: string) => {
    const response = await fetch(`/api/boards/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!response.ok)
      throw new Error(
        (await response.json().catch(() => null))?.error ||
          "Could not delete whiteboard.",
      );
    setBoards((current) => current.filter((b) => b.id !== id));
  };
  // The open board was deleted here or on another device: move to the newest one.
  const boardGone = () =>
    fetch("/api/boards")
      .then((r) => r.json())
      .then((result) => {
        setBoards(result.boards);
        if (result.boards[0]) selectBoard(result.boards[0].id, true);
      })
      .catch(() => {});
  const createBoard = async (name: string) => {
    const response = await fetch("/api/boards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not create whiteboard.");
    selectBoard(result.id);
  };
  return (
    <Whiteboard
      key={activeBoard}
      boardId={activeBoard}
      boards={boards}
      onLibrary={setBoards}
      onSelectBoard={selectBoard}
      onCreateBoard={createBoard}
      onDeleteBoard={deleteBoard}
      onBoardGone={boardGone}
    />
  );
}
function Whiteboard({
  boardId,
  boards,
  onLibrary,
  onSelectBoard,
  onCreateBoard,
  onDeleteBoard,
  onBoardGone,
}: {
  boardId: string;
  boards: BoardSummary[];
  onLibrary: (boards: BoardSummary[]) => void;
  onSelectBoard: (id: string) => void;
  onCreateBoard: (name: string) => Promise<void>;
  onDeleteBoard: (id: string) => Promise<void>;
  onBoardGone: () => void;
}) {
  const [notice, setNotice] = useState("");
  const notify = useCallback((message: string) => setNotice(message), []);
  const board = useBoard(boardId, notify, onLibrary, onBoardGone);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0][1]);
  const [width, setWidth] = useState(2.5);
  const [view, setViewState] = useState<View>(() => {
    try {
      return (
        JSON.parse(
          localStorage.getItem(`whiteboard-view:${boardId}`) || "null",
        ) || { x: 0, y: 0, z: 1 }
      );
    } catch {
      return { x: 0, y: 0, z: 1 };
    }
  });
  const viewRef = useRef(view);
  const setView = (next: View) => {
    viewRef.current = next;
    setViewState(next);
  };
  const [selection, setSelectionState] = useState<string[]>([]);
  const selectionRef = useRef(selection);
  const setSelection = (next: string[]) => {
    selectionRef.current = next;
    setSelectionState(next);
  };
  const [drafts, setDrafts] = useState<BoardNode[]>([]);
  const [trace, setTrace] = useState<Point[]>([]);
  const [box, setBox] = useState<Bounds | null>(null);
  const [erased, setErased] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<{
    node: BoardNode;
    value: string;
    marks?: Mark[];
    isNew: boolean;
  } | null>(null);
  const [panel, setPanel] = useState<
    "connect" | "help" | "settings" | "export" | null
  >(null);
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  useEffect(() => {
    if (!libraryOpen) setConfirmDelete(null);
  }, [libraryOpen]);
  const [boardSearch, setBoardSearch] = useState("");
  const [newBoardName, setNewBoardName] = useState("");
  const [update, setUpdate] = useState<UpdateStatus | null>(null);
  const [info, setInfo] = useState<{ urls: string[]; ocr: boolean } | null>(
    null,
  );
  const [qr, setQr] = useState("");
  const [autoText, setAutoText] = useState(
    () => localStorage.getItem("whiteboard-auto-text") === "true",
  );
  const [autoState, setAutoState] = useState<AutoTextState>("off");
  const [pencilOnly, setPencilOnly] = useState(
    () => localStorage.getItem("whiteboard-pencil") === "true",
  );
  const [grid, setGrid] = useState(
    () => localStorage.getItem("whiteboard-grid") === "true",
  );
  const [busy, setBusy] = useState(false);
  const [draggingOver, setDraggingOver] = useState(false);
  const [, setHistoryVersion] = useState(0);
  const [title, setTitle] = useState(board.name);
  const history = useRef<History[]>([]),
    future = useRef<History[]>([]);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const penPointer = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null),
    fileRef = useRef<HTMLInputElement>(null),
    importRef = useRef<HTMLInputElement>(null),
    editorRef = useRef<HTMLTextAreaElement>(null),
    richRef = useRef<HTMLDivElement>(null);
  const spaceDown = useRef(false),
    lastPreview = useRef(0),
    lastCursor = useRef(0);
  const recognitionCallback = useRef(recognize);
  recognitionCallback.current = recognize;
  const automaticInk = useRef<ReturnType<typeof createAutoTextQueue> | null>(
    null,
  );
  if (!automaticInk.current)
    automaticInk.current = createAutoTextQueue({
      lookup: (id) => board.nodesRef.current.find((n) => n.id === id),
      recognize: (ids, current) =>
        recognitionCallback.current(ids, true, current),
      onState: setAutoState,
    });
  const dimensions = useRef({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const resize = () => {
      dimensions.current = { w: window.innerWidth, h: window.innerHeight };
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    localStorage.setItem("whiteboard-pencil", String(pencilOnly));
  }, [pencilOnly]);
  useEffect(() => {
    localStorage.setItem("whiteboard-grid", String(grid));
  }, [grid]);
  useEffect(() => {
    const timer = setTimeout(
      () =>
        localStorage.setItem(
          `whiteboard-view:${boardId}`,
          JSON.stringify(view),
        ),
      200,
    );
    return () => clearTimeout(timer);
  }, [view, boardId]);
  useEffect(
    () => () => {
      localStorage.setItem(
        `whiteboard-view:${boardId}`,
        JSON.stringify(viewRef.current),
      );
    },
    [boardId],
  );
  useEffect(() => {
    fetch("/api/info")
      .then((r) => r.json())
      .then(setInfo)
      .catch(() => {});
  }, []);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetch("/api/update")
        .then((r) => r.json())
        .then((u: UpdateStatus) => !cancelled && setUpdate(u))
        .catch(() => {});
    load();
    // Poll quickly while Homebrew works, otherwise re-check a few times a day.
    const timer = setInterval(
      load,
      update?.status === "running" ? 3000 : 60 * 60 * 1000,
    );
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [update?.status]);
  useEffect(() => {
    if (update?.status === "failed" && update.error) notify(update.error);
  }, [update?.status]);
  async function installUpdate() {
    if (!update?.canInstall || update.status === "running") return;
    setUpdate({ ...update, status: "running", error: null });
    try {
      const res = await fetch("/api/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!res.ok) throw new Error((await res.json()).error);
      notify("Updating with Homebrew. Whiteboard will reopen when it's done.");
    } catch (error) {
      setUpdate({ ...update, status: "failed", error: null });
      notify(
        error instanceof Error ? error.message : "Could not start the update.",
      );
    }
  }
  useEffect(() => {
    setTitle(board.name);
    document.title = `${board.name} — Whiteboard`;
  }, [board.name]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(""), 5500);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  useEffect(() => {
    if (!editor) return;
    const rich = richRef.current;
    if (!rich) {
      editorRef.current?.focus();
      if (editor.isNew) editorRef.current?.select();
      return;
    }
    // The rich editor is uncontrolled: fill it once, then read it back on input.
    rich.innerHTML = toHtml(editor.value, editor.marks);
    rich.focus();
    const range = document.createRange();
    range.selectNodeContents(rich);
    if (!editor.isNew) range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, [editor?.node.id]);
  useEffect(() => {
    if (panel === "connect" && info?.urls[0])
      QRCode.toDataURL(
        `${info.urls[0]}/?board=${encodeURIComponent(boardId)}`,
        { width: 220, margin: 1, color: { dark: "#315c47", light: "#ffffff" } },
      ).then(setQr);
  }, [panel, info]);
  useEffect(() => {
    localStorage.setItem("whiteboard-auto-text", String(autoText));
    automaticInk.current!.setEnabled(autoText);
  }, [autoText]);
  useEffect(() => () => automaticInk.current!.dispose(), []);
  useEffect(() => {
    if (!panel || panel === "settings") return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const getFocusable = () => [
      ...(dialog?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input, summary, [tabindex="0"]',
      ) || []),
    ];
    getFocusable()[0]?.focus();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setPanel(null);
      }
      if (e.key === "Tab") {
        const elements = getFocusable(),
          first = elements[0],
          last = elements.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      previous?.focus();
    };
  }, [panel]);
  const world = (p: Point): Point => ({
    x: (p.x - viewRef.current.x) / viewRef.current.z,
    y: (p.y - viewRef.current.y) / viewRef.current.z,
  });
  const center = () =>
    world({ x: dimensions.current.w / 2, y: dimensions.current.h / 2 });
  function commit(
    upserts: BoardNode[],
    removes: string[] = [],
    remember = true,
  ) {
    const ids = new Set([...upserts.map((n) => n.id), ...removes]);
    if (remember) {
      history.current.push({
        before: board.nodesRef.current.filter((n) => ids.has(n.id)),
        after: upserts,
      });
      if (history.current.length > 100) history.current.shift();
      future.current = [];
      setHistoryVersion((v) => v + 1);
    }
    board.commit(upserts, removes);
  }
  function undo(redo = false) {
    const from = redo ? future : history,
      to = redo ? history : future;
    const entry = from.current.pop();
    if (!entry) return;
    const expected = redo ? entry.before : entry.after,
      target = redo ? entry.after : entry.before;
    const ids = new Set([...entry.before, ...entry.after].map((n) => n.id));
    const current = new Map(board.nodesRef.current.map((n) => [n.id, n]));
    const allowed = [...ids].filter((id) =>
      same(
        current.get(id),
        expected.find((n) => n.id === id),
      ),
    );
    const replacements = target.filter((n) => allowed.includes(n.id));
    board.commit(
      replacements,
      allowed.filter((id) => !replacements.some((n) => n.id === id)),
    );
    to.current.push(entry);
    setSelection([]);
    setHistoryVersion((v) => v + 1);
    if (allowed.length < ids.size)
      notify(
        "Some objects changed on another device and were left as they are.",
      );
  }
  function selectedNodes() {
    return board.nodesRef.current.filter((n) =>
      selectionRef.current.includes(n.id),
    );
  }
  function removeSelection() {
    const ids = selectionRef.current;
    if (ids.length) {
      commit([], ids);
      setSelection([]);
    }
  }
  function duplicate(nodes = selectedNodes(), offset = 28) {
    if (!nodes.length) return;
    const copies = nodes.map((n) => ({
      ...n,
      id: uid(),
      x: n.x + offset,
      y: n.y + offset,
    }));
    commit(copies);
    setSelection(copies.map((n) => n.id));
    setTool("select");
  }
  function fit(nodes = board.nodesRef.current) {
    const b = boundsOf(nodes);
    if (!b) {
      setView({ x: 0, y: 0, z: 1 });
      return;
    }
    const { w, h } = dimensions.current;
    const z = Math.min(
      2,
      Math.max(
        0.1,
        Math.min((w - 180) / Math.max(b.w, 1), (h - 190) / Math.max(b.h, 1)),
      ),
    );
    setView({
      z,
      x: w / 2 - (b.x + b.w / 2) * z,
      y: h / 2 - (b.y + b.h / 2) * z,
    });
  }
  function zoom(
    factor: number,
    point = { x: dimensions.current.w / 2, y: dimensions.current.h / 2 },
  ) {
    const v = viewRef.current,
      at = world(point),
      z = Math.max(0.1, Math.min(5, v.z * factor));
    setView({ z, x: point.x - at.x * z, y: point.y - at.y * z });
  }
  useEffect(() => {
    const svg = svgRef.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey)
        zoom(Math.exp(-event.deltaY * 0.008), {
          x: event.clientX,
          y: event.clientY,
        });
      else
        setView({
          ...viewRef.current,
          x: viewRef.current.x - event.deltaX,
          y: viewRef.current.y - event.deltaY,
        });
    };
    svg.addEventListener("wheel", wheel, { passive: false });
    return () => svg.removeEventListener("wheel", wheel);
  }, []);
  async function recognize(
    ids = selectionRef.current,
    automatic = false,
    canApply = () => true,
  ): Promise<boolean> {
    const strokes = board.nodesRef.current.filter(
      (n) => ids.includes(n.id) && n.type === "stroke" && n.width < 14,
    );
    if (!strokes.length) {
      if (!automatic)
        notify("Lasso some handwriting first, then choose Convert to text.");
      return false;
    }
    if (!info?.ocr) {
      if (!automatic)
        notify("Enable local recognition with npm run ocr:build on your Mac.");
      return false;
    }
    setBusy(true);
    try {
      // Render black ink regardless of the chosen pen colour for better recognition.
      const { blob, bounds } = await rasterize(
        strokes.map((n) => ({ ...n, color: "#000000" })),
        30,
      );
      const response = await fetch("/api/recognize", {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: blob,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      let coordinateBounds = bounds;
      let lines = (
        result.lines as {
          text: string;
          confidence: number;
          x: number;
          y: number;
          width: number;
          height: number;
        }[]
      ).filter((l) => l.confidence >= 0.25 && l.text.trim());
      if (
        result.engine === "ollama" &&
        typeof result.text === "string" &&
        result.text.trim()
      ) {
        const textLines = result.text
          .trim()
          .split("\n")
          .filter((line: string) => line.trim());
        coordinateBounds = boundsOf(strokes)!;
        lines = textLines.map((text: string, i: number) => ({
          text,
          confidence: 1,
          x: 0,
          y: i / textLines.length,
          width: 1,
          height: 0.85 / textLines.length,
        }));
      }
      if (!canApply()) return false;
      if (!lines.length) {
        if (!automatic)
          notify(
            "No clear writing found. Try larger letters or select a whole word.",
          );
        return false;
      }
      // A delayed recognition result must never replace ink edited on another device.
      if (
        strokes.some(
          (n) =>
            !same(
              n,
              board.nodesRef.current.find((current) => current.id === n.id),
            ),
        )
      ) {
        if (!automatic)
          notify("The handwriting changed. Select it and try again.");
        return false;
      }
      const replacements: BoardNode[] = lines.map((line) => {
        const fontSize = Math.max(
          16,
          Math.min(90, line.height * coordinateBounds.h * 1.15),
        );
        return {
          id: uid(),
          type: "text",
          x: coordinateBounds.x + line.x * coordinateBounds.w,
          y: coordinateBounds.y + line.y * coordinateBounds.h,
          w: Math.max(
            line.width * coordinateBounds.w + 15,
            line.text.length * fontSize * 0.6,
          ),
          h: fontSize * 1.5,
          text: line.text,
          fontSize,
          color: strokes[0].color,
          width: 1,
        };
      });
      commit(
        replacements,
        strokes.map((n) => n.id),
      );
      if (!automatic) {
        setSelection(replacements.map((n) => n.id));
        setTool("select");
        notify("Converted to text. Undo restores your handwriting.");
      }
      return true;
    } catch (error) {
      if (canApply())
        notify(
          error instanceof Error
            ? error.message
            : "Recognition could not finish.",
        );
      if (automatic) throw error;
      return false;
    } finally {
      setBusy(false);
    }
  }
  function edit(node: BoardNode, isNew = false) {
    setEditor({ node, value: node.text || "", marks: node.marks, isNew });
    setSelection([node.id]);
  }
  function syncRichEditor() {
    const rich = richRef.current;
    if (!rich) return;
    const { text, marks } = fromDom(rich);
    setEditor((current) => current && { ...current, value: text, marks });
  }
  function finishEdit(cancel = false) {
    if (!editor) return;
    const value = editor.value.trimEnd();
    if (!cancel && value.trim()) {
      const node: BoardNode = { ...editor.node, text: value };
      const marks =
        node.type === "frame" ? undefined : normalizeMarks(value, editor.marks);
      if (marks) node.marks = marks;
      else delete node.marks;
      if (node.type !== "frame")
        node.h = Math.max(
          node.type === "note" ? 160 : 32,
          wrapText(
            value,
            node.w - (node.type === "note" ? 40 : 0),
            node.fontSize || 22,
          ).length *
            (node.fontSize || 22) *
            1.4 +
            (node.type === "note" ? 40 : 0),
        );
      if (
        editor.isNew ||
        !same(
          node,
          board.nodesRef.current.find((n) => n.id === node.id),
        )
      )
        commit([node]);
    }
    setEditor(null);
  }
  function preview(nodes: BoardNode[], force = false) {
    setDrafts(nodes);
    if (force || Date.now() - lastPreview.current > 40) {
      board.preview(nodes);
      lastPreview.current = Date.now();
    }
  }
  function down(event: React.PointerEvent<SVGSVGElement>) {
    if (editor) return;
    if (event.button !== 0 && event.button !== 1) return;
    if (event.pointerType === "touch" && penPointer.current !== null) return;
    if (event.pointerType === "pen") {
      if (pointers.current.size) {
        pointers.current.clear();
        gesture.current = null;
        preview([], true);
        setBox(null);
        setTrace([]);
      }
      penPointer.current = event.pointerId;
    }
    const screen = { x: event.clientX, y: event.clientY },
      p = world(screen);
    pointers.current.set(event.pointerId, screen);
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    if (event.pointerType === "touch" && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()],
        mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      gesture.current = {
        kind: "pinch",
        start: world(mid),
        screen: mid,
        view: { ...viewRef.current },
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        points: [],
        originals: [],
      };
      preview([], true);
      setTrace([]);
      setBox(null);
      setErased(new Set());
      return;
    }
    if (pointers.current.size > 1) return;
    const base = {
      start: p,
      screen,
      view: { ...viewRef.current },
      points: [p],
      originals: [] as BoardNode[],
    };
    if (
      tool === "hand" ||
      spaceDown.current ||
      event.button === 1 ||
      (event.pointerType === "touch" && pencilOnly)
    ) {
      gesture.current = { ...base, kind: "pan" };
      return;
    }
    if (tool === "pen" || tool === "highlighter") {
      if (tool === "pen") automaticInk.current!.begin();
      setSelection([]);
      gesture.current = { ...base, kind: "stroke", id: uid() };
      preview([
        strokeFromPoints(
          [p],
          color,
          tool === "highlighter" ? 22 : width,
          gesture.current.id!,
        ),
      ]);
      return;
    }
    if (tool === "eraser") {
      const found = board.nodesRef.current.filter(
        (n) => n.type === "stroke" && hitNode(n, p, 12 / viewRef.current.z),
      );
      const ids = new Set(found.map((n) => n.id));
      gesture.current = { ...base, kind: "erase", erased: ids };
      setErased(new Set(ids));
      return;
    }
    if (tool === "text" || tool === "note") {
      const note = tool === "note";
      edit(
        {
          id: uid(),
          type: note ? "note" : "text",
          x: p.x,
          y: p.y,
          w: note ? 230 : 320,
          h: note ? 190 : 48,
          color: note ? NOTE_COLORS[0] : color,
          width: 1,
          fontSize: note ? 19 : 24,
          text: "",
        },
        true,
      );
      setTool("select");
      return;
    }
    if (tool === "frame") {
      setSelection([]);
      gesture.current = { ...base, kind: "frame" };
      return;
    }
    if (tool === "lasso") {
      gesture.current = { ...base, kind: "lasso", shift: event.shiftKey };
      if (!event.shiftKey) setSelection([]);
      setTrace([p]);
      return;
    }
    const selected = selectedNodes(),
      bounds = boundsOf(selected),
      tolerance = 10 / viewRef.current.z;
    if (
      bounds &&
      contains(
        {
          x: bounds.x + bounds.w - tolerance,
          y: bounds.y + bounds.h - tolerance,
          w: tolerance * 2,
          h: tolerance * 2,
        },
        p,
      )
    ) {
      gesture.current = {
        ...base,
        kind: "resize",
        originals: selected,
        bounds,
      };
      return;
    }
    const ordered = [
      ...board.nodesRef.current.filter((n) => n.type === "frame"),
      ...board.nodesRef.current.filter((n) => n.type !== "frame"),
    ];
    const hit = ordered
      .reverse()
      .find((n) => hitNode(n, p, 6 / viewRef.current.z));
    let moving = selected;
    if (hit) {
      if (event.shiftKey) {
        setSelection(
          selectionRef.current.includes(hit.id)
            ? selectionRef.current.filter((id) => id !== hit.id)
            : [...selectionRef.current, hit.id],
        );
        return;
      }
      if (hit.type === "frame") {
        const members = board.nodesRef.current.filter(
          (n) => n.id === hit.id || inside(n, hit),
        );
        moving = [
          ...new Map(
            [
              ...(selectionRef.current.includes(hit.id) ? selected : []),
              ...members,
            ].map((n) => [n.id, n]),
          ).values(),
        ];
        setSelection(moving.map((n) => n.id));
      } else if (!selectionRef.current.includes(hit.id)) {
        moving = [hit];
        setSelection(moving.map((n) => n.id));
      }
      gesture.current = { ...base, kind: "move", originals: moving };
      return;
    }
    if (bounds && contains(bounds, p)) {
      gesture.current = { ...base, kind: "move", originals: selected };
      return;
    }
    if (!event.shiftKey) setSelection([]);
    gesture.current = { ...base, kind: "box", shift: event.shiftKey };
    setBox({ x: p.x, y: p.y, w: 0, h: 0 });
  }
  function move(event: React.PointerEvent<SVGSVGElement>) {
    const screen = { x: event.clientX, y: event.clientY };
    if (pointers.current.has(event.pointerId))
      pointers.current.set(event.pointerId, screen);
    const g = gesture.current,
      p = world(screen);
    if (Date.now() - lastCursor.current > 70) {
      board.cursor(p.x, p.y);
      lastCursor.current = Date.now();
    }
    if (!g) return;
    if (g.kind === "pinch") {
      const [a, b] = [...pointers.current.values()];
      if (!a || !b) return;
      const z = Math.min(
        5,
        Math.max(
          0.1,
          (g.view.z * Math.hypot(a.x - b.x, a.y - b.y)) / g.distance!,
        ),
      );
      setView({
        z,
        x: (a.x + b.x) / 2 - g.start.x * z,
        y: (a.y + b.y) / 2 - g.start.y * z,
      });
      return;
    }
    if (!pointers.current.has(event.pointerId)) return;
    if (g.kind === "pan") {
      setView({
        ...g.view,
        x: g.view.x + screen.x - g.screen.x,
        y: g.view.y + screen.y - g.screen.y,
      });
      return;
    }
    if (g.kind === "stroke") {
      const samples = event.nativeEvent.getCoalescedEvents?.() || [
        event.nativeEvent,
      ];
      for (const sample of samples.length ? samples : [event.nativeEvent]) {
        const point = world({ x: sample.clientX, y: sample.clientY });
        if (
          Math.hypot(
            point.x - g.points.at(-1)!.x,
            point.y - g.points.at(-1)!.y,
          ) >
          0.35 / viewRef.current.z
        )
          g.points.push(point);
      }
      preview([
        strokeFromPoints(
          g.points,
          color,
          tool === "highlighter" ? 22 : width,
          g.id!,
        ),
      ]);
      return;
    }
    if (g.kind === "lasso") {
      if (
        Math.hypot(p.x - g.points.at(-1)!.x, p.y - g.points.at(-1)!.y) >
        3 / viewRef.current.z
      ) {
        g.points.push(p);
        setTrace([...g.points]);
      }
      return;
    }
    if (g.kind === "box" || g.kind === "frame") {
      setBox({
        x: Math.min(p.x, g.start.x),
        y: Math.min(p.y, g.start.y),
        w: Math.abs(p.x - g.start.x),
        h: Math.abs(p.y - g.start.y),
      });
      return;
    }
    if (g.kind === "move") {
      preview(
        g.originals.map((n) => ({
          ...n,
          x: n.x + p.x - g.start.x,
          y: n.y + p.y - g.start.y,
        })),
      );
      return;
    }
    if (g.kind === "resize") {
      const b = g.bounds!,
        sx = Math.max(0.1, (p.x - b.x) / Math.max(b.w, 1)),
        sy = Math.max(0.1, (p.y - b.y) / Math.max(b.h, 1));
      const hasImage = g.originals.some((n) => n.type === "image"),
        scale = hasImage || event.shiftKey ? Math.max(sx, sy) : null;
      preview(
        g.originals.map((n) => ({
          ...n,
          x: b.x + (n.x - b.x) * (scale || sx),
          y: b.y + (n.y - b.y) * (scale || sy),
          w: n.w * (scale || sx),
          h: n.h * (scale || sy),
          points: n.points?.map((q) => ({
            ...q,
            x: q.x * (scale || sx),
            y: q.y * (scale || sy),
          })),
          fontSize: n.fontSize
            ? Math.min(300, Math.max(8, n.fontSize * (scale || sy)))
            : undefined,
        })),
      );
      return;
    }
    if (g.kind === "erase") {
      for (const n of board.nodesRef.current)
        if (n.type === "stroke" && hitNode(n, p, 12 / viewRef.current.z))
          g.erased!.add(n.id);
      setErased(new Set(g.erased));
    }
  }
  function up(event: React.PointerEvent<SVGSVGElement>, cancel = false) {
    if (!pointers.current.has(event.pointerId)) return;
    if (penPointer.current === event.pointerId) penPointer.current = null;
    pointers.current.delete(event.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pinch" && pointers.current.size) return;
    gesture.current = null;
    if (!cancel) {
      const p = world({ x: event.clientX, y: event.clientY });
      if (g.kind === "stroke") {
        const n = strokeFromPoints(
          g.points,
          color,
          tool === "highlighter" ? 22 : width,
          g.id!,
        );
        commit([n]);
        if (tool === "pen") automaticInk.current!.add(n);
      } else if (
        (g.kind === "move" || g.kind === "resize") &&
        drafts.length &&
        Math.hypot(p.x - g.start.x, p.y - g.start.y) > 0.5
      ) {
        const safe = drafts.filter((n) =>
          same(
            g.originals.find((o) => o.id === n.id),
            board.nodesRef.current.find((current) => current.id === n.id),
          ),
        );
        commit(safe);
      } else if (g.kind === "erase" && g.erased!.size)
        commit([], [...g.erased!]);
      else if (g.kind === "lasso") {
        const found = board.nodesRef.current.filter(
          (n) =>
            n.type !== "frame" &&
            inPolygon({ x: n.x + n.w / 2, y: n.y + n.h / 2 }, g.points),
        );
        setSelection([
          ...new Set([
            ...(g.shift ? selectionRef.current : []),
            ...found.map((n) => n.id),
          ]),
        ]);
        setTool("select");
      } else if (g.kind === "box") {
        const b = {
          x: Math.min(p.x, g.start.x),
          y: Math.min(p.y, g.start.y),
          w: Math.abs(p.x - g.start.x),
          h: Math.abs(p.y - g.start.y),
        };
        const found = board.nodesRef.current.filter((n) => inside(n, b));
        setSelection([
          ...new Set([
            ...(g.shift ? selectionRef.current : []),
            ...found.map((n) => n.id),
          ]),
        ]);
      } else if (g.kind === "frame") {
        const b = {
          x: Math.min(p.x, g.start.x),
          y: Math.min(p.y, g.start.y),
          w: Math.abs(p.x - g.start.x),
          h: Math.abs(p.y - g.start.y),
        };
        const node: BoardNode = {
          ...b,
          w: Math.max(300, b.w),
          h: Math.max(240, b.h),
          id: uid(),
          type: "frame",
          color: "#50725b",
          width: 1,
          text: `Section ${board.nodesRef.current.filter((n) => n.type === "frame").length + 1}`,
        };
        edit(node, true);
        setTool("select");
      }
    }
    if (cancel && g.kind === "stroke") automaticInk.current!.cancelStroke();
    preview([], true);
    setTrace([]);
    setBox(null);
    setErased(new Set());
  }
  function doubleClick(event: React.MouseEvent<SVGSVGElement>) {
    if (tool !== "select") return;
    const p = world({ x: event.clientX, y: event.clientY });
    const n = [...board.nodesRef.current].reverse().find((n) => hitNode(n, p));
    if (n && ["text", "note", "frame"].includes(n.type)) edit(n);
    if (n?.type === "file" && n.url) window.open(n.url, "_blank", "noopener");
  }
  async function uploadFiles(files: File[], at = center()) {
    if (!files.length) return;
    setBusy(true);
    try {
      const added: BoardNode[] = [];
      for (const [i, file] of files.entries()) {
        if (file.size > 20 * 1024 * 1024) {
          notify(`${file.name} is larger than 20 MB.`);
          continue;
        }
        const response = await fetch("/api/files", {
          method: "POST",
          headers: {
            "Content-Type": "application/octet-stream",
            "X-File-Name": encodeURIComponent(file.name),
          },
          body: file,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        const n: BoardNode = {
          id: uid(),
          type: "file",
          x: at.x + i * 24,
          y: at.y + i * 24,
          w: 300,
          h: 72,
          color,
          width: 1,
          ...result,
        };
        if (/\.(png|jpe?g|gif|webp|avif)$/i.test(file.name)) {
          try {
            const image = new Image();
            image.src = result.url;
            await image.decode();
            const ratio = Math.min(
              1,
              600 / image.naturalWidth,
              600 / image.naturalHeight,
            );
            n.type = "image";
            n.w = image.naturalWidth * ratio;
            n.h = image.naturalHeight * ratio;
          } catch {
            /* Keep unsupported images as downloadable files. */
          }
        }
        added.push(n);
      }
      if (added.length) {
        commit(added);
        setSelection(added.map((n) => n.id));
        setTool("select");
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not add files.");
    } finally {
      setBusy(false);
    }
  }
  function pasteText(text: string, at = center()) {
    if (!text.trim()) return;
    const n: BoardNode = {
      id: uid(),
      type: "text",
      x: at.x,
      y: at.y,
      w: 380,
      h: 40,
      text: text.slice(0, 100000),
      color,
      width: 1,
      fontSize: 22,
    };
    n.h = wrapText(n.text!, n.w, 22).length * 30.8;
    commit([n]);
    setSelection([n.id]);
    setTool("select");
  }
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (isInput(e.target) || panel) return;
      const modifier = e.metaKey || e.ctrlKey;
      if (e.code === "Space") {
        e.preventDefault();
        spaceDown.current = true;
      }
      if (modifier && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo(e.shiftKey);
        return;
      }
      if (modifier && e.key.toLowerCase() === "y") {
        e.preventDefault();
        undo(true);
        return;
      }
      if (modifier && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicate();
        return;
      }
      const format = (
        { b: "b", i: "i", u: "u" } as Record<string, StyleKey | undefined>
      )[e.key.toLowerCase()];
      if (modifier && format && !e.altKey && !e.shiftKey) {
        const targets = selectedNodes().filter(
          (n) => (n.type === "text" || n.type === "note") && n.text,
        );
        if (targets.length) {
          e.preventDefault();
          const on = !targets.every((n) => hasAll(n.text!, n.marks, format));
          commit(
            targets.map((n) => {
              const next: BoardNode = {
                ...n,
                marks: setAll(n.text!, n.marks, format, on),
              };
              if (!next.marks) delete next.marks;
              return next;
            }),
          );
        }
        return;
      }
      if (modifier && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelection(board.nodesRef.current.map((n) => n.id));
        setTool("select");
        return;
      }
      if (modifier) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeSelection();
      }
      if (e.key === "Escape") {
        setSelection([]);
        setTool("select");
        setLibraryOpen(false);
      }
      if (e.key === "0") fit();
      if (e.key === "+" || e.key === "=") zoom(1.2);
      if (e.key === "-") zoom(1 / 1.2);
      const match = TOOLS.find(
        (t) => t.key.toLowerCase() === e.key.toLowerCase(),
      );
      if (match) {
        setTool(match.id);
        if (match.id !== "select") setSelection([]);
      }
      if (e.key === "?") setPanel("help");
      if (e.key.startsWith("Arrow") && selectionRef.current.length) {
        e.preventDefault();
        const amount = e.shiftKey ? 10 : 1;
        commit(
          selectedNodes().map((n) => ({
            ...n,
            x:
              n.x +
              (e.key === "ArrowRight"
                ? amount
                : e.key === "ArrowLeft"
                  ? -amount
                  : 0),
            y:
              n.y +
              (e.key === "ArrowDown"
                ? amount
                : e.key === "ArrowUp"
                  ? -amount
                  : 0),
          })),
        );
      }
    };
    const keyup = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceDown.current = false;
    };
    const blur = () => {
      spaceDown.current = false;
      automaticInk.current!.cancelStroke();
      pointers.current.clear();
      penPointer.current = null;
      gesture.current = null;
      setDrafts([]);
      setTrace([]);
      setBox(null);
      setErased(new Set());
    };
    const copy = (e: ClipboardEvent) => {
      if (isInput(e.target) || !selectedNodes().length || panel) return;
      e.preventDefault();
      e.clipboardData?.setData(
        "application/x-whiteboard",
        JSON.stringify(selectedNodes()),
      );
      e.clipboardData?.setData(
        "text/plain",
        selectedNodes()
          .map((n) => n.text || n.name || "")
          .join("\n"),
      );
      if (e.type === "cut") removeSelection();
    };
    const paste = (e: ClipboardEvent) => {
      if (isInput(e.target) || panel) return;
      const custom = e.clipboardData?.getData("application/x-whiteboard");
      if (custom) {
        try {
          duplicate(JSON.parse(custom));
          e.preventDefault();
          return;
        } catch {
          /* Fall back to ordinary clipboard contents. */
        }
      }
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) {
        e.preventDefault();
        void uploadFiles(files);
        return;
      }
      const text = e.clipboardData?.getData("text/plain");
      if (text) {
        e.preventDefault();
        pasteText(text);
      }
    };
    const desktopMenu = (event: Event) => {
      const action = (event as CustomEvent<string>).detail;
      const input = isInput(document.activeElement);
      if (action === "undo" || action === "redo") {
        if (input) document.execCommand(action);
        else undo(action === "redo");
      } else if (action === "select-all") {
        if (input) document.execCommand("selectAll");
        else {
          setSelection(board.nodesRef.current.map((n) => n.id));
          setTool("select");
        }
      } else if (action === "boards" || action === "new") {
        setLibraryOpen(true);
        if (action === "new")
          requestAnimationFrame(() =>
            document
              .querySelector<HTMLInputElement>(
                '[aria-label="New whiteboard name"]',
              )
              ?.focus(),
          );
      } else if (action === "export") setPanel("export");
    };
    window.addEventListener("whiteboard:menu", desktopMenu);
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    window.addEventListener("blur", blur);
    window.addEventListener("copy", copy);
    window.addEventListener("cut", copy);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("whiteboard:menu", desktopMenu);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", blur);
      window.removeEventListener("copy", copy);
      window.removeEventListener("cut", copy);
      window.removeEventListener("paste", paste);
    };
  });
  async function exportBoard(kind: "json" | "png") {
    try {
      if (kind === "png") {
        const { blob } = await rasterize(board.nodesRef.current);
        saveBlob(blob, `${board.name}.png`);
      } else {
        const response = await fetch(
          `/api/export?board=${encodeURIComponent(boardId)}`,
        );
        if (!response.ok) throw new Error("Could not export board.");
        saveBlob(await response.blob(), `${board.name}.whiteboard.json`);
      }
      setPanel(null);
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Could not export board.",
      );
    }
  }
  async function importBoard(file: File) {
    setBusy(true);
    try {
      const content = JSON.parse(await file.text());
      if (!Array.isArray(content.nodes) || content.nodes.length > 5000)
        throw new Error(
          "Choose a whiteboard JSON backup with up to 5,000 objects.",
        );
      // Validate untrusted imports on the server before using them in the canvas.
      const response = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(content),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      const originals = result.nodes as BoardNode[],
        b = boundsOf(originals),
        at = center();
      const added = originals.map((n) => ({
        ...n,
        id: uid(),
        x: n.x - (b?.x || 0) + at.x,
        y: n.y - (b?.y || 0) + at.y,
      }));
      commit(added);
      setSelection(added.map((n) => n.id));
      setTool("select");
      fit(added);
      setPanel(null);
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : "This backup could not be opened.",
      );
    } finally {
      setBusy(false);
    }
  }
  const remoteNodes = Object.values(board.remotes).flatMap(
    (r) => r.nodes || [],
  );
  const allPreviews = [...remoteNodes, ...drafts];
  const previewIds = new Set(allPreviews.map((n) => n.id));
  const visible = board.nodes.filter(
    (n) =>
      !previewIds.has(n.id) && !erased.has(n.id) && n.id !== editor?.node.id,
  );
  const renderNodes = [...visible, ...allPreviews];
  const chosen = renderNodes.filter((n) => selection.includes(n.id));
  const selectedBounds = boundsOf(chosen);
  const frames = board.nodes.filter((n) => n.type === "frame");
  const offline = board.status === "offline";
  const activeTool = TOOLS.find((t) => t.id === tool)!;
  return (
    <main className={`app tool-${tool}`}>
      <svg
        ref={svgRef}
        className="board"
        aria-label="Whiteboard canvas"
        role="application"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e) => up(e)}
        onPointerCancel={(e) => up(e, true)}
        onDoubleClick={doubleClick}
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={(e) => {
          e.preventDefault();
          setDraggingOver(true);
        }}
        onDragLeave={() => setDraggingOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDraggingOver(false);
          const at = world({ x: e.clientX, y: e.clientY });
          if (e.dataTransfer.files.length)
            void uploadFiles([...e.dataTransfer.files], at);
          else pasteText(e.dataTransfer.getData("text/plain"), at);
        }}
      >
        <defs>
          <pattern
            id="dots"
            x={view.x % (24 * view.z)}
            y={view.y % (24 * view.z)}
            width={24 * view.z}
            height={24 * view.z}
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1" cy="1" r=".8" fill="#d8ded9" />
          </pattern>
        </defs>
        {grid && <rect width="100%" height="100%" fill="url(#dots)" />}
        <g transform={`translate(${view.x} ${view.y}) scale(${view.z})`}>
          {renderNodes
            .filter((n) => n.type === "frame")
            .map((n) => (
              <NodeView key={n.id} node={n} />
            ))}
          {renderNodes
            .filter((n) => n.type !== "frame")
            .map((n) => (
              <NodeView key={n.id} node={n} />
            ))}
          {selectedBounds && !editor && (
            <g className="selection-outline">
              <rect
                x={selectedBounds.x - 5 / view.z}
                y={selectedBounds.y - 5 / view.z}
                width={selectedBounds.w + 10 / view.z}
                height={selectedBounds.h + 10 / view.z}
                fill="none"
                stroke="#628b72"
                strokeWidth={1 / view.z}
                strokeDasharray={`${4 / view.z} ${3 / view.z}`}
              />
              <rect
                x={selectedBounds.x + selectedBounds.w - 4 / view.z}
                y={selectedBounds.y + selectedBounds.h - 4 / view.z}
                width={8 / view.z}
                height={8 / view.z}
                fill="white"
                stroke="#3c7356"
                strokeWidth={1.5 / view.z}
              />
            </g>
          )}
          {trace.length > 1 && (
            <path
              d={pathOf(trace) + "Z"}
              fill="#3c7356"
              fillOpacity=".06"
              stroke="#3c7356"
              strokeWidth={1.5 / view.z}
              strokeDasharray={`${5 / view.z} ${4 / view.z}`}
            />
          )}
          {box && (
            <rect
              {...box}
              rx={tool === "frame" ? 10 : 0}
              fill="#3c7356"
              fillOpacity=".05"
              stroke="#3c7356"
              strokeWidth={1 / view.z}
              strokeDasharray={`${5 / view.z} ${4 / view.z}`}
            />
          )}
          {Object.entries(board.remotes).map(
            ([peer, remote]) =>
              remote.x !== undefined &&
              remote.y !== undefined && (
                <g
                  key={peer}
                  transform={`translate(${remote.x} ${remote.y}) scale(${1 / view.z})`}
                  pointerEvents="none"
                >
                  <path
                    d="M0 0L4 16L8 10L15 8Z"
                    fill="#8a79b4"
                    stroke="white"
                    strokeWidth="1.5"
                  />
                  <rect
                    x="11"
                    y="18"
                    width="84"
                    height="22"
                    rx="5"
                    fill="#8a79b4"
                  />
                  <text x="18" y="33" fontSize="11" fill="white">
                    Other device
                  </text>
                </g>
              ),
          )}
        </g>
      </svg>

      <header className="topbar">
        <div className="brand">
          <button
            className={`board-library-button ${libraryOpen ? "active" : ""}`}
            aria-label="Switch whiteboard"
            aria-expanded={libraryOpen}
            onClick={() => setLibraryOpen(!libraryOpen)}
          >
            <Layers2 size={19} />
            <span>Whiteboards</span>
            <ChevronDown size={14} />
          </button>
          <span className="header-divider" />
          <input
            aria-label="Board name"
            className="board-name"
            maxLength={100}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              if (title.trim()) board.rename(title);
              else setTitle(board.name);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        </div>
        <div className="header-actions">
          <span
            className={`save-status ${offline ? "offline" : ""}`}
            title={
              offline
                ? "Changes wait on this device until the laptop reconnects."
                : "Saved to the laptop running Whiteboard."
            }
          >
            {offline ? (
              <WifiOff size={14} />
            ) : board.status === "saving" || board.status === "connecting" ? (
              <LoaderCircle className="spin" size={14} />
            ) : (
              <CheckCheck size={15} />
            )}
            <span>
              {offline
                ? "Offline · waiting to sync"
                : board.status === "saving"
                  ? "Saving…"
                  : board.status === "connecting"
                    ? "Connecting…"
                    : "Saved locally"}
            </span>
          </span>
          <button
            className="icon-button export-toggle"
            title="Export and import"
            aria-label="Export and import"
            onClick={() => setPanel("export")}
          >
            <Download size={18} />
          </button>
          <button
            className="connect-button"
            aria-label="Connect a device"
            onClick={() => setPanel("connect")}
          >
            <Smartphone size={17} />
            <span>Connect a device</span>
            {board.count > 1 && (
              <span className="device-count">{board.count}</span>
            )}
          </button>
        </div>
      </header>

      {libraryOpen && (
        <>
          <div
            className="library-dismiss"
            onClick={() => setLibraryOpen(false)}
          />
          <aside
            className="library-panel floating-surface"
            aria-label="Saved whiteboards"
          >
            <div className="panel-heading">
              <h2>Whiteboards</h2>
              <button
                className="icon-button"
                aria-label="Close whiteboards"
                onClick={() => setLibraryOpen(false)}
              >
                <X size={17} />
              </button>
            </div>
            <input
              className="library-search"
              aria-label="Search whiteboards"
              placeholder="Search whiteboards"
              value={boardSearch}
              onChange={(e) => setBoardSearch(e.target.value)}
            />
            <div className="board-list">
              {boards
                .filter((b) =>
                  b.name.toLowerCase().includes(boardSearch.toLowerCase()),
                )
                .map((b) =>
                  confirmDelete === b.id ? (
                    <div
                      key={b.id}
                      className="board-list-confirm"
                      role="alertdialog"
                      aria-label={`Delete ${b.name}?`}
                    >
                      <span>
                        <strong>Delete “{b.name}”?</strong>
                        <small>
                          {b.count} {b.count === 1 ? "object" : "objects"} will
                          be removed. This can’t be undone.
                        </small>
                      </span>
                      <div>
                        <button
                          autoFocus
                          onClick={() => setConfirmDelete(null)}
                        >
                          Cancel
                        </button>
                        <button
                          className="danger"
                          onClick={async () => {
                            setConfirmDelete(null);
                            try {
                              await onDeleteBoard(b.id);
                              notify(`Deleted “${b.name}”.`);
                            } catch (error) {
                              notify(
                                error instanceof Error
                                  ? error.message
                                  : "Could not delete whiteboard.",
                              );
                            }
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div key={b.id} className="board-list-row">
                      <button
                        className={`board-list-item ${b.id === boardId ? "current" : ""}`}
                        aria-label={`Open ${b.name}`}
                        aria-current={b.id === boardId ? "page" : undefined}
                        onClick={() => {
                          if (b.id !== boardId) onSelectBoard(b.id);
                          setLibraryOpen(false);
                        }}
                      >
                        <SquareDashed size={18} />
                        <span>
                          <strong>{b.name}</strong>
                          <small>
                            {b.count} {b.count === 1 ? "object" : "objects"} ·{" "}
                            {new Date(b.updatedAt).toLocaleDateString(
                              undefined,
                              {
                                month: "short",
                                day: "numeric",
                              },
                            )}
                          </small>
                        </span>
                        {b.id === boardId && <Check size={16} />}
                      </button>
                      {boards.length > 1 && (
                        <button
                          className="board-delete"
                          aria-label={`Delete ${b.name}`}
                          title="Delete whiteboard"
                          disabled={offline}
                          onClick={() => setConfirmDelete(b.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  ),
                )}
              {!boards.some((b) =>
                b.name.toLowerCase().includes(boardSearch.toLowerCase()),
              ) && <p className="no-boards">No whiteboards found.</p>}
            </div>
            <form
              className="new-board-form"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newBoardName.trim()) return;
                try {
                  await onCreateBoard(newBoardName.trim());
                } catch (error) {
                  notify(
                    error instanceof Error
                      ? error.message
                      : "Could not create whiteboard.",
                  );
                }
              }}
            >
              <input
                aria-label="New whiteboard name"
                placeholder="New whiteboard name"
                value={newBoardName}
                maxLength={100}
                onChange={(e) => setNewBoardName(e.target.value)}
              />
              <button
                aria-label="Create whiteboard"
                title="Create whiteboard"
                disabled={!newBoardName.trim() || offline}
              >
                <Plus size={19} />
              </button>
            </form>
            <p className="library-save-note">
              Each whiteboard saves automatically on this laptop.
            </p>
          </aside>
        </>
      )}

      <aside className="tool-rail" aria-label="Drawing tools">
        <div className="tools">
          {TOOLS.map(({ id, label, key, icon: Icon }, index) => (
            <div
              className={index === 2 || index === 6 ? "tool-group-start" : ""}
              key={id}
            >
              <button
                className={`tool-button ${tool === id ? "active" : ""}`}
                aria-label={label}
                aria-pressed={tool === id}
                title={`${label} (${key})`}
                onClick={() => {
                  setTool(id);
                  if (id !== "select") setSelection([]);
                }}
              >
                <Icon size={21} strokeWidth={1.7} />
                <span className="tool-tip">
                  {label}
                  <kbd>{key}</kbd>
                </span>
              </button>
            </div>
          ))}
          <div className="tool-group-start">
            <button
              className="tool-button"
              aria-label="Add images or files"
              title="Add images or files"
              onClick={() => fileRef.current?.click()}
            >
              <ImagePlus size={21} strokeWidth={1.7} />
              <span className="tool-tip">Images & files</span>
            </button>
          </div>
        </div>
        <div className="rail-colors" aria-label="Ink color">
          {COLORS.map(([label, value]) => (
            <button
              key={value}
              aria-label={`${label} ink`}
              title={`${label} ink`}
              className={`color-dot ${color === value ? "chosen" : ""}`}
              style={{ "--swatch": value } as React.CSSProperties}
              onClick={() => {
                setColor(value);
                const selected = selectedNodes().filter(
                  (n) => n.type === "stroke" || n.type === "text",
                );
                if (selected.length)
                  commit(selected.map((n) => ({ ...n, color: value })));
              }}
            />
          ))}
        </div>
        <button
          className={`tool-button settings-button ${panel === "settings" ? "active" : ""}`}
          aria-label="Board settings"
          title="Board settings"
          onClick={() => setPanel(panel === "settings" ? null : "settings")}
        >
          <Settings2 size={19} />
        </button>
      </aside>

      {(tool === "pen" || tool === "highlighter") && (
        <div className="pen-options floating-surface">
          <span className="option-label">
            {tool === "pen" ? "Pen" : "Highlighter"}
          </span>
          <span className="mini-divider" />
          {[1.5, 2.5, 5].map((w) => (
            <button
              key={w}
              title={`${w} pixel pen`}
              aria-label={`${w} pixel pen`}
              aria-pressed={width === w}
              className={`width-choice ${width === w ? "active" : ""}`}
              onClick={() => setWidth(w)}
            >
              <span style={{ width: w + 2, height: w + 2 }} />
            </button>
          ))}
          <span className="mini-divider" />
          <button
            className={`auto-text ${autoText ? "enabled" : ""}`}
            onClick={() => {
              if (!info?.ocr)
                notify(
                  "Run npm run ocr:build on the Mac to enable local recognition.",
                );
              else setAutoText(!autoText);
            }}
            title="Convert handwriting to text after a pause"
            aria-pressed={autoText}
          >
            <Sparkles size={14} />
            <span>Auto text</span>
            <span className={`toggle-dot ${autoText ? "on" : ""}`} />
          </button>
        </div>
      )}

      {autoText && (
        <div className="auto-text-status" role="status" data-state={autoState}>
          {autoState === "working" && (
            <LoaderCircle size={13} className="spin" />
          )}
          <span>
            {
              {
                off: "",
                ready: "Auto text on · write with the pen",
                waiting: "Converts after you pause",
                working: "Recognizing handwriting locally…",
                unrecognized: "No text recognized. Ink kept.",
                converted: "Converted to text · Undo restores ink",
                error: "Recognition failed. Ink kept.",
              }[autoState]
            }
          </span>
          {(autoState === "unrecognized" || autoState === "error") && (
            <button onClick={() => automaticInk.current!.retry()}>Retry</button>
          )}
        </div>
      )}

      {board.nodes.length === 0 && !drafts.length && !editor && (
        <div className="empty-board" aria-hidden="true">
          <p>Draw, paste, or drop files here.</p>
        </div>
      )}

      {editor && (
        <div
          className={`text-editor ${editor.node.type === "note" ? "note-editor" : ""}`}
          style={{
            left: editor.node.x * view.z + view.x,
            top: editor.node.y * view.z + view.y,
            width: editor.node.w * view.z,
            minHeight:
              (editor.node.type === "frame" ? 44 : editor.node.h) * view.z,
            fontSize:
              (editor.node.type === "frame" ? 15 : editor.node.fontSize || 22) *
              view.z,
            color: editor.node.type === "note" ? "#343931" : editor.node.color,
            background:
              editor.node.type === "note" ? editor.node.color : "white",
            padding:
              editor.node.type === "note"
                ? 20 * view.z
                : editor.node.type === "frame"
                  ? 12 * view.z
                  : 0,
          }}
        >
          {editor.node.type === "frame" ? (
            <textarea
              ref={editorRef}
              aria-label="Section name"
              placeholder="Start typing…"
              value={editor.value}
              onChange={(e) => setEditor({ ...editor, value: e.target.value })}
              onBlur={() => finishEdit()}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  finishEdit(true);
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  finishEdit();
                }
              }}
              style={{ minHeight: 28 * view.z }}
            />
          ) : (
            <div
              ref={richRef}
              className={`rich-editor ${editor.value ? "" : "empty"}`}
              contentEditable
              role="textbox"
              aria-multiline="true"
              aria-label="Edit text"
              data-placeholder={
                editor.node.type === "note" ? "Note text" : "Start typing…"
              }
              spellCheck
              onInput={syncRichEditor}
              onBlur={() => finishEdit()}
              onPaste={(e) => {
                e.preventDefault();
                document.execCommand(
                  "insertText",
                  false,
                  e.clipboardData.getData("text/plain"),
                );
              }}
              onDrop={(e) => e.preventDefault()}
              onKeyDown={(e) => {
                const modifier = e.metaKey || e.ctrlKey;
                if (e.key === "Escape") {
                  e.preventDefault();
                  finishEdit(true);
                  return;
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (modifier) finishEdit();
                  else document.execCommand("insertLineBreak");
                  return;
                }
                const command =
                  modifier && !e.altKey && !e.shiftKey
                    ? (
                        {
                          b: "bold",
                          i: "italic",
                          u: "underline",
                        } as Record<string, string | undefined>
                      )[e.key.toLowerCase()]
                    : undefined;
                if (command) {
                  e.preventDefault();
                  document.execCommand(command);
                  syncRichEditor();
                }
              }}
              style={{
                minHeight:
                  Math.max(
                    editor.node.h - (editor.node.type === "note" ? 40 : 0),
                    (editor.node.fontSize || 22) * 1.4,
                  ) * view.z,
              }}
            />
          )}
          <span className="editor-hint">
            {editor.node.type === "frame"
              ? "Click outside to save · Esc to cancel"
              : "⌘B bold · ⌘I italic · ⌘U underline · Click outside to save · Esc to cancel"}
          </span>
        </div>
      )}

      {selection.length > 0 && !editor && !gesture.current && (
        <div className="selection-bar floating-surface">
          <span>{selection.length} selected</span>
          <span className="mini-divider" />
          <button
            className="icon-button"
            aria-label="Duplicate selection"
            title="Duplicate (⌘D)"
            onClick={() => duplicate()}
          >
            <Copy size={17} />
          </button>
          {chosen.some((n) => ["text", "note", "frame"].includes(n.type)) &&
            chosen.length === 1 && (
              <button
                className="icon-button"
                aria-label="Edit selected text"
                title="Edit text"
                onClick={() => edit(chosen[0])}
              >
                <Type size={17} />
              </button>
            )}
          {chosen.some((n) => n.type === "stroke") && (
            <button
              className="selection-convert"
              disabled={busy}
              onClick={() => void recognize()}
              title="Recognize handwriting locally"
            >
              {busy ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <ScanText size={16} />
              )}
              <span>Convert to text</span>
            </button>
          )}
          {chosen.length === 1 &&
            chosen[0].type === "note" &&
            NOTE_COLORS.map((c) => (
              <button
                className="color-dot"
                style={{ "--swatch": c } as React.CSSProperties}
                key={c}
                aria-label={`Note color ${c}`}
                onClick={() => commit([{ ...chosen[0], color: c }])}
              />
            ))}
          {chosen.length === 1 && chosen[0].type === "file" && (
            <a
              className="icon-button"
              aria-label="Open file"
              href={chosen[0].url}
              target="_blank"
              rel="noreferrer"
            >
              <ArrowUpRight size={17} />
            </a>
          )}
          <button
            className="icon-button danger"
            aria-label="Delete selection"
            title="Delete selection"
            onClick={removeSelection}
          >
            <Trash2 size={17} />
          </button>
        </div>
      )}

      <div className="bottom-left">
        <button
          className={`sections-toggle floating-surface ${sectionsOpen ? "open" : ""}`}
          onClick={() => setSectionsOpen(!sectionsOpen)}
        >
          <Layers2 size={17} />
          <span>Sections</span>
          <span className="section-count">{frames.length}</span>
          <ChevronDown size={14} />
        </button>
        <span className="local-note">
          <span />
          Local network
          {update?.version && (
            <span className="app-version">v{update.version}</span>
          )}
          {update?.available &&
            (update.canInstall ? (
              <button
                className="update-note"
                onClick={installUpdate}
                disabled={update.status === "running"}
                title={`Install Whiteboard ${update.latest} with Homebrew`}
              >
                <span />
                {update.status === "running" ? "Updating…" : `Update available`}
              </button>
            ) : (
              <span
                className="update-note"
                title={`Whiteboard ${update.latest} is available. Run: brew upgrade --cask sirsjg/whiteboard/whiteboard`}
              >
                <span />
                Update available
              </span>
            ))}
        </span>
      </div>
      {sectionsOpen && (
        <aside className="sections-panel floating-surface">
          <div className="panel-heading">
            <h2>Your sections</h2>
            <button
              className="icon-button"
              aria-label="Close sections"
              onClick={() => setSectionsOpen(false)}
            >
              <X size={16} />
            </button>
          </div>
          {frames.length ? (
            frames.map((n) => (
              <button
                className="section-item"
                key={n.id}
                onClick={() => {
                  fit([n]);
                  setSelection([n.id]);
                  setTool("select");
                }}
              >
                <SquareDashed size={17} />
                <span>{n.text}</span>
              </button>
            ))
          ) : (
            <p>No sections. Use the section tool to draw a frame.</p>
          )}
          <button
            className="text-button"
            onClick={() => {
              setTool("frame");
              setSectionsOpen(false);
            }}
          >
            <Plus size={16} />
            New section
          </button>
        </aside>
      )}
      <div className="bottom-center floating-surface">
        <button
          className="icon-button"
          aria-label="Undo"
          title="Undo (⌘Z)"
          disabled={!history.current.length}
          onClick={() => undo()}
        >
          <Undo2 size={18} />
        </button>
        <button
          className="icon-button"
          aria-label="Redo"
          title="Redo (⌘⇧Z)"
          disabled={!future.current.length}
          onClick={() => undo(true)}
        >
          <Redo2 size={18} />
        </button>
        <span className="mini-divider" />
        <span className="current-tool">
          {activeTool.label}
          <kbd>{activeTool.key}</kbd>
        </span>
      </div>
      <div className="bottom-right">
        <div className="zoom-controls floating-surface">
          <button
            className="icon-button"
            aria-label="Zoom out"
            onClick={() => zoom(1 / 1.2)}
          >
            <Minus size={16} />
          </button>
          <button
            className="zoom-number"
            title="Reset to 100%"
            onClick={() => zoom(1 / view.z)}
          >
            {Math.round(view.z * 100)}%
          </button>
          <button
            className="icon-button"
            aria-label="Zoom in"
            onClick={() => zoom(1.2)}
          >
            <Plus size={16} />
          </button>
          <span className="mini-divider" />
          <button
            className="icon-button"
            aria-label="Fit board"
            title="Fit board (0)"
            onClick={() => fit()}
          >
            <Maximize size={16} />
          </button>
        </div>
        <button
          className="help-button floating-surface"
          aria-label="Help and shortcuts"
          onClick={() => setPanel("help")}
        >
          <CircleHelp size={18} />
        </button>
      </div>

      {panel === "settings" && (
        <aside className="settings-panel floating-surface">
          <div className="panel-heading">
            <h2>Board settings</h2>
            <button
              className="icon-button"
              aria-label="Close settings"
              onClick={() => setPanel(null)}
            >
              <X size={17} />
            </button>
          </div>
          <label className="setting-row">
            <span>
              Dot grid<small>Show a grid behind the board</small>
            </span>
            <input
              type="checkbox"
              checked={grid}
              onChange={(e) => setGrid(e.target.checked)}
            />
          </label>
          <label className="setting-row">
            <span>
              Pencil mode<small>Draw with Pencil, pan with a finger</small>
            </span>
            <input
              type="checkbox"
              checked={pencilOnly}
              onChange={(e) => setPencilOnly(e.target.checked)}
            />
          </label>
          <label className="setting-row">
            <span>
              Automatic text<small>Convert handwriting after a pause</small>
            </span>
            <input
              type="checkbox"
              checked={autoText}
              disabled={!info?.ocr}
              onChange={(e) => setAutoText(e.target.checked)}
            />
          </label>
          <div className="recognition-note">
            <Sparkles size={16} />
            <p>
              {info?.ocr
                ? "Handwriting recognition runs on this laptop. Your writing stays on your network."
                : "Enable Apple Vision on your Mac with npm run ocr:build, then refresh this page."}
            </p>
          </div>
          <div className="extra-colors">
            <span>Ink colours</span>
            {COLORS.map(([label, c]) => (
              <button
                key={c}
                aria-label={`${label} ink`}
                className={`color-dot ${color === c ? "chosen" : ""}`}
                style={{ "--swatch": c } as React.CSSProperties}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
        </aside>
      )}

      {panel && panel !== "settings" && (
        <div
          className="modal-backdrop"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setPanel(null);
          }}
        >
          <section
            className={`modal modal-${panel}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
          >
            <button
              className="modal-close icon-button"
              aria-label="Close dialog"
              onClick={() => setPanel(null)}
            >
              <X size={20} />
            </button>
            {panel === "connect" && (
              <>
                <div className="modal-symbol">
                  <Smartphone size={25} />
                </div>
                <h2 id="modal-title">Connect a device</h2>
                <p>
                  Keep this running on your laptop. Connect your iPad or iPhone
                  to the same Wi-Fi, then open the board in Safari.
                </p>
                {qr ? (
                  <img
                    className="qr-code"
                    src={qr}
                    alt="Scan to open this whiteboard on your local network"
                  />
                ) : (
                  <div className="qr-placeholder">
                    <Wifi size={32} />
                    <span>
                      Connect your laptop to Wi-Fi to get a network address.
                    </span>
                  </div>
                )}
                <div className="network-address">
                  <span>
                    {info?.urls[0]
                      ? `${info.urls[0]}/?board=${encodeURIComponent(boardId)}`
                      : "No network address found"}
                  </span>
                  <button
                    className="icon-button"
                    aria-label="Copy network address"
                    disabled={!info?.urls[0]}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          `${info!.urls[0]}/?board=${encodeURIComponent(boardId)}`,
                        );
                        notify("Network address copied.");
                      } catch {
                        notify(
                          "Select and copy the network address shown here.",
                        );
                      }
                    }}
                  >
                    <Copy size={16} />
                  </button>
                </div>
                {info && info.urls.length > 1 && (
                  <details className="other-addresses">
                    <summary>Other network addresses</summary>
                    {info.urls.slice(1).map((url) => (
                      <code key={url}>{url}</code>
                    ))}
                  </details>
                )}
                <div className="connection-status">
                  <span
                    className={offline ? "status-dot gray" : "status-dot"}
                  />
                  {offline
                    ? "Laptop connection lost"
                    : `${board.count} ${board.count === 1 ? "device" : "devices"} connected`}
                  <span>·</span>Live updates
                </div>
                <div className="modal-footnote">
                  Allow local network access if Safari or macOS asks.
                </div>
              </>
            )}
            {panel === "help" && (
              <>
                <div className="modal-symbol">
                  <Pencil size={25} />
                </div>
                <h2 id="modal-title">Controls and shortcuts</h2>
                <p>Use the tools on the left to edit the board.</p>
                <div className="help-list">
                  <div>
                    <Lasso size={21} />
                    <span>
                      <strong>Select and move</strong>
                      <small>
                        Use Lasso to circle drawings, notes, and images. Switch
                        to Select and drag. Drag the corner to resize.
                      </small>
                    </span>
                  </div>
                  <div>
                    <ImagePlus size={21} />
                    <span>
                      <strong>Add images and files</strong>
                      <small>
                        Drop images, files, or links. Paste images and text with
                        ⌘V. Use the image tool to choose files on iPad.
                      </small>
                    </span>
                  </div>
                  <div>
                    <SquareDashed size={21} />
                    <span>
                      <strong>Sections</strong>
                      <small>
                        Draw a section around a project. Drag its heading to
                        move it along with everything inside.
                      </small>
                    </span>
                  </div>
                  <div>
                    <Sparkles size={21} />
                    <span>
                      <strong>Turn handwriting into text</strong>
                      <small>
                        Lasso your writing and choose Convert to text. Or turn
                        on Auto text to convert after a pause. Undo restores
                        your ink.
                      </small>
                    </span>
                  </div>
                  <div>
                    <Hand size={21} />
                    <span>
                      <strong>Pan and zoom</strong>
                      <small>
                        Scroll or hold Space and drag to pan. Pinch with two
                        fingers to zoom. Turn on Pencil mode to pan with one
                        finger.
                      </small>
                    </span>
                  </div>
                </div>
                <div className="shortcut-grid">
                  <span>
                    Undo<kbd>⌘ Z</kbd>
                  </span>
                  <span>
                    Duplicate<kbd>⌘ D</kbd>
                  </span>
                  <span>
                    Select all<kbd>⌘ A</kbd>
                  </span>
                  <span>
                    Bold / italic / underline<kbd>⌘ B / I / U</kbd>
                  </span>
                  <span>
                    Fit board<kbd>0</kbd>
                  </span>
                  <span>
                    Copy / paste<kbd>⌘ C / V</kbd>
                  </span>
                  <span>
                    Delete<kbd>⌫</kbd>
                  </span>
                </div>
                <p className="modal-footnote">
                  Changes are saved to the laptop. Leave it awake while using
                  another device.
                </p>
              </>
            )}
            {panel === "export" && (
              <>
                <div className="modal-symbol">
                  <Download size={25} />
                </div>
                <h2 id="modal-title">Export and import</h2>
                <p>
                  Boards save automatically. Download a backup or export this
                  board as an image.
                </p>
                <button
                  className="export-option"
                  disabled={board.status !== "saved"}
                  onClick={() => void exportBoard("json")}
                >
                  <Download size={22} />
                  <span>
                    <strong>Download board backup</strong>
                    <small>Editable JSON, including images and files</small>
                  </span>
                  <ChevronDown size={16} />
                </button>
                <button
                  className="export-option"
                  disabled={!board.nodes.length}
                  onClick={() => void exportBoard("png")}
                >
                  <ImagePlus size={22} />
                  <span>
                    <strong>Export as an image</strong>
                    <small>The whole board as a PNG</small>
                  </span>
                  <ChevronDown size={16} />
                </button>
                <button
                  className="export-option"
                  onClick={() => importRef.current?.click()}
                >
                  <FileUp size={22} />
                  <span>
                    <strong>Import a board backup</strong>
                    <small>Add a saved board to this one</small>
                  </span>
                  <Plus size={16} />
                </button>
              </>
            )}
          </section>
        </div>
      )}
      {draggingOver && (
        <div className="drop-overlay">
          <ImagePlus size={40} />
          <h2>Drop files here</h2>
          <p>Drop images, files, or text anywhere.</p>
        </div>
      )}
      {notice && (
        <div className="toast" role="status">
          <Check size={16} />
          <span>{notice}</span>
          <button
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setNotice("")}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {busy && !notice && (
        <div className="working-indicator" role="status">
          <LoaderCircle size={15} className="spin" />
          Working locally…
        </div>
      )}
      <input
        ref={fileRef}
        className="hidden"
        type="file"
        multiple
        aria-label="Choose images or files"
        onChange={(e) => {
          void uploadFiles([...(e.target.files || [])]);
          e.target.value = "";
        }}
      />
      <input
        ref={importRef}
        className="hidden"
        type="file"
        accept=".json"
        aria-label="Choose board backup"
        onChange={(e) => {
          if (e.target.files?.[0]) void importBoard(e.target.files[0]);
          e.target.value = "";
        }}
      />
    </main>
  );
}
