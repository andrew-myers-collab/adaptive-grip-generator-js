"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const g = require("../src/grip");
const { cmdPresets, writePresets } = require("../src/cli");
const { run, tempDir, cubeTriangles, asciiStl, binaryStl, ROOT } = require("./helpers");

const sample = (name) => path.join(ROOT, "samples", name);

test("suggest: normal output and JSON that validates", () => {
  const r = run(["suggest", "--hand-length", "180", "--palm-width", "80"]);
  assert.equal(r.code, 0);
  assert.match(r.out, /grip_diameter: 32 mm/);
  assert.match(r.out, /not a clinical rule/);
  const params = JSON.parse(r.out.slice(r.out.indexOf("{")));
  assert.deepEqual(g.validate(params).errors, []);
});

test("suggest: the banner keeps the not-a-medical-device statement", () => {
  assert.match(run(["suggest", "--hand-length", "180", "--palm-width", "80"]).out, /^Adaptive grip generator\. Not a medical device\./);
});

test("suggest: out-of-range and bad values exit 2", () => {
  assert.equal(run(["suggest", "--hand-length", "100", "--palm-width", "80"]).code, 2);
  assert.equal(run(["suggest", "--hand-length", "180", "--palm-width", "120"]).code, 2);
  assert.equal(run(["suggest", "--hand-length", "abc", "--palm-width", "80"]).code, 2);
  assert.equal(run(["suggest", "--hand-length", "nan", "--palm-width", "80"]).code, 2);
  assert.equal(run(["suggest"]).code, 2);
});

test("suggest: = form and a negative value work like in the original", () => {
  assert.equal(run(["suggest", "--hand-length=180", "--palm-width=80"]).code, 0);
  assert.equal(run(["suggest", "--hand-length", "-5", "--palm-width", "80"]).code, 2);
});

test("suggest: the limits of the range are accepted", () => {
  assert.equal(run(["suggest", "--hand-length", "120", "--palm-width", "55"]).code, 0);
  assert.equal(run(["suggest", "--hand-length", "230", "--palm-width", "110"]).code, 0);
});

test("check: valid and invalid sample files", () => {
  const ok = run(["check", sample("my_grip.json")]);
  assert.equal(ok.code, 0);
  assert.ok(ok.out.startsWith("OK"));
  const bad = run(["check", sample("invalid/grp010_thin_wall.json")]);
  assert.equal(bad.code, 1);
  assert.ok(bad.out.startsWith("GRP010: "));
});

test("check: missing file, empty file and bad JSON exit 2", () => {
  assert.equal(run(["check", path.join(ROOT, "missing.json")]).code, 2);
  const dir = tempDir();
  const empty = path.join(dir, "empty.json");
  fs.writeFileSync(empty, "");
  assert.equal(run(["check", empty]).code, 2);
  const bad = path.join(dir, "bad.json");
  fs.writeFileSync(bad, "{");
  const r = run(["check", bad]);
  assert.equal(r.code, 2);
  assert.match(r.err, /not valid JSON/);
});

test("check: a missing or an extra argument exits 2", () => {
  assert.equal(run(["check"]).code, 2);
  assert.equal(run(["check", "a.json", "b.json"]).code, 2);
  assert.equal(run(["check", "--nope", "a.json"]).code, 2);
});

test("usage: no command, unknown command, help", () => {
  assert.equal(run([]).code, 2);
  assert.equal(run(["frobnicate"]).code, 2);
  assert.equal(run(["render"]).code, 2);
  assert.equal(run(["--help"]).code, 0);
  assert.equal(run(["check", "--help"]).code, 0);
});

test("presets: writes the file and prints 5 presets", () => {
  const dir = tempDir();
  const file = path.join(dir, "p", "grip_presets.json");
  let out = "";
  const code = cmdPresets({ out: (t) => { out += t; }, err: () => {} }, file);
  assert.equal(code, 0);
  assert.match(out, /5 synthetic presets, all valid/);
  assert.match(out, /SPOON-CONTOUR: D 32\.0 x L 100\.0 mm, socket 12\.6 x 3\.6 mm/);
  const data = JSON.parse(fs.readFileSync(file, "ascii"));
  assert.deepEqual(data, g.presetFileData(writePresets(file).good));
});

test("mass: ASCII and binary STL give the same volume", () => {
  const dir = tempDir();
  const a = path.join(dir, "a.stl");
  const b = path.join(dir, "b.stl");
  fs.writeFileSync(a, asciiStl(cubeTriangles(10)));
  fs.writeFileSync(b, binaryStl(cubeTriangles(10)));
  assert.equal(run(["mass", a]).out, run(["mass", b]).out);
  assert.equal(run(["mass", a]).out, "12 triangles, volume 1.0 cm3, mass 1 g (PLA, solid)\n");
});

test("mass: material and density change the mass", () => {
  const dir = tempDir();
  const a = path.join(dir, "a.stl");
  fs.writeFileSync(a, asciiStl(cubeTriangles(20))); // 8 cm3
  assert.match(run(["mass", a, "--material", "PETG"]).out, /mass 10 g \(PETG, solid\)/);
  assert.match(run(["mass", a, "--material", "TPU"]).out, /mass 10 g \(TPU, solid\)/);
  assert.match(run(["mass", a, "--density", "2.5"]).out, /mass 20 g \(density 2\.5 g\/cm3, solid\)/);
});

test("mass: bad inputs", () => {
  const dir = tempDir();
  const a = path.join(dir, "a.stl");
  fs.writeFileSync(a, asciiStl(cubeTriangles(10)));
  assert.equal(run(["mass", path.join(dir, "none.stl")]).code, 2);
  assert.equal(run(["mass", a, "--density", "0"]).code, 2);
  assert.equal(run(["mass", a, "--density", "-1"]).code, 2);
  assert.equal(run(["mass", a, "--material", "ABS"]).code, 2);
  const empty = path.join(dir, "empty.stl");
  fs.writeFileSync(empty, "");
  assert.equal(run(["mass", empty]).code, 1);
  const odd = path.join(dir, "odd.stl");
  fs.writeFileSync(odd, "vertex 1 2 3\nvertex 4 5 6\n");
  assert.equal(run(["mass", odd]).code, 1);
  const word = path.join(dir, "word.stl");
  fs.writeFileSync(word, "vertex a b c\n");
  const r = run(["mass", word]);
  assert.equal(r.code, 1);
  assert.match(r.err, /could not convert string to float: 'a'/);
});

test("STL reader: bounding data and volume of a cube", () => {
  const tris = g.parseStl(binaryStl(cubeTriangles(20)));
  assert.equal(tris.length, 12);
  assert.equal(g.stlVolumeMm3(tris), 8000);
  assert.equal(g.stlVolumeMm3(g.parseStl(asciiStl(cubeTriangles(10)))), 1000);
  assert.ok(Math.abs(g.massG(1000, 1.24) - 1.24) < 1e-12);
});

test("demo: exits 0 and prints the summary", () => {
  const r = run(["demo"]);
  assert.equal(r.code, 0);
  assert.match(r.out, /Demo finished: all results as expected\./);
  assert.match(r.out, /check samples\/invalid\/grp013_groove_pitch\.json: GRP013 \(exit 1, expected 1\)/);
});

test("bin/cli.js demo runs as a process and exits 0", () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "bin", "cli.js"), "demo"], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /5 synthetic presets, 0 invalid/);
});

test("bin/cli.js usage error gives exit 2", () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "bin", "cli.js"), "suggest"], { encoding: "utf8" });
  assert.equal(r.status, 2);
});
