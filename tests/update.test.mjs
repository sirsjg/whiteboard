import test from "node:test";
import assert from "node:assert/strict";
import { isNewer, parseCaskVersion } from "../server/update.mjs";

test("reads the version from the Homebrew cask", () => {
  assert.equal(
    parseCaskVersion(
      'cask "whiteboard" do\n  arch arm: "a"\n\n  version "0.2.0"\n',
    ),
    "0.2.0",
  );
  assert.equal(parseCaskVersion("cask without version"), null);
});

test("only reports newer stable versions", () => {
  assert.equal(isNewer("0.1.2", "0.1.1"), true);
  assert.equal(isNewer("0.10.0", "0.9.9"), true);
  assert.equal(isNewer("0.1.1", "0.1.1"), false);
  assert.equal(isNewer("0.1.0", "0.1.1"), false);
  assert.equal(isNewer("0.2.0-beta.1", "0.1.1"), false);
  assert.equal(isNewer(null, "0.1.1"), false);
});
