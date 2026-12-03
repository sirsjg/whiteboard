import { z } from "zod";
const coordinate = z.number().finite().min(-1e7).max(1e7);
const id = z.string().min(1).max(100);
const point = z.object({
  x: coordinate,
  y: coordinate,
  p: z.number().min(0).max(1).optional(),
});
export const nodeSchema = z.object({
  id,
  type: z.enum(["stroke", "text", "note", "image", "file", "frame"]),
  x: coordinate,
  y: coordinate,
  w: z.number().finite().min(0).max(1e6),
  h: z.number().finite().min(0).max(1e6),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  width: z.number().min(0.1).max(100),
  points: z.array(point).max(100000).optional(),
  text: z.string().max(100000).optional(),
  url: z
    .string()
    .regex(/^\/files\/[a-zA-Z0-9_.-]+$/)
    .optional(),
  name: z.string().max(500).optional(),
  fontSize: z.number().min(8).max(300).optional(),
  marks: z
    .array(
      z.object({
        s: z.number().int().min(0).max(100000),
        e: z.number().int().min(0).max(100000),
        b: z.boolean().optional(),
        i: z.boolean().optional(),
        u: z.boolean().optional(),
      }),
    )
    .max(20000)
    .optional(),
});
export const operationSchema = z.object({
  type: z.literal("commit"),
  id,
  upserts: z.array(nodeSchema).max(5000),
  removes: z.array(id).max(5000),
});
export function applyOperation(nodes, operation) {
  for (const key of operation.removes) nodes.delete(key);
  for (const node of operation.upserts) nodes.set(node.id, node);
  return nodes;
}
export function validateBoard(value) {
  return z
    .object({
      name: z.string().max(100),
      nodes: z.array(nodeSchema).max(50000),
      seen: z.array(z.string()).optional(),
    })
    .parse(value);
}
