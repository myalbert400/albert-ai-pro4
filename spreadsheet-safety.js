"use strict";
function neutralizeCsvFormula(value) {
  const text = value == null ? "" : String(value);
  return /^[\u0000-\u0020]*[=+\-@]/.test(text) ? "'" + text : text;
}
function sanitizeCsvRows(rows) {
  return (Array.isArray(rows) ? rows : []).map((row) =>
    (Array.isArray(row) ? row : [row]).map(neutralizeCsvFormula)
  );
}
module.exports = { neutralizeCsvFormula, sanitizeCsvRows };
