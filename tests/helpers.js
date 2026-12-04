"use strict";
// Shared helpers for the tests.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { main, ROOT } = require("../src/cli");
const g = require("../src/grip");

// Run the CLI in process. Returns { code, out, err }.
function run(argv) {
  let out = "";
  let err = "";
  const code = main(argv, { out: (t) => { out += t; }, err: (t) => { err += t; } });
  return { code, out, err };
}

// A valid parameter set with overrides. Throws when the set is not valid.
function full(overrides = {}) {
  const { errors, filled } = g.validate({ grip_shape: "contoured", shank_shape: "flat", ...overrides });
  if (errors.length) throw new Error(errors.join("; "));
  return filled;
}

const ids = (list) => list.map((line) => line.split(":")[0]);
const errorsOf = (params) => g.validate(params).errors;

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "grip-test-"));
}

// A cube of side s as 12 triangles.
function cubeTriangles(s = 10) {
  const v = [[0, 0, 0], [s, 0, 0], [s, s, 0], [0, s, 0], [0, 0, s], [s, 0, s], [s, s, s], [0, s, s]];
  const faces = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4],
    [3, 7, 6], [3, 6, 2], [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5]];
  return faces.map((f) => f.map((i) => v[i]));
}

function asciiStl(tris) {
  let text = "solid t\n";
  for (const tri of tris) {
    text += "facet normal 0 0 0\nouter loop\n";
    for (const p of tri) text += `vertex ${p[0]} ${p[1]} ${p[2]}\n`;
    text += "endloop\nendfacet\n";
  }
  return Buffer.from(text + "endsolid t\n", "ascii");
}

function binaryStl(tris) {
  const buf = Buffer.alloc(84 + 50 * tris.length);
  buf.writeUInt32LE(tris.length, 80);
  tris.forEach((tri, i) => {
    let at = 84 + 50 * i + 12;
    for (const p of tri) for (const c of p) { buf.writeFloatLE(c, at); at += 4; }
  });
  return buf;
}

module.exports = { run, full, ids, errorsOf, tempDir, cubeTriangles, asciiStl, binaryStl, ROOT };
