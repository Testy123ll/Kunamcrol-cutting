export interface ParsedPieceLine {
  lineNumber: number;
  raw: string;
  label: string;
  length: string;
  width: string;
  qty: string;
}

export interface PasteParseResult {
  parsed: ParsedPieceLine[];
  errors: Array<{ lineNumber: number; raw: string; reason: string }>;
}

/**
 * Parses pasted piece lists such as:
 * - "400x400 12"
 * - "400 * 400 qty 12"
 * - "400 400 12"
 * - "Door 400x400 12"
 * Never guesses silently; flags unreadable lines.
 */
export function parsePastedPieceList(text: string): PasteParseResult {
  const lines = text.split(/\r?\n/);
  const parsed: ParsedPieceLine[] = [];
  const errors: Array<{ lineNumber: number; raw: string; reason: string }> = [];

  lines.forEach((rawLine, idx) => {
    const lineNumber = idx + 1;
    const raw = rawLine.trim();
    if (!raw) return;

    // Try: optional label + L x/* W + optional qty/x/* + Q
    const crossMatch = raw.match(
      /^(?:([A-Za-z][A-Za-z0-9\s\-_]*?)\s+)?(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)(?:\s*(?:qty|x|×|\*|:)?\s*(\d+))?(?:\s+([A-Za-z][A-Za-z0-9\s\-_]*))?$/i
    );
    if (crossMatch) {
      const label = (crossMatch[1] || crossMatch[5] || "").trim();
      const length = crossMatch[2];
      const width = crossMatch[3];
      const qty = crossMatch[4];
      if (!qty) {
        errors.push({
          lineNumber,
          raw,
          reason: `Line ${lineNumber} ("${raw}"): missing quantity.`,
        });
        return;
      }
      if (Number(length) <= 0 || Number(width) <= 0 || Number(qty) <= 0) {
        errors.push({
          lineNumber,
          raw,
          reason: `Line ${lineNumber} ("${raw}"): values must be above zero.`,
        });
        return;
      }
      parsed.push({ lineNumber, raw, label, length, width, qty });
      return;
    }

    // Try: space-separated "400 400 12" or "Door 400 400 12"
    const spaceMatch = raw.match(
      /^(?:([A-Za-z][A-Za-z0-9\s\-_]*?)\s+)?(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+)(?:\s+([A-Za-z][A-Za-z0-9\s\-_]*))?$/i
    );
    if (spaceMatch) {
      const label = (spaceMatch[1] || spaceMatch[5] || "").trim();
      const length = spaceMatch[2];
      const width = spaceMatch[3];
      const qty = spaceMatch[4];
      if (Number(length) <= 0 || Number(width) <= 0 || Number(qty) <= 0) {
        errors.push({
          lineNumber,
          raw,
          reason: `Line ${lineNumber} ("${raw}"): values must be above zero.`,
        });
        return;
      }
      parsed.push({ lineNumber, raw, label, length, width, qty });
      return;
    }

    errors.push({
      lineNumber,
      raw,
      reason: `Line ${lineNumber} ("${raw}"): could not read format. Use e.g. "400x400 12".`,
    });
  });

  return { parsed, errors };
}
