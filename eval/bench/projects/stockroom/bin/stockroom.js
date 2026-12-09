#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const { parseEvents } = require("../src/parse.js");
const { applyEvents } = require("../src/ledger.js");
const { stockTable, stockCsv } = require("../src/report.js");
const { readThresholds, reorder } = require("../src/reorder.js");
const { history } = require("../src/history.js");
const { isDate } = require("../src/dates.js");
const { signed } = require("../src/format.js");
const { EventError } = require("../src/errors.js");

const USAGE = [
  "usage: node bin/stockroom.js <command> ...",
  "  stock <log> [--as-of DATE] [--csv]",
  "  reorder <log> <thresholds.csv>",
  "  history <log> <sku> [--as-of DATE]",
  "  check <log>",
].join("\n");

// A wrong command line or a file that cannot be read: exit status 2.
class UsageError extends Error {}
// Wrong data that is not a line of the log: exit status 1.
class DataError extends Error {}

function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    throw new UsageError(`cannot read ${file}`);
  }
}

// The positional arguments and the options of a command. allowed: the options that the command takes.
function readArguments(args, allowed) {
  const positional = [];
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) {
      positional.push(arg);
    } else if (arg === "--as-of" && allowed.includes(arg)) {
      const value = args[++i];
      if (!isDate(value)) throw new UsageError("--as-of needs a date such as 2026-03-01");
      options.asOf = value;
    } else if (arg === "--csv" && allowed.includes(arg)) {
      options.csv = true;
    } else {
      throw new UsageError(`unknown option ${arg}`);
    }
  }
  return { positional, options };
}

function need(positional, count) {
  if (positional.length !== count) throw new UsageError(USAGE);
}

// The events of a log file. Lines that are wrong throw the list of their EventErrors.
function loadEvents(file) {
  const { events, errors } = parseEvents(readText(file));
  if (errors.length > 0) throw errors;
  return events;
}

const commands = {
  stock(args, print) {
    const { positional, options } = readArguments(args, ["--as-of", "--csv"]);
    need(positional, 1);
    const stock = applyEvents(loadEvents(positional[0]), options);
    print(options.csv ? stockCsv(stock) : stockTable(stock));
  },

  reorder(args, print) {
    const { positional } = readArguments(args, []);
    need(positional, 2);
    const stock = applyEvents(loadEvents(positional[0]));
    let thresholds;
    try {
      thresholds = readThresholds(readText(positional[1]));
    } catch (error) {
      throw error instanceof UsageError ? error : new DataError(error.message);
    }
    const rows = reorder(stock, thresholds);
    print(rows.length === 0 ? "nothing to reorder" : rows.map((row) => `${row.sku} ${row.onHand} ${row.order}`).join("\n"));
  },

  history(args, print) {
    const { positional, options } = readArguments(args, ["--as-of"]);
    need(positional, 2);
    const events = loadEvents(positional[0]);
    applyEvents(events); // the full log must be correct
    const rows = history(events, positional[1], options);
    if (rows.length === 0) throw new DataError(`no events for ${positional[1]}`);
    const lines = rows.map((row) => `${row.date} ${row.type} ${signed(row.change)} ${row.balance}`);
    print([...lines, `final: ${rows[rows.length - 1].balance}`].join("\n"));
  },

  check(args, print) {
    const { positional } = readArguments(args, []);
    need(positional, 1);
    const events = loadEvents(positional[0]);
    applyEvents(events);
    print(`ok: ${events.length} events`);
  },
};

// Runs one command. Gives the exit status: 0, 1 (wrong data) or 2 (wrong command line).
function main(argv, print = console.log, printError = console.error) {
  const [command, ...args] = argv;
  try {
    if (!command || !Object.hasOwn(commands, command)) throw new UsageError(command ? `unknown command ${command}\n${USAGE}` : USAGE);
    commands[command](args, print);
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      printError(error.message);
      return 2;
    }
    if (error instanceof DataError) {
      printError(error.message);
      return 1;
    }
    const errors = Array.isArray(error) ? error : [error];
    if (!errors.every((one) => one instanceof EventError)) throw error;
    for (const one of errors) printError(`line ${one.line}: ${one.message}`);
    return 1;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { main };
