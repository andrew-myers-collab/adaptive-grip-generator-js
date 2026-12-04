#!/usr/bin/env node
"use strict";
const { main } = require("../src/cli");

const io = {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
};
process.exitCode = main(process.argv.slice(2), io);
