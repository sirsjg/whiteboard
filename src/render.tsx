import { memo } from "react";
import { FileText } from "lucide-react";
import type { BoardNode } from "./model";
import { runsOf, wrapLines, wrapText } from "./richText";
export { wrapText };
import { pathOf, boundsOf } from "./geometry";
export const NodeView = memo(function NodeView({ node }: { node: BoardNode }) {
  return (
    <g transform={`translate(${node.x} ${node.y})`} data-node={node.id}>
      {node.type === "stroke" && (
        <path
          d={pathOf(node.points || [])}
          fill="none"
          stroke={node.color}
          strokeWidth={node.width}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={node.width >= 14 ? 0.32 : 1}
        />
      )}
      {node.type === "frame" && (
        <>
          <rect
            width={node.w}
            height={node.h}
            rx="12"
            fill={node.color}
            fillOpacity=".025"
            stroke={node.color}
            strokeOpacity=".28"
            strokeWidth="1.5"
          />
          <text x="18" y="27" fill={node.color} fontSize="15" fontWeight="600">
            {node.text || "Untitled section"}
          </text>
        </>
      )}
      {node.type === "image" && (
        <>
          <rect width={node.w} height={node.h} rx="4" fill="#f3f4f3" />
          <image
            href={node.url}
            width={node.w}
            height={node.h}
            preserveAspectRatio="none"
          />
        </>
      )}
      {(node.type === "text" || node.type === "note") && (
        <>
          {node.type === "note" && (
            <>
              <rect
                x="0"
                y="3"
                width={node.w}
                height={node.h}
                rx="5"
                fill="#000000"
                opacity=".06"
              />
              <rect width={node.w} height={node.h} rx="5" fill={node.color} />
            </>
          )}
          <text
            x={node.type === "note" ? 20 : 0}
            fill={node.type === "note" ? "#343931" : node.color}
            fontSize={node.fontSize || 22}
            fontFamily="Inter, system-ui, sans-serif"
            xmlSpace="preserve"
            style={{ whiteSpace: "pre" }}
          >
            {wrapLines(
              node.text || "",
              node.w - (node.type === "note" ? 40 : 0),
              node.fontSize || 22,
            ).map((line, i) => {
              const runs = runsOf(
                node.text || "",
                node.marks,
                line.start,
                line.end,
              );
              return (
                <tspan
                  key={i}
                  x={node.type === "note" ? 20 : 0}
                  y={
                    (node.type === "note" ? 20 : 0) +
                    firstBaseline(node.fontSize || 22) +
                    i * (node.fontSize || 22) * LINE_HEIGHT
                  }
                >
                  {runs.length
                    ? runs.map((run, k) => (
                        <tspan
                          key={k}
                          fontWeight={run.b ? 700 : undefined}
                          fontStyle={run.i ? "italic" : undefined}
                          textDecoration={run.u ? "underline" : undefined}
                        >
                          {run.text}
                        </tspan>
                      ))
                    : "\u00a0"}
                </tspan>
              );
            })}
          </text>
        </>
      )}
      {node.type === "file" && (
        <>
          <rect
            width={node.w}
            height={node.h}
            rx="10"
            fill="white"
            stroke="#dedfdb"
          />
          <foreignObject x="16" y="19" width="26" height="30">
            <FileText size={25} color="#64756b" />
          </foreignObject>
          <text x="55" y="29" fill="#303c34" fontSize="14" fontWeight="500">
            {(node.name || "File").slice(0, 27)}
          </text>
          <text x="55" y="49" fill="#92978f" fontSize="12">
            Double-click to open
          </text>
        </>
      )}
    </g>
  );
});
export const LINE_HEIGHT = 1.4;
// Alphabetic baseline of the first line inside a 1.4 line box, matching the
// textarea editor. dominant-baseline is avoided because WebKit ignores it on
// <tspan> children, which drew text above its bounds.
export const firstBaseline = (fontSize: number) => fontSize * 1.06;
const canvasFont = (run: { b: boolean; i: boolean }, size: number) =>
  `${run.i ? "italic " : ""}${run.b ? "700 " : ""}${size}px system-ui`;
export async function rasterize(
  nodes: BoardNode[],
  padding = 24,
  background = "#ffffff",
) {
  const bounds = boundsOf(nodes);
  if (!bounds) throw new Error("Add something to the board first.");
  const b = {
    x: bounds.x - padding,
    y: bounds.y - padding,
    w: bounds.w + padding * 2,
    h: bounds.h + padding * 2,
  };
  const scale = Math.min(
    2,
    8000 / Math.max(b.w, b.h),
    Math.sqrt(25e6 / (b.w * b.h)),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(b.w * scale));
  canvas.height = Math.max(1, Math.ceil(b.h * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.translate(-b.x, -b.y);
  const ordered = [
    ...nodes.filter((n) => n.type === "frame"),
    ...nodes.filter((n) => n.type !== "frame"),
  ];
  for (const n of ordered) {
    ctx.save();
    ctx.translate(n.x, n.y);
    if (n.type === "stroke") {
      ctx.strokeStyle = n.color;
      ctx.lineWidth = n.width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.globalAlpha = n.width >= 14 ? 0.32 : 1;
      ctx.stroke(new Path2D(pathOf(n.points || [])));
    } else if (n.type === "image") {
      const image = new Image();
      image.src = n.url!;
      await image.decode();
      ctx.drawImage(image, 0, 0, n.w, n.h);
    } else {
      if (n.type === "note") {
        ctx.fillStyle = n.color;
        ctx.fillRect(0, 0, n.w, n.h);
      }
      if (n.type === "frame") {
        ctx.strokeStyle = n.color;
        ctx.globalAlpha = 0.35;
        ctx.strokeRect(0, 0, n.w, n.h);
        ctx.globalAlpha = 1;
      }
      if (n.type === "file") {
        ctx.strokeStyle = "#dedfdb";
        ctx.strokeRect(0, 0, n.w, n.h);
      }
      const fontSize =
        n.type === "frame" || n.type === "file" ? 15 : n.fontSize || 22;
      ctx.textBaseline = "top";
      ctx.fillStyle = n.type === "note" ? "#343931" : n.color;
      const offset =
        n.type === "note" || n.type === "frame" || n.type === "file" ? 20 : 0;
      const content = n.text || n.name || "";
      wrapLines(content, n.w - offset * 2, fontSize).forEach((line, i) => {
        let x = offset;
        const y = offset + i * fontSize * LINE_HEIGHT;
        for (const run of runsOf(content, n.marks, line.start, line.end)) {
          ctx.font = canvasFont(run, fontSize);
          ctx.fillText(run.text, x, y);
          const width = ctx.measureText(run.text).width;
          if (run.u)
            ctx.fillRect(
              x,
              y + fontSize * 0.95,
              width,
              Math.max(1, fontSize / 15),
            );
          x += width;
        }
      });
    }
    ctx.restore();
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not render board."))),
      "image/png",
    ),
  );
  return { blob, bounds: b };
}
