"use strict";
// Command line: argument parsing, the commands, and the demo.
// main() returns the exit code and writes to the two functions that the caller gives.
const fs = require("node:fs");
const path = require("node:path");
const g = require("./grip");

const ROOT = path.resolve(__dirname, "..");
const PRESET_FILE = path.join(ROOT, "presets", "grip_presets.json");
const SAMPLE_DIR = path.join(ROOT, "samples");

const USAGE = "usage: grip suggest|check|presets|mass|demo ...\n" +
  "  suggest --hand-length MM --palm-width MM\n" +
  "  check FILE\n" +
  "  presets\n" +
  "  mass STL [--material PETG|PLA|TPU] [--density G_CM3]\n" +
  "  demo\n";

// Each command lists its options. type: "float" or "choice". Positionals are named in order.
const COMMANDS = {
  suggest: { options: { "--hand-length": { key: "handLength", type: "float", required: true },
    "--palm-width": { key: "palmWidth", type: "float", required: true } }, positionals: [] },
  check: { options: {}, positionals: ["file"] },
  presets: { options: {}, positionals: [] },
  mass: { options: { "--material": { key: "material", type: "choice", choices: Object.keys(g.DENSITY).sort(), value: "PLA" },
    "--density": { key: "density", type: "float" } }, positionals: ["stl"] },
  demo: { options: {}, positionals: [] },
};

class UsageError extends Error {}

// Python float() text rules for an option value.
function parseNumber(text) {
  const clean = text.trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(clean)) return Number(clean);
  if (/^[+-]?(nan|inf|infinity)$/i.test(clean)) return Number(clean.toLowerCase().replace(/inf(inity)?/, "Infinity").replace("nan", "NaN"));
  return null;
}

function parseArgs(name, args) {
  const spec = COMMANDS[name];
  const result = {};
  for (const [flag, opt] of Object.entries(spec.options)) {
    if (opt.value !== undefined) result[opt.key] = opt.value;
  }
  const positionals = [];
  let onlyPositionals = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (onlyPositionals || !arg.startsWith("-") || /^-\d/.test(arg) || arg === "-") {
      positionals.push(arg);
      continue;
    }
    if (arg === "--") {
      onlyPositionals = true;
      continue;
    }
    let [flag, inline] = arg.startsWith("--") && arg.includes("=") ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)] : [arg, undefined];
    const matches = Object.keys(spec.options).filter((f) => f === flag || (flag.startsWith("--") && f.startsWith(flag)));
    const exact = matches.filter((f) => f === flag);
    const chosen = exact.length ? exact : matches;
    if (chosen.length !== 1) throw new UsageError(`unrecognized or ambiguous option: ${arg}`);
    const opt = spec.options[chosen[0]];
    let text = inline;
    if (text === undefined) {
      i += 1;
      text = args[i];
      if (text === undefined || (text.startsWith("-") && !/^-[\d.]/.test(text))) {
        throw new UsageError(`argument ${chosen[0]}: expected one argument`);
      }
    }
    if (opt.type === "float") {
      const number = parseNumber(text);
      if (number === null) throw new UsageError(`argument ${chosen[0]}: invalid float value: '${text}'`);
      result[opt.key] = number;
    } else {
      if (!opt.choices.includes(text)) throw new UsageError(`argument ${chosen[0]}: invalid choice: '${text}'`);
      result[opt.key] = text;
    }
  }
  for (const opt of Object.values(spec.options)) {
    if (opt.required && result[opt.key] === undefined) throw new UsageError("missing a required option");
  }
  if (positionals.length !== spec.positionals.length) throw new UsageError("wrong number of arguments");
  spec.positionals.forEach((key, i) => { result[key] = positionals[i]; });
  return result;
}

// ---------------------------------------------------------------- commands

function cmdSuggest(opts, io) {
  const { handLength, palmWidth } = opts;
  if (!(handLength >= 120 && handLength <= 230)) {
    io.err("error: --hand-length must be 120..230 mm\n");
    return 2;
  }
  if (!(palmWidth >= 55 && palmWidth <= 110)) {
    io.err("error: --palm-width must be 55..110 mm\n");
    return 2;
  }
  const params = g.suggestSet(handLength, palmWidth);
  const { errors } = g.validate(params);
  if (errors.length) { // cannot happen for valid inputs; fail loudly if it does
    io.err(errors.join("\n") + "\n");
    return 1;
  }
  io.out(g.BANNER + "\n");
  io.out(`grip_diameter: ${g.fmt(params.grip_diameter)} mm\n`);
  io.out(`grip_length: ${g.fmt(params.grip_length)} mm\n`);
  io.out("These are a starting point from a project heuristic, not a clinical rule.\n");
  io.out(JSON.stringify(params, null, 2) + "\n");
  return 0;
}

function cmdCheck(opts, io) {
  let params;
  try {
    params = JSON.parse(fs.readFileSync(opts.file, "utf8"));
  } catch (exc) {
    if (exc instanceof SyntaxError) {
      io.err(`error: ${opts.file} is not valid JSON: ${exc.message}\n`);
    } else {
      io.err(`error: cannot read ${opts.file}: ${exc.message}\n`);
    }
    return 2;
  }
  const { errors, warnings, filled } = g.validate(params);
  if (errors.length) {
    io.out(errors.join("\n") + "\n");
    return 1;
  }
  io.out("OK\n");
  io.out(g.describe(filled) + "\n");
  const [lo, hi] = g.expectedBbox(filled);
  io.out(`min outer radius ${g.fixed(g.minOuterRadius(filled), 2)} mm, ` +
    `socket half-diagonal ${g.fixed(g.socketHalfDiagonal(filled), 2)} mm\n`);
  io.out("bounding box " + hi.map((b, i) => g.fixed(b - lo[i], 1)).join(" x ") + " mm\n");
  for (const line of warnings) io.out(line + "\n");
  return 0;
}

// Write the OpenSCAD parameter file. Returns { good, bad }.
function writePresets(file) {
  const { good, bad } = g.presetSets();
  if (Object.keys(bad).length) return { good, bad };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(g.presetFileData(good), null, 2) + "\n", "ascii");
  return { good, bad };
}

function cmdPresets(io, file = PRESET_FILE) {
  io.out(g.BANNER + "\n");
  const { good, bad } = writePresets(file);
  const badNames = Object.keys(bad);
  if (badNames.length) {
    for (const name of badNames) io.out(`  ${name}: ${bad[name].join("; ")}\n`);
    return 1;
  }
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  io.out(`Wrote ${rel} (${Object.keys(good).length} synthetic presets, all valid)\n`);
  for (const [name, p] of Object.entries(good)) io.out(`  ${name}: ${g.describe(p)}\n`);
  return 0;
}

function cmdMass(opts, io) {
  if (opts.density !== undefined && opts.density <= 0) {
    io.err("error: --density must be above 0\n");
    return 2;
  }
  if (!fs.existsSync(opts.stl)) {
    io.err(`error: file not found: ${opts.stl}\n`);
    return 2;
  }
  let tris;
  try {
    tris = g.parseStl(fs.readFileSync(opts.stl));
  } catch (exc) {
    io.err(`error: cannot read STL: ${exc.message}\n`);
    return 1;
  }
  if (!tris.length) {
    io.err("error: STL has no triangles\n");
    return 1;
  }
  const volume = g.stlVolumeMm3(tris);
  const [rho, label] = opts.density !== undefined
    ? [opts.density, `density ${g.fmtG(opts.density)} g/cm3`]
    : [g.DENSITY[opts.material], opts.material];
  io.out(`${tris.length} triangles, volume ${g.fixed(volume / 1000, 1)} cm3, ` +
    `mass ${g.fixed(g.massG(volume, rho), 0)} g (${label}, solid)\n`);
  return 0;
}

// Demo: run the main commands on the synthetic samples and print a short summary.
// It does not write files. It exits 0 when every result is the expected one.
function cmdDemo(io) {
  let ok = true;
  const note = (text) => io.out(text + "\n");
  note(g.BANNER);
  note("Demo on synthetic sample data.");

  const params = g.suggestSet(180, 80);
  const s = g.validate(params);
  ok = ok && s.errors.length === 0;
  note(`suggest --hand-length 180 --palm-width 80: grip_diameter ${g.fmt(params.grip_diameter)} mm, ` +
    `grip_length ${g.fmt(params.grip_length)} mm`);

  const files = [["my_grip.json", 0]];
  for (const name of fs.readdirSync(path.join(SAMPLE_DIR, "invalid")).sort()) files.push([`invalid/${name}`, 1]);
  for (const [name, expected] of files) {
    const result = g.validate(JSON.parse(fs.readFileSync(path.join(SAMPLE_DIR, name), "utf8")));
    const code = result.errors.length ? 1 : 0;
    const first = code ? result.errors[0].split(":")[0] : "OK";
    ok = ok && code === expected;
    note(`check samples/${name}: ${first} (exit ${code}, expected ${expected})`);
  }

  const { good, bad } = g.presetSets();
  ok = ok && Object.keys(bad).length === 0;
  note(`presets: ${Object.keys(good).length} synthetic presets, ${Object.keys(bad).length} invalid`);
  for (const [name, p] of Object.entries(good)) note(`  ${name}: ${g.describe(p)}`);
  note(ok ? "Demo finished: all results as expected." : "Demo FAILED: a result was not as expected.");
  return ok ? 0 : 1;
}

// ---------------------------------------------------------------- entry

function main(argv, io) {
  const name = argv[0];
  if (name === "-h" || name === "--help") {
    io.out(USAGE);
    return 0;
  }
  try {
    if (name === undefined || !Object.hasOwn(COMMANDS, name)) {
      throw new UsageError(name === undefined ? "a command is required" : `unknown command: ${name}`);
    }
    if (argv.slice(1).some((a) => a === "-h" || a === "--help")) {
      io.out(USAGE);
      return 0;
    }
    const opts = parseArgs(name, argv.slice(1));
    if (name === "suggest") return cmdSuggest(opts, io);
    if (name === "check") return cmdCheck(opts, io);
    if (name === "presets") return cmdPresets(io);
    if (name === "mass") return cmdMass(opts, io);
    return cmdDemo(io);
  } catch (exc) {
    if (!(exc instanceof UsageError)) throw exc;
    io.err(USAGE + `grip: error: ${exc.message}\n`);
    return 2;
  }
}

module.exports = { main, cmdPresets, writePresets, parseArgs, ROOT, PRESET_FILE };
