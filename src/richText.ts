// Inline formatting is stored beside the plain text as character ranges, so
// anything that only understands `text` (search, export, older clients) still works.
export type Mark = {
  s: number;
  e: number;
  b?: boolean;
  i?: boolean;
  u?: boolean;
};
export type Style = { b: boolean; i: boolean; u: boolean };
export type Run = Style & { text: string };
export type StyleKey = keyof Style;

const plain: Style = { b: false, i: false, u: false };
const sameStyle = (a: Style, b: Style) =>
  a.b === b.b && a.i === b.i && a.u === b.u;

function stylesOf(length: number, marks: Mark[] = []) {
  const styles: Style[] = Array.from({ length }, () => ({ ...plain }));
  for (const m of marks)
    for (let k = Math.max(0, m.s); k < Math.min(length, m.e); k++) {
      if (m.b) styles[k].b = true;
      if (m.i) styles[k].i = true;
      if (m.u) styles[k].u = true;
    }
  return styles;
}
function marksOf(styles: Style[]): Mark[] | undefined {
  const marks: Mark[] = [];
  let k = 0;
  while (k < styles.length) {
    const start = k,
      style = styles[k];
    while (k < styles.length && sameStyle(styles[k], style)) k++;
    if (style.b || style.i || style.u)
      marks.push({
        s: start,
        e: k,
        ...(style.b && { b: true }),
        ...(style.i && { i: true }),
        ...(style.u && { u: true }),
      });
  }
  return marks.length ? marks : undefined;
}

/** Clip to the text, merge overlaps and drop empty ranges. */
export function normalizeMarks(text: string, marks?: Mark[]) {
  return marks?.length ? marksOf(stylesOf(text.length, marks)) : undefined;
}

/** Styled pieces of text[start, end). */
export function runsOf(
  text: string,
  marks: Mark[] | undefined,
  start = 0,
  end = text.length,
): Run[] {
  if (!marks?.length)
    return start < end ? [{ text: text.slice(start, end), ...plain }] : [];
  const styles = stylesOf(text.length, marks),
    runs: Run[] = [];
  for (let k = start; k < end;) {
    const from = k,
      style = styles[k];
    while (k < end && sameStyle(styles[k], style)) k++;
    runs.push({ text: text.slice(from, k), ...style });
  }
  return runs;
}

/** Whether one style covers every character. */
export const hasAll = (
  text: string,
  marks: Mark[] | undefined,
  key: StyleKey,
) => stylesOf(text.length, marks).every((s) => s[key]);
/** Turn one style on or off across the whole text. */
export function setAll(
  text: string,
  marks: Mark[] | undefined,
  key: StyleKey,
  on: boolean,
) {
  const styles = stylesOf(text.length, marks);
  for (const s of styles) s[key] = on;
  return marksOf(styles);
}

const escape = (value: string) =>
  value.replace(
    /[&<>"]/g,
    (c) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot" }[c]};`,
  );

export function toHtml(text: string, marks?: Mark[]) {
  let html = "";
  for (const run of runsOf(text, marks)) {
    let piece = escape(run.text).replace(/\n/g, "<br>");
    if (run.u) piece = `<u>${piece}</u>`;
    if (run.i) piece = `<i>${piece}</i>`;
    if (run.b) piece = `<b>${piece}</b>`;
    html += piece;
  }
  // A trailing line break only shows an empty last line when followed by another.
  return text.endsWith("\n") ? html + "<br>" : html;
}

/** Read text and marks back out of the contenteditable editor. */
export function fromDom(root: HTMLElement) {
  let text = "",
    pendingBreak = false;
  const styles: Style[] = [];
  const push = (value: string, style: Style) => {
    if (!value) return;
    if (pendingBreak && text && !text.endsWith("\n")) {
      text += "\n";
      styles.push({ ...plain });
    }
    pendingBreak = false;
    text += value;
    for (let k = 0; k < value.length; k++) styles.push(style);
  };
  const walk = (node: Node, style: Style) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        push((child.nodeValue || "").replace(/ /g, " "), style);
        continue;
      }
      if (!(child instanceof HTMLElement)) continue;
      const tag = child.tagName;
      if (tag === "BR") {
        push("\n", style);
        continue;
      }
      const block = tag === "DIV" || tag === "P";
      if (block && text && !text.endsWith("\n")) pendingBreak = true;
      const css = child.style,
        next = { ...style };
      if (tag === "B" || tag === "STRONG") next.b = true;
      if (tag === "I" || tag === "EM") next.i = true;
      if (tag === "U") next.u = true;
      if (css.fontWeight)
        next.b = css.fontWeight === "bold" || Number(css.fontWeight) >= 600;
      if (css.fontStyle) next.i = css.fontStyle === "italic";
      if (css.textDecoration || css.textDecorationLine)
        next.u = (css.textDecorationLine || css.textDecoration).includes(
          "underline",
        );
      walk(child, next);
      if (block) pendingBreak = true;
    }
  };
  walk(root, plain);
  // Browsers keep a placeholder <br> after a final line break; it is not content.
  let last: Node | null = root.lastChild;
  while (last && last.lastChild) last = last.lastChild;
  if (last?.nodeName === "BR" && text.endsWith("\n")) {
    text = text.slice(0, -1);
    styles.pop();
  }
  return { text, marks: marksOf(styles) };
}

/** Wrapped lines as [start, end) offsets into the original text. */
export function wrapLines(text: string, width: number, fontSize: number) {
  const lines: { start: number; end: number }[] = [],
    max = Math.max(3, Math.floor(width / (fontSize * 0.55)));
  let offset = 0;
  for (const paragraph of text.split("\n")) {
    const base = offset;
    offset += paragraph.length + 1;
    if (!paragraph) {
      lines.push({ start: base, end: base });
      continue;
    }
    let start = -1,
      end = -1,
      pos = base;
    for (const word of paragraph.split(" ")) {
      const at = pos;
      pos += word.length + 1;
      if (start >= 0 && end - start + word.length + 1 > max) {
        lines.push({ start, end });
        start = -1;
      }
      // Extra spaces at the start of a wrapped line are dropped, as before.
      if (start < 0 && !word) continue;
      if (word.length > max) {
        if (start >= 0) lines.push({ start, end });
        start = -1;
        for (let i = 0; i < word.length; i += max) {
          const pieceEnd = Math.min(i + max, word.length);
          if (pieceEnd - i === max)
            lines.push({ start: at + i, end: at + pieceEnd });
          else ((start = at + i), (end = at + pieceEnd));
        }
      } else if (start < 0) ((start = at), (end = at + word.length));
      else end = at + word.length;
    }
    if (start >= 0) lines.push({ start, end });
  }
  return lines;
}
export function wrapText(text: string, width: number, fontSize: number) {
  return wrapLines(text, width, fontSize).map((l) =>
    text.slice(l.start, l.end),
  );
}
