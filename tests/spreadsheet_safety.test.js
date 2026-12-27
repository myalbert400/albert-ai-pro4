"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { neutralizeCsvFormula, sanitizeCsvRows } = require("../spreadsheet-safety");
test("neutralizes formula prefixes including leading control whitespace", () => {
  for (const value of ["=1+1", "+SUM(A1:A2)", "-2+3", "@SUM(A1)", "  =bad", "\t+bad"]) assert.equal(neutralizeCsvFormula(value), "'" + value);
});
test("preserves ordinary values and normalizes null", () => {
  assert.equal(neutralizeCsvFormula("Albert AI Pro"), "Albert AI Pro");
  assert.equal(neutralizeCsvFormula(null), "");
});
test("sanitizes all cells without mutating input", () => {
  const rows = [["Name", "=2+2"], ["safe", "hello"]];
  assert.deepEqual(sanitizeCsvRows(rows), [["Name", "'=2+2"], ["safe", "hello"]]);
  assert.equal(rows[0][1], "=2+2");
});
