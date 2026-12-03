import type { BoardNode, Bounds, Point } from "./model.ts";
export function equalNode(
  a: BoardNode | undefined,
  b: BoardNode | undefined,
): boolean {
  if (!a || !b) return a === b;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<
    keyof BoardNode
  >) {
    if (key === "points") {
      if (a.points?.length !== b.points?.length) return false;
      if (
        a.points?.some((p, i) => {
          const q = b.points![i];
          return p.x !== q.x || p.y !== q.y || p.p !== q.p;
        })
      )
        return false;
    } else if (key === "marks") {
      if (JSON.stringify(a.marks) !== JSON.stringify(b.marks)) return false;
    } else if (a[key] !== b[key]) return false;
  }
  return true;
}
export function boundsOf(nodes: BoardNode[]): Bounds | null {
  if (!nodes.length) return null;
  const x = Math.min(...nodes.map((n) => n.x)),
    y = Math.min(...nodes.map((n) => n.y));
  return {
    x,
    y,
    w: Math.max(...nodes.map((n) => n.x + n.w)) - x,
    h: Math.max(...nodes.map((n) => n.y + n.h)) - y,
  };
}
export function contains(b: Bounds, p: Point, margin = 0) {
  return (
    p.x >= b.x - margin &&
    p.x <= b.x + b.w + margin &&
    p.y >= b.y - margin &&
    p.y <= b.y + b.h + margin
  );
}
export function inside(inner: Bounds, outer: Bounds) {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}
export function inPolygon(p: Point, polygon: Point[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i],
      b = polygon[j];
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}
function segmentDistance(p: Point, a: Point, b: Point) {
  const length = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  const t = length
    ? Math.max(
        0,
        Math.min(
          1,
          ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length,
        ),
      )
    : 0;
  return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y));
}
export function hitNode(node: BoardNode, p: Point, tolerance = 6) {
  if (!contains(node, p, tolerance)) return false;
  if (node.type === "stroke") {
    const points = node.points || [];
    const local = { x: p.x - node.x, y: p.y - node.y };
    if (points.length === 1)
      return (
        Math.hypot(local.x - points[0].x, local.y - points[0].y) <=
        tolerance + node.width / 2
      );
    return points.some(
      (point, i) =>
        i > 0 &&
        segmentDistance(local, points[i - 1], point) <=
          tolerance + node.width / 2,
    );
  }
  if (node.type === "frame")
    return (
      p.y <= node.y + 40 ||
      Math.min(
        p.x - node.x,
        node.x + node.w - p.x,
        p.y - node.y,
        node.y + node.h - p.y,
      ) < tolerance
    );
  return true;
}
export function strokeFromPoints(
  points: Point[],
  color: string,
  width: number,
  id: string,
): BoardNode {
  const pad = width / 2;
  const x = Math.min(...points.map((p) => p.x)) - pad,
    y = Math.min(...points.map((p) => p.y)) - pad;
  return {
    id,
    type: "stroke",
    x,
    y,
    w: Math.max(...points.map((p) => p.x)) - x + pad,
    h: Math.max(...points.map((p) => p.y)) - y + pad,
    color,
    width,
    points: points.map((p) => ({ ...p, x: p.x - x, y: p.y - y })),
  };
}
export function pathOf(points: Point[]) {
  if (!points.length) return "";
  if (points.length === 1) return `M${points[0].x},${points[0].y}l0.01,0`;
  // Midpoint quadratic interpolation keeps handwriting smooth at low sample rates.
  let path = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++)
    path += `Q${points[i].x},${points[i].y} ${(points[i].x + points[i + 1].x) / 2},${(points[i].y + points[i + 1].y) / 2}`;
  return path + `L${points.at(-1)!.x},${points.at(-1)!.y}`;
}
