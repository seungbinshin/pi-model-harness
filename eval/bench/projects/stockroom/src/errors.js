"use strict";

// An error of one line of the event log.
class EventError extends Error {
  constructor(line, message) {
    super(message);
    this.name = "EventError";
    this.line = line;
  }
}

module.exports = { EventError };
