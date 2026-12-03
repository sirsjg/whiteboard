import type { Mark } from "./richText.ts";
export type { Mark };
export type Point = { x: number; y: number; p?: number };
export type BoardNode = {
  id: string;
  type: "stroke" | "text" | "note" | "image" | "file" | "frame";
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  width: number;
  points?: Point[];
  text?: string;
  url?: string;
  name?: string;
  fontSize?: number;
  marks?: Mark[];
};
export type Tool =
  | "select"
  | "pen"
  | "highlighter"
  | "eraser"
  | "lasso"
  | "text"
  | "note"
  | "frame"
  | "hand";
export type View = { x: number; y: number; z: number };
export type Bounds = { x: number; y: number; w: number; h: number };
export type Operation = {
  type: "commit";
  id: string;
  upserts: BoardNode[];
  removes: string[];
};
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
