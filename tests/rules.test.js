"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const g = require("../src/grip");
const { full, ids, errorsOf, ROOT } = require("./helpers");

test("suggest: normal values", () => {
  assert.equal(g.suggestDiameter(180), 32);
  assert.equal(g.suggestLength(80), 100);
});

test("suggest: clamps", () => {
  assert.equal(g.suggestDiameter(120), 25);
  assert.equal(g.suggestDiameter(300), 45);
  assert.equal(g.suggestLength(40), 70);
  assert.equal(g.suggestLength(150), 130);
});

test("suggest: halves round up", () => {
  assert.equal(g.suggestDiameter(175), 32); // 31.5 -> 32
});

test("suggest: short grip lowers groove count and socket depth", () => {
  const p = g.suggestSet(120, 55);
  assert.equal(p.grip_length, 75);
  assert.equal(p.finger_groove_count, 3);
  assert.equal(p.socket_depth, 60);
  const q = g.suggestSet(150, 50);
  assert.equal(q.grip_length, 70);
  assert.equal(q.finger_groove_count, 3);
});

test("suggest: every allowed input gives a valid set", () => {
  for (let hand = 120; hand <= 230; hand += 10) {
    for (let palm = 55; palm <= 110; palm += 5) {
      assert.deepEqual(g.validate(g.suggestSet(hand, palm)).errors, [], `${hand} ${palm}`);
    }
  }
});

test("validate: defaults are valid and filled", () => {
  const { errors, warnings, filled } = g.validate({});
  assert.deepEqual([errors, warnings], [[], []]);
  assert.equal(filled.grip_diameter, 32);
  assert.equal(filled.finger_groove_count, 4);
  assert.equal(filled.shank_width, 12);
  assert.ok(!("bulb_ratio" in filled));
  assert.ok(!("shank_diameter" in filled));
});

test("GRP001 fires on an unknown key and on a key of another shape", () => {
  assert.deepEqual(ids(errorsOf({ color: "red" })), ["GRP001"]);
  assert.deepEqual(ids(errorsOf({ grip_shape: "bulb", groove_depth: 1.5 })), ["GRP001"]);
  assert.deepEqual(ids(errorsOf({ shank_shape: "round", shank_width: 12 })), ["GRP001"]);
  assert.deepEqual(ids(errorsOf([1])), ["GRP001"]);
  assert.deepEqual(ids(errorsOf(null)), ["GRP001"]);
});

test("GRP001 does not fire on a key that fits the shape", () => {
  assert.deepEqual(errorsOf({ grip_shape: "bulb", bulb_ratio: 1.2 }), []);
});

test("GRP002 fires on a non-number and on a fraction where a whole number is needed", () => {
  assert.deepEqual(ids(errorsOf({ grip_diameter: "32" })), ["GRP002"]);
  assert.deepEqual(ids(errorsOf({ finger_groove_count: 2.5 })), ["GRP002"]);
  assert.deepEqual(ids(errorsOf({ facets: null })), ["GRP002"]);
  assert.deepEqual(ids(errorsOf({ grip_diameter: true })), ["GRP002"]);
});

test("GRP002 does not fire on 64.0 for a whole-number key", () => {
  assert.deepEqual(errorsOf({ facets: 64.0 }), []);
});

test("GRP003 fires outside the range and not on the limits", () => {
  assert.deepEqual(ids(errorsOf({ grip_diameter: 19 })), ["GRP003"]);
  assert.deepEqual(ids(errorsOf({ grip_length: 141 })), ["GRP003"]);
  assert.deepEqual(ids(errorsOf({ shank_clearance: 0.7 })), ["GRP003"]);
  assert.deepEqual(errorsOf({ grip_diameter: 50, grip_length: 140, socket_depth: 120, shank_clearance: 0.1 }), []);
});

test("GRP003 message text", () => {
  assert.deepEqual(errorsOf({ shank_clearance: 0.7 }), ["GRP003: shank_clearance 0.7 is outside 0.1..0.6"]);
});

test("GRP004 fires on a bad choice", () => {
  assert.deepEqual(ids(errorsOf({ grip_shape: "cone" })), ["GRP004"]);
  assert.deepEqual(ids(errorsOf({ end_cap: true })), ["GRP004"]);
  assert.deepEqual(errorsOf({ end_cap: "half" }), ["GRP004: end_cap must be one of open, closed"]);
});

test("range errors stop the cross checks", () => {
  const errs = errorsOf({ grip_diameter: 90, end_cap: "open", socket_depth: 30 });
  assert.deepEqual(ids(errs), ["GRP003"]);
});

test("invalid sample files give exactly their own rule ID", () => {
  const dir = path.join(ROOT, "samples", "invalid");
  const names = fs.readdirSync(dir).sort();
  assert.equal(names.length, 5);
  for (const name of names) {
    const params = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
    assert.deepEqual(ids(errorsOf(params)), [name.split("_")[0].toUpperCase()], name);
  }
});

test("GRP010 fires on a thin wall and gives the wall in mm", () => {
  const errs = errorsOf({ grip_shape: "cylinder", grip_diameter: 20, shank_width: 20, shank_thickness: 6 });
  assert.equal(errs.length, 1);
  assert.match(errs[0], /^GRP010: wall -?\d+\.\d\d mm is under 2.4 mm /);
});

test("GRP010 does not fire on a wall of 2.4 mm or more", () => {
  assert.deepEqual(errorsOf({ grip_shape: "cylinder", grip_diameter: 32, shank_width: 20, shank_thickness: 6 }), []);
});

test("GRP011 fires when the closed cap leaves under 3 mm and not at exactly 3 mm", () => {
  assert.deepEqual(ids(errorsOf({ socket_depth: 98 })), ["GRP011"]);
  assert.deepEqual(errorsOf({ socket_depth: 97 }), []);
});

test("GRP012 fires for an open cap with a short socket and not for the full length", () => {
  const errs = errorsOf({ end_cap: "open", socket_depth: 80 });
  assert.deepEqual(ids(errs), ["GRP012"]);
  assert.match(errs[0], /set socket_depth to grip_length \(100\)/);
  assert.deepEqual(errorsOf({ end_cap: "open", socket_depth: 100 }), []);
});

test("GRP013 fires under a 14 mm pitch and not at exactly 14 mm", () => {
  assert.deepEqual(ids(errorsOf({ grip_length: 70, finger_groove_count: 4 })), ["GRP013"]);
  assert.deepEqual(errorsOf({ grip_length: 76, finger_groove_count: 4, socket_depth: 60 }), []);
});

test("GRP013 does not fire for a cylinder or a bulb", () => {
  assert.deepEqual(errorsOf({ grip_shape: "cylinder", grip_length: 70 }), []);
  assert.deepEqual(errorsOf({ grip_shape: "bulb", grip_length: 70 }), []);
});

test("GRP014 fires for zero grooves on a contoured grip only", () => {
  assert.deepEqual(ids(errorsOf({ finger_groove_count: 0 })), ["GRP014"]);
  assert.deepEqual(errorsOf({ grip_shape: "cylinder" }), []);
});

test("GRP015 is a warning and does not make the set invalid", () => {
  const { errors, warnings } = g.validate({ socket_depth: 30 });
  assert.deepEqual(errors, []);
  assert.deepEqual(ids(warnings), ["GRP015"]);
  assert.deepEqual(g.validate({ socket_depth: 40 }).warnings, []);
});

test("geometry: socket size", () => {
  const round = full({ shank_shape: "round", shank_diameter: 8, shank_clearance: 0.3 });
  assert.deepEqual(g.socketSize(round), [8.6, 8.6]);
  assert.ok(Math.abs(g.socketHalfDiagonal(round) - 4.3) < 1e-12);
  const flat = full();
  const [w, t] = g.socketSize(flat);
  assert.ok(Math.abs(w - 12.6) < 1e-12 && Math.abs(t - 3.6) < 1e-12);
  assert.ok(Math.abs(g.socketHalfDiagonal(flat) - Math.sqrt(12.6 ** 2 + 3.6 ** 2) / 2) < 1e-12);
});

test("geometry: minimum outer radius per shape", () => {
  assert.equal(g.minOuterRadius(full({ grip_shape: "cylinder" })), 16);
  assert.equal(g.minOuterRadius(full()), 14.5);
  assert.ok(Math.abs(g.minOuterRadius(full({ grip_shape: "bulb" })) - 32 / 2.4) < 1e-12);
});

test("geometry: groove pitch and bulb profile", () => {
  assert.equal(g.groovePitch(full()), 20);
  assert.equal(g.groovePitch(full({ grip_length: 110, finger_groove_count: 3 })), 30);
  const p = full({ grip_shape: "bulb", grip_diameter: 36, bulb_ratio: 1.25 });
  assert.ok(Math.abs(g.bulbRadius(p, 0) - 18 / 1.25) < 1e-12);
  assert.ok(Math.abs(g.bulbRadius(p, 100) - 18 / 1.25) < 1e-9);
  assert.ok(Math.abs(g.bulbRadius(p, 50) - 18) < 1e-12);
});

test("geometry: expected bounding box", () => {
  assert.deepEqual(g.expectedBbox(full({ grip_diameter: 40, grip_length: 90 })), [[-20, -20, 0], [20, 20, 90]]);
});

test("presets: all 5 are valid and values are strings in the file data", () => {
  const { good, bad } = g.presetSets();
  assert.deepEqual(bad, {});
  assert.deepEqual(Object.keys(good), ["SPOON-CONTOUR", "FORK-BULB", "BRUSH-CYL", "PEN-BULB", "TOOL-LARGE"]);
  const data = g.presetFileData(good);
  assert.equal(data.fileFormatVersion, "1");
  for (const set of Object.values(data.parameterSets)) {
    for (const value of Object.values(set)) assert.equal(typeof value, "string");
  }
  assert.equal(data.parameterSets["FORK-BULB"].bulb_ratio, "1.25");
});

test("number text: fmt, fixed and fmtG follow the original", () => {
  assert.equal(g.fmt(97), "97");
  assert.equal(g.fmt(0.3), "0.3");
  assert.equal(g.fmt(1e21), "1000000000000000000000");
  assert.equal(g.fmt(0.00001), "1e-05");
  assert.equal(g.fixed(0.125, 2), "0.12"); // exact tie rounds to even, like Python
  assert.equal(g.fixed(0.375, 2), "0.38");
  assert.equal(g.fixed(2.5, 0), "2");
  assert.equal(g.fixed(1.25, 1), "1.2");
  assert.equal(g.fmtG(2.5), "2.5");
  assert.equal(g.fmtG(1.24), "1.24");
  assert.equal(g.fmtG(1234567), "1.23457e+06");
  assert.equal(g.fmtG(0.00001), "1e-05");
});
