"use strict";
// Golden tests: the output of the port equals the output of the original on the same input.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { run, ROOT } = require("./helpers");

const GOLDEN = path.join(ROOT, "golden");
const cases = fs.readdirSync(GOLDEN)
  .filter((f) => f.endsWith(".json") && f !== "grip_presets.json")
  .sort();

// Read a text file and ignore CRLF.
const read = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");

for (const file of cases) {
  const golden = JSON.parse(read(path.join(GOLDEN, file)));
  test(`golden ${golden.name}`, () => {
    // Paths in the case files are relative to the project root.
    const args = golden.args.map((a) => (a.startsWith("golden/") ? path.join(ROOT, a) : a));
    const result = run(args);
    assert.equal(result.code, golden.exit);
    assert.equal(result.out, golden.stdout);
  });
}

test("golden preset file equals the written preset file", () => {
  assert.equal(run(["presets"]).code, 0);
  assert.equal(read(path.join(ROOT, "presets", "grip_presets.json")), read(path.join(GOLDEN, "grip_presets.json")));
});

test("golden set has at least 3 cases", () => {
  assert.ok(cases.length >= 3);
});
