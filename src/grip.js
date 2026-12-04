"use strict";
// Rules, geometry, size suggestion, presets and STL reading. No input or output here.
// All lengths are in mm. The grip axis is +Z and the socket opens at z = 0.

const BANNER = "Adaptive grip generator. Not a medical device. " +
  "Try every grip with the user before regular use.";

const MIN_WALL = 2.4; // mm, rule GRP010
const MIN_PITCH = 14.0; // mm, rule GRP013
const DENSITY = { PLA: 1.24, PETG: 1.27, TPU: 1.21 }; // g/cm3

// One row per parameter. scope = [key, value] when the parameter belongs to one shape.
const SPEC = [
  { name: "grip_shape", kind: "choice", choices: ["cylinder", "bulb", "contoured"], def: "contoured", scope: null },
  { name: "grip_diameter", kind: "num", range: [20, 50], def: 32, scope: null },
  { name: "grip_length", kind: "num", range: [60, 140], def: 100, scope: null },
  { name: "finger_groove_count", kind: "int", range: [0, 4], def: 4, scope: ["grip_shape", "contoured"] },
  { name: "groove_depth", kind: "num", range: [0.5, 3.0], def: 1.5, scope: ["grip_shape", "contoured"] },
  { name: "bulb_ratio", kind: "num", range: [1.0, 1.4], def: 1.2, scope: ["grip_shape", "bulb"] },
  { name: "shank_shape", kind: "choice", choices: ["round", "flat"], def: "flat", scope: null },
  { name: "shank_diameter", kind: "num", range: [3, 14], def: 8, scope: ["shank_shape", "round"] },
  { name: "shank_width", kind: "num", range: [5, 20], def: 12, scope: ["shank_shape", "flat"] },
  { name: "shank_thickness", kind: "num", range: [1.5, 6], def: 3, scope: ["shank_shape", "flat"] },
  { name: "shank_clearance", kind: "num", range: [0.1, 0.6], def: 0.3, scope: null },
  { name: "socket_depth", kind: "num", range: [20, 120], def: 60, scope: null },
  { name: "end_cap", kind: "choice", choices: ["open", "closed"], def: "closed", scope: null },
  { name: "facets", kind: "int", range: [32, 96], def: 64, scope: null },
];
const SPEC_BY_NAME = new Map(SPEC.map((row) => [row.name, row]));

// Synthetic presets. Only the keys that differ from the defaults are listed.
const PRESETS = {
  "SPOON-CONTOUR": {},
  "FORK-BULB": {
    grip_shape: "bulb", grip_diameter: 36, grip_length: 110, bulb_ratio: 1.25,
    shank_shape: "round", shank_diameter: 7, shank_clearance: 0.3, socket_depth: 70,
    end_cap: "closed", facets: 64,
  },
  "BRUSH-CYL": {
    grip_shape: "cylinder", grip_diameter: 28, shank_shape: "flat", shank_width: 14,
    shank_thickness: 4, socket_depth: 50,
  },
  "PEN-BULB": {
    grip_shape: "bulb", grip_diameter: 26, shank_shape: "round", shank_diameter: 9,
    end_cap: "open", grip_length: 90, socket_depth: 90,
  },
  "TOOL-LARGE": {
    grip_shape: "contoured", grip_diameter: 45, grip_length: 130, finger_groove_count: 3,
  },
};

// ---------------------------------------------------------------- number text
// JavaScript prints numbers a little differently from Python. These helpers
// give the text that the original prints.

// Shortest round-trip text of a finite number, in the style of Python repr().
function pyRepr(value) {
  const [mant, expText] = value.toExponential().split("e");
  const exp = Number(expText);
  const negative = mant.startsWith("-");
  const digits = mant.replace("-", "").replace(".", "");
  let text;
  if (exp >= 0 && exp < 16) {
    text = digits.length <= exp + 1
      ? digits.padEnd(exp + 1, "0") + ".0"
      : digits.slice(0, exp + 1) + "." + digits.slice(exp + 1);
  } else if (exp < 0 && exp >= -4) {
    text = "0." + "0".repeat(-exp - 1) + digits;
  } else {
    const m = digits.length > 1 ? digits[0] + "." + digits.slice(1) : digits;
    const e = Math.abs(exp) < 10 ? "0" + Math.abs(exp) : String(Math.abs(exp));
    text = m + "e" + (exp < 0 ? "-" : "+") + e;
  }
  return (negative ? "-" : "") + text;
}

// A number without a useless ".0", like the fmt() of the original.
function fmt(value) {
  if (Number.isInteger(value)) return BigInt(value).toString();
  return pyRepr(value);
}

// Fixed-point text. A tie that is exact in binary rounds to the even digit, like Python.
function fixed(value, digits) {
  const scale = 10 ** digits;
  const scaled = Math.abs(value) * scale;
  if (scaled % 1 === 0.5 && scaled / scale === Math.abs(value)) {
    const floor = Math.floor(scaled);
    const even = floor % 2 === 0 ? floor : floor + 1;
    const text = (even / scale).toFixed(digits);
    return (value < 0 ? "-" : "") + text;
  }
  return value.toFixed(digits);
}

// Python "%g" style text (6 significant digits).
function fmtG(value) {
  if (value === 0) return "0";
  const [mant, expText] = value.toExponential(5).split("e");
  const exp = Number(expText);
  if (exp >= -4 && exp < 6) {
    const text = value.toFixed(Math.max(0, 5 - exp));
    return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
  }
  const m = mant.includes(".") ? mant.replace(/0+$/, "").replace(/\.$/, "") : mant;
  const e = Math.abs(exp) < 10 ? "0" + Math.abs(exp) : String(Math.abs(exp));
  return m + "e" + (exp < 0 ? "-" : "+") + e;
}

// ---------------------------------------------------------------- suggestion

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const roundHalfUp = (value) => Math.floor(value + 0.5);

// Rule 1: starting heuristic of this project, not a clinical rule.
function suggestDiameter(handLength) {
  return clamp(roundHalfUp(0.18 * handLength), 25, 45);
}

// Rule 2.
function suggestLength(palmWidth) {
  return clamp(palmWidth + 20, 70, 130);
}

// A parameter set: suggested size plus defaults for the rest. A short grip
// lowers the groove count and the socket depth so that GRP011 and GRP013 pass.
function suggestSet(handLength, palmWidth) {
  const length = suggestLength(palmWidth);
  const params = {
    grip_shape: "contoured",
    grip_diameter: suggestDiameter(handLength),
    grip_length: length,
  };
  params.finger_groove_count = Math.min(4, Math.floor((length - 20) / MIN_PITCH));
  params.socket_depth = Math.min(60, length - 3);
  for (const row of SPEC) {
    const used = row.scope === null || row.scope[1] === SPEC_BY_NAME.get(row.scope[0]).def;
    if (!(row.name in params) && used) params[row.name] = row.def;
  }
  return params;
}

// ---------------------------------------------------------------- validation

// True when a parameter with this scope is used for the given shapes.
function applies(scope, shape, shank) {
  if (scope === null) return true;
  return (scope[0] === "grip_shape" ? shape : shank) === scope[1];
}

// An error line for one value, or null when it is fine.
function checkValue(row, value) {
  if (row.kind === "choice") {
    if (typeof value !== "string" || !row.choices.includes(value)) {
      return `GRP004: ${row.name} must be one of ${row.choices.join(", ")}`;
    }
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return `GRP002: ${row.name} must be a number`;
  }
  if (row.kind === "int" && !Number.isInteger(value)) {
    return `GRP002: ${row.name} must be a whole number`;
  }
  if (value < row.range[0] || value > row.range[1]) {
    return `GRP003: ${row.name} ${fmt(value)} is outside ${fmt(row.range[0])}..${fmt(row.range[1])}`;
  }
  return null;
}

// Validate a parameter set. Returns { errors, warnings, filled }.
// Range checks run first. Cross checks run only when all range checks pass.
function validate(params) {
  const errors = [];
  const warnings = [];
  if (params === null || typeof params !== "object" || Array.isArray(params)) {
    return { errors: ["GRP001: the parameter set must be a JSON object"], warnings, filled: {} };
  }
  const shape = "grip_shape" in params ? params.grip_shape : SPEC_BY_NAME.get("grip_shape").def;
  const shank = "shank_shape" in params ? params.shank_shape : SPEC_BY_NAME.get("shank_shape").def;
  const shapeOk = typeof shape === "string" && SPEC_BY_NAME.get("grip_shape").choices.includes(shape);
  const shankOk = typeof shank === "string" && SPEC_BY_NAME.get("shank_shape").choices.includes(shank);

  for (const [name, value] of Object.entries(params)) {
    const row = SPEC_BY_NAME.get(name);
    if (!row) {
      errors.push(`GRP001: unknown key ${name}`);
      continue;
    }
    if (row.scope !== null) {
      const known = row.scope[0] === "grip_shape" ? shapeOk : shankOk;
      if (known && !applies(row.scope, shape, shank)) {
        errors.push(`GRP001: key ${name} is only for ${row.scope[0]} ${row.scope[1]}`);
        continue;
      }
    }
    const problem = checkValue(row, value);
    if (problem) errors.push(problem);
  }
  if (errors.length) return { errors, warnings, filled: {} };

  const filled = {};
  for (const row of SPEC) {
    if (applies(row.scope, shape, shank)) filled[row.name] = row.name in params ? params[row.name] : row.def;
  }

  const length = filled.grip_length;
  const depth = filled.socket_depth;
  const wall = minWall(filled);
  if (wall < MIN_WALL) {
    errors.push(`GRP010: wall ${fixed(wall, 2)} mm is under ${MIN_WALL} mm ` +
      "(reduce the shank or clearance, or increase grip_diameter)");
  }
  if (filled.end_cap === "closed" && depth > length - 3) {
    errors.push(`GRP011: closed end_cap needs socket_depth ${fmt(depth)} ` +
      `<= grip_length - 3 = ${fmt(length - 3)}`);
  }
  if (filled.end_cap === "open" && depth !== length) {
    errors.push("GRP012: open end_cap runs the socket the full length; " +
      `set socket_depth to grip_length (${fmt(length)})`);
  }
  if (shape === "contoured") {
    if (filled.finger_groove_count === 0) {
      errors.push("GRP014: finger_groove_count is 0; use grip_shape cylinder instead");
    } else if (groovePitch(filled) < MIN_PITCH) {
      errors.push(`GRP013: groove pitch ${fixed(groovePitch(filled), 1)} mm is under ` +
        `${fixed(MIN_PITCH, 0)} mm (use a longer grip or fewer grooves)`);
    }
  }
  if (depth < 0.4 * length) {
    warnings.push(`GRP015: warning: socket_depth ${fmt(depth)} is under 40 percent of ` +
      "grip_length; the socket may be too short to hold the tool");
  }
  return { errors, warnings, filled };
}

// ---------------------------------------------------------------- geometry

// Socket cross-section [width, thickness]. A round socket gives [d, d].
function socketSize(p) {
  const c = p.shank_clearance;
  if (p.shank_shape === "round") {
    const d = p.shank_diameter + 2 * c;
    return [d, d];
  }
  return [p.shank_width + 2 * c, p.shank_thickness + 2 * c];
}

// Rule 3: the largest radius the socket reaches from the axis.
function socketHalfDiagonal(p) {
  const [w, t] = socketSize(p);
  if (p.shank_shape === "round") return w / 2;
  return Math.sqrt(w * w + t * t) / 2;
}

// Rule 4.
function minOuterRadius(p) {
  const radius = p.grip_diameter / 2;
  if (p.grip_shape === "cylinder") return radius;
  if (p.grip_shape === "contoured") return radius - p.groove_depth;
  return p.grip_diameter / (2 * p.bulb_ratio);
}

const minWall = (p) => minOuterRadius(p) - socketHalfDiagonal(p);
const groovePitch = (p) => (p.grip_length - 20) / p.finger_groove_count;

// Rule 5: outer radius of the bulb grip at height z.
function bulbRadius(p, z) {
  const rEnd = p.grip_diameter / (2 * p.bulb_ratio);
  return rEnd + (p.grip_diameter / 2 - rEnd) * Math.sin(Math.PI * z / p.grip_length);
}

// Rule 6: [[xmin, ymin, zmin], [xmax, ymax, zmax]].
function expectedBbox(p) {
  const r = p.grip_diameter / 2;
  return [[-r, -r, 0], [r, r, p.grip_length]];
}

// One line of derived values.
function describe(p) {
  const [w, t] = socketSize(p);
  const sock = p.shank_shape === "flat" ? `${fixed(w, 1)} x ${fixed(t, 1)} mm` : `d ${fixed(w, 1)} mm`;
  return `D ${fixed(p.grip_diameter, 1)} x L ${fixed(p.grip_length, 1)} mm, ` +
    `socket ${sock}, min wall ${fixed(minWall(p), 1)} mm`;
}

// ---------------------------------------------------------------- presets

// { good: {name: filled set}, bad: {name: errors} } for all presets.
function presetSets() {
  const good = {};
  const bad = {};
  for (const [name, overrides] of Object.entries(PRESETS)) {
    const { errors, filled } = validate(overrides);
    if (errors.length) bad[name] = errors;
    else good[name] = filled;
  }
  return { good, bad };
}

// OpenSCAD parameter set file, format version 1. All values are strings.
function presetFileData(sets) {
  const parameterSets = {};
  for (const [name, set] of Object.entries(sets)) {
    parameterSets[name] = {};
    for (const [key, value] of Object.entries(set)) {
      parameterSets[name][key] = typeof value === "string" ? value : fmt(value);
    }
  }
  return { fileFormatVersion: "1", parameterSets };
}

// ---------------------------------------------------------------- STL

// Python float() parse for one token, or null. Accepts nan and inf too.
function parseFloatToken(token) {
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(token)) return Number(token);
  const word = token.toLowerCase().replace(/^[+-]/, "");
  if (word === "nan") return NaN;
  if (word === "inf" || word === "infinity") return token.startsWith("-") ? -Infinity : Infinity;
  return null;
}

// A list of triangles from the bytes of an STL file. Each is three [x, y, z] arrays.
// Binary STL is tried first, then ASCII. Throws an Error on bad text.
function parseStl(buf) {
  if (buf.length >= 84) {
    const count = buf.readUInt32LE(80);
    if (buf.length === 84 + 50 * count) {
      const tris = [];
      for (let i = 0; i < count; i += 1) {
        const at = 84 + 50 * i + 12; // skip the 12 byte normal
        const v = [];
        for (let k = 0; k < 9; k += 1) v.push(buf.readFloatLE(at + 4 * k));
        tris.push([v.slice(0, 3), v.slice(3, 6), v.slice(6, 9)]);
      }
      return tris;
    }
  }
  const text = buf.toString("latin1");
  const pts = [];
  for (const m of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) {
    const point = [];
    for (const token of m.slice(1)) {
      const number = parseFloatToken(token);
      if (number === null) throw new Error(`could not convert string to float: '${token}'`);
      point.push(number);
    }
    pts.push(point);
  }
  if (pts.length % 3) throw new Error("STL vertex count is not a multiple of 3");
  const tris = [];
  for (let i = 0; i < pts.length; i += 3) tris.push(pts.slice(i, i + 3));
  return tris;
}

// Volume from signed tetrahedra. The sign depends on the winding, so use abs.
function stlVolumeMm3(tris) {
  let total = 0;
  for (const [a, b, c] of tris) {
    total += a[0] * (b[1] * c[2] - b[2] * c[1]) -
      a[1] * (b[0] * c[2] - b[2] * c[0]) +
      a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return Math.abs(total) / 6.0;
}

const massG = (volumeMm3, density) => volumeMm3 / 1000.0 * density;

module.exports = {
  BANNER, MIN_WALL, MIN_PITCH, DENSITY, SPEC, PRESETS,
  fmt, fixed, fmtG, pyRepr,
  suggestDiameter, suggestLength, suggestSet,
  validate, socketSize, socketHalfDiagonal, minOuterRadius, minWall, groovePitch,
  bulbRadius, expectedBbox, describe, presetSets, presetFileData,
  parseStl, stlVolumeMm3, massG,
};
