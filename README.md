# adaptive-grip-generator-js

[![ci](https://github.com/andrew-myers-collab/adaptive-grip-generator-js/actions/workflows/ci.yml/badge.svg)](https://github.com/andrew-myers-collab/adaptive-grip-generator-js/actions/workflows/ci.yml)

Not a medical device. The size suggestion is a starting point. A person must try the grip and check comfort, skin, and that the tool stays tight in the socket.

## Problem
A weak grasp often needs a thicker or shaped handle on a spoon, fork, toothbrush, or pen, and foam tubes do not fit every hand or handle. This project is a JavaScript (Node, no dependencies) port of `adaptive-grip-generator`, which is written in Python. It validates grip parameter sets, suggests a size from two hand measurements, writes an OpenSCAD parameter-set file, and estimates the mass of a solid STL. The rules, rounding, messages, and exit codes equal the original, so you can compare the two implementations. Golden files made from the original prove this on the sample data.

## Quick start
```
node bin/cli.js demo                                              # run the demo
node bin/cli.js suggest --hand-length 180 --palm-width 80         # starting size and a JSON set
node bin/cli.js check samples/my_grip.json                        # validate a set
node bin/cli.js presets                                           # write presets/grip_presets.json
node bin/cli.js mass part.stl --material PETG                     # solid-print mass estimate
node --test                                                       # tests
```
Node 20 or newer. No install step. Exit codes: 0 OK, 1 validation failed (or STL unreadable), 2 usage error or missing file.

## Sample output
Real output of `node bin/cli.js presets`:
```
Adaptive grip generator. Not a medical device. Try every grip with the user before regular use.
Wrote presets/grip_presets.json (5 synthetic presets, all valid)
  SPOON-CONTOUR: D 32.0 x L 100.0 mm, socket 12.6 x 3.6 mm, min wall 7.9 mm
  FORK-BULB: D 36.0 x L 110.0 mm, socket d 7.6 mm, min wall 10.6 mm
  BRUSH-CYL: D 28.0 x L 100.0 mm, socket 14.6 x 4.6 mm, min wall 6.3 mm
  PEN-BULB: D 26.0 x L 90.0 mm, socket d 9.6 mm, min wall 6.0 mm
  TOOL-LARGE: D 45.0 x L 130.0 mm, socket 12.6 x 3.6 mm, min wall 14.4 mm
```
Real output of `node bin/cli.js check samples/invalid/grp013_groove_pitch.json` (exit 1):
```
GRP013: groove pitch 12.5 mm is under 14 mm (use a longer grip or fewer grooves)
```
Real output of `node bin/cli.js demo` (exit 0):
```
Adaptive grip generator. Not a medical device. Try every grip with the user before regular use.
Demo on synthetic sample data.
suggest --hand-length 180 --palm-width 80: grip_diameter 32 mm, grip_length 100 mm
check samples/my_grip.json: OK (exit 0, expected 0)
check samples/invalid/grp010_thin_wall.json: GRP010 (exit 1, expected 1)
...
Demo finished: all results as expected.
```

## Parameters
All lengths in mm. The grip axis is +Z. The socket opens at z = 0.

| Parameter | Range | Default | Meaning |
|---|---|---|---|
| grip_shape | cylinder, bulb, contoured | contoured | contoured = finger grooves |
| grip_diameter | 20..50 | 32 | outer diameter at the widest point |
| grip_length | 60..140 | 100 | overall length |
| finger_groove_count | 0..4 integer | 4 | contoured only |
| groove_depth | 0.5..3.0 | 1.5 | contoured only |
| bulb_ratio | 1.0..1.4 | 1.2 | bulb only: center diameter / end diameter |
| shank_shape | round, flat | flat | tool handle cross-section |
| shank_diameter | 3..14 | 8 | round only |
| shank_width | 5..20 | 12 | flat only |
| shank_thickness | 1.5..6 | 3 | flat only |
| shank_clearance | 0.1..0.6 | 0.3 | added to each side of the socket |
| socket_depth | 20..120 | 60 | socket length from z = 0 |
| end_cap | open, closed | closed | closed keeps 3 mm of solid at the top |
| facets | 32..96 integer | 64 | `$fn` |

A key for an unused shape (for example `groove_depth` with `bulb`) is an error. Missing optional keys take the defaults.

## Rules
| ID | Rule |
|---|---|
| GRP001 | Unknown key, or a key of another shape or shank |
| GRP002 | Value is not a number, or not whole where a whole number is needed |
| GRP003 | Value is out of range |
| GRP004 | Choice is not allowed |
| GRP010 | Wall (minimum outer radius minus socket half-diagonal) is under 2.4 mm |
| GRP011 | Closed end cap and socket_depth > grip_length - 3 |
| GRP012 | Open end cap and socket_depth != grip_length |
| GRP013 | Contoured: groove pitch (length - 20) / count is under 14 mm |
| GRP014 | Contoured with finger_groove_count 0 (use cylinder) |
| GRP015 | Warning only: socket_depth is under 40 percent of grip_length |

Range checks run first. Cross checks (GRP010 and up) run only when the ranges pass.

Size suggestion (this project's own heuristic, not a clinical rule or a standard):
- grip_diameter = round(0.18 x hand length), clamped to 25..45. Halves round up.
- grip_length = palm width + 20, clamped to 70..130.
- Inputs: hand length 120..230, palm width 55..110, else exit 2.

Measure the hand length from the wrist crease to the tip of the middle finger. Measure the palm width across the knuckles.

## Design notes
- `src/grip.js` holds the rules, geometry, suggestion, presets, and STL reading as pure functions. It does no input or output. `src/cli.js` holds argument parsing, the commands, and the demo. `bin/cli.js` is a 5-line launcher.
- The parameters are one declarative table (`SPEC`). The validator, the defaults, and the scope check all read it.
- JavaScript has one number type. The original keeps integer and float apart in its text output. Small helpers (`fmt`, `fixed`, `fmtG`) give the same text: no useless ".0", ties rounded to the even digit as in Python, and `%g` style density text.
- The tests call `main()` in process with injected output functions. No test needs a file outside this folder, except temp files.
- CommonJS everywhere. No npm dependency and no lock file.

## Differences from the original
- Left out: `render` (needs OpenSCAD and `grip.scad`), the OpenSCAD model, the STL bounding-box check and PNG check that belong to `render`, and the sample renders. `render` gives usage error 2 here. PORT005: it was left out because the scope of the port excludes the OpenSCAD model and image files.
- Added: `demo` (the original has none). It runs `suggest` and `check` on the samples, lists the presets, writes no file, and exits 0 when all results are as expected.
- Error text on standard error differs from the original for usage errors, unreadable JSON (the parser message is from JavaScript), and an unreadable STL. Exit codes are the same.
- Python reads `NaN` and `Infinity` in JSON. `JSON.parse` does not, so such a file gives exit 2 (bad JSON) here, where the original gives GRP002.
- Option abbreviations and the `--name=value` form work for options. Subcommand abbreviations are not supported.
- Integers above 2^53 in JSON lose precision here (the original keeps them exactly). These are out of range for every parameter anyway.

## Limits
- No bent or angled utensils, weighted grips, strap cuffs, or multi-material prints.
- No claim of clinical benefit. No measured fit to a real person.
- The wall rule uses the minimum outer radius. It does not model the end chamfers.
- The `mass` command gives a solid-print upper bound. Infill lowers the real mass.
- Print notes of the original: these are suggestions, not tested settings. PETG or TPU. TPU gives a softer grip. PLA is stiffer and can crack at a thin wall. Use 100 percent infill near the socket. Test the socket with the real tool before regular use.
- This port does not render or check any geometry.

All data is synthetic. The presets are invented examples.

## License
MIT. See `LICENSE`.
