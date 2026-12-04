# Golden files

Each `<case>.json` file holds the arguments, the exit code, and the standard output that the original
`adaptive-grip-generator` (Python) gave on the same input. They were made by running the original `grip.py`
(from a scratch copy, so that the original folder did not change) with the arguments in the file.
The input files are in `inputs/`. Paths in `args` are relative to the project root.

`grip_presets.json` is the preset file that the original `presets` command wrote.
The case `check_warning` and the other `check_*` cases without a `grp0xx` name use small synthetic inputs made for this port.
The `render` command is not ported, so it has no golden case.
