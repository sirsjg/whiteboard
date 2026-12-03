import test from "node:test";
import assert from "node:assert/strict";
import {
  hasAll,
  normalizeMarks,
  runsOf,
  setAll,
  toHtml,
  wrapLines,
  wrapText,
} from "../src/richText.ts";

test("marks are clipped, merged and dropped when empty", () => {
  assert.deepEqual(
    normalizeMarks("hello world", [
      { s: 0, e: 3, b: true },
      { s: 3, e: 5, b: true },
      { s: 4, e: 99, i: true },
      { s: 2, e: 2, u: true },
    ]),
    [
      { s: 0, e: 4, b: true },
      { s: 4, e: 5, b: true, i: true },
      { s: 5, e: 11, i: true },
    ],
  );
  assert.equal(normalizeMarks("abc", [{ s: 0, e: 3 }]), undefined);
  assert.equal(normalizeMarks("", [{ s: 0, e: 3, b: true }]), undefined);
});

test("runs split a line range by style", () => {
  const marks = [{ s: 6, e: 11, b: true, u: true }];
  assert.deepEqual(
    runsOf("hello world!", marks, 4, 12).map((r) => [r.text, r.b, r.u]),
    [
      ["o ", false, false],
      ["world", true, true],
      ["!", false, false],
    ],
  );
  assert.deepEqual(runsOf("abc", undefined, 1, 1), []);
});

test("whole-box toggles turn a style on until it covers everything", () => {
  const marks = [{ s: 0, e: 2, i: true }];
  assert.equal(hasAll("abcd", marks, "i"), false);
  const on = setAll("abcd", marks, "i", true);
  assert.deepEqual(on, [{ s: 0, e: 4, i: true }]);
  assert.equal(hasAll("abcd", on, "i"), true);
  assert.equal(setAll("abcd", on, "i", false), undefined);
});

test("html escapes text and keeps line breaks", () => {
  assert.equal(
    toHtml("a<b>\nc", [{ s: 0, e: 1, b: true, i: true }]),
    "<b><i>a</i></b>&lt;b&gt;<br>c",
  );
  assert.equal(toHtml("x\n"), "x<br><br>");
});

test("wrapped lines map back to exact text offsets", () => {
  const text = "one two three four\n\nfive sixseveneightnine";
  const lines = wrapLines(text, 55, 10);
  assert.deepEqual(
    lines.map((l) => text.slice(l.start, l.end)),
    ["one two", "three four", "", "five", "sixsevenei", "ghtnine"],
  );
  assert.deepEqual(
    wrapText(text, 55, 10),
    lines.map((l) => text.slice(l.start, l.end)),
  );
});

test("the server keeps valid marks and rejects malformed ones", async () => {
  const { nodeSchema } = await import("../server/model.mjs");
  const node = {
    id: "t",
    type: "text",
    x: 0,
    y: 0,
    w: 100,
    h: 30,
    color: "#000000",
    width: 1,
    text: "hi there",
    marks: [{ s: 0, e: 2, b: true, u: true }],
  };
  assert.deepEqual(nodeSchema.parse(node).marks, node.marks);
  assert.equal(
    nodeSchema.safeParse({ ...node, marks: [{ s: -1, e: 2, b: true }] })
      .success,
    false,
  );
});
