'use strict';
const MAX_EXTRACTED_FILE_CHARS = 36000;
const MAX_OFFICE_ZIP_ENTRIES = 5000;
const MAX_OFFICE_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
function limitExtractedText(value, maxChars = MAX_EXTRACTED_FILE_CHARS) {
  const text = String(value || '');
  const limit = Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : MAX_EXTRACTED_FILE_CHARS;
  return text.length <= limit ? text : text.slice(0, limit) + `\n\n[Content truncated at ${limit} characters.]`;
}
function assertOfficeZipLimits(zip, filename = 'Office document') {
  const entries = Object.values((zip && zip.files) || {});
  if (entries.length > MAX_OFFICE_ZIP_ENTRIES) throw new Error(`Office file contains too many archive entries: ${filename}`);
  let total = 0;
  for (const entry of entries) {
    const size = Number(entry && entry._data && entry._data.uncompressedSize || 0);
    if (!Number.isFinite(size) || size < 0) throw new Error(`Office file contains an invalid archive entry: ${filename}`);
    total += size;
    if (total > MAX_OFFICE_UNCOMPRESSED_BYTES) throw new Error(`Office file expands beyond the 100 MB safety limit: ${filename}`);
  }
}
module.exports = { MAX_EXTRACTED_FILE_CHARS, MAX_OFFICE_ZIP_ENTRIES, MAX_OFFICE_UNCOMPRESSED_BYTES, limitExtractedText, assertOfficeZipLimits };
