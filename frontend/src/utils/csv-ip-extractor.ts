const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const IPV4_PATTERN = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const IPV6_PATTERN = /^[0-9a-fA-F:]{2,39}$/;

/**
 * Check if a string looks like a valid IP address.
 * This is a fast heuristic — full validation happens server-side.
 */
function looksLikeIp(value: string): boolean {
  const trimmed = value.trim();
  return IPV4_PATTERN.test(trimmed) || (trimmed.includes(':') && IPV6_PATTERN.test(trimmed));
}

/**
 * Detect the delimiter used in a CSV/TSV file by checking the first line.
 */
function detectDelimiter(firstLine: string): string {
  const candidates = [',', '\t', ';', '|'];
  let best = ',';
  let bestCount = 0;
  for (const delim of candidates) {
    const count = firstLine.split(delim).length;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return bestCount > 1 ? best : ',';
}

export interface CsvParseResult {
  ips: string[];
  sourceFileName: string;
  totalRows: number;
  ipColumnIndex: number | null;
}

export interface CsvParseError {
  message: string;
}

/**
 * Extract IPs from a CSV/TSV/TXT file.
 *
 * Strategy:
 * 1. Split into rows, detect delimiter, split each row into columns
 * 2. Score each column by how many values look like IPs
 * 3. Pick the column with the highest score
 * 4. If no column scores well, fall back to treating the whole file
 *    as plain text and extracting anything that looks like an IP
 */
// TODO: Implement extractIpsFromCsv — see guidance below
export function extractIpsFromCsv(
  content: string,
  fileName: string
): CsvParseResult | CsvParseError {
  const lines = content.split(/\r?\n/).filter((line) => line.trim().length > 0);

  if (lines.length === 0) {
    return { message: 'File is empty' };
  }

  const delimiter = detectDelimiter(lines[0]!);
  const rows = lines.map((line) => line.split(delimiter).map((cell) => cell.trim()));

  // Determine column count from first row
  const columnCount = rows[0]!.length;

  // If it's a single-column file, just extract IPs directly
  if (columnCount <= 1) {
    const ips = rows.map((row) => row[0] ?? '').filter(looksLikeIp);
    return { ips, sourceFileName: fileName, totalRows: rows.length, ipColumnIndex: null };
  }

  // If there's only one row (single line, comma-separated), collect all IPs from all cells
  if (rows.length === 1) {
    const ips = rows[0]!.filter(looksLikeIp);
    return { ips, sourceFileName: fileName, totalRows: 1, ipColumnIndex: null };
  }

  // ── Score each column ──
  // Skip the header row if the first row has no IPs
  const firstRowHasIp = rows[0]!.some(looksLikeIp);
  const dataRows = firstRowHasIp ? rows : rows.slice(1);

  const scores = Array.from({ length: columnCount }, (_, colIdx) =>
    dataRows.reduce((count, row) => count + (looksLikeIp(row[colIdx] ?? '') ? 1 : 0), 0)
  );

  const bestColIdx = scores.indexOf(Math.max(...scores));
  const bestScore = scores[bestColIdx] ?? 0;

  // If the best column has less than 10% IPs, fall back to plaintext extraction
  const threshold = dataRows.length * 0.1;
  if (bestScore < threshold || bestScore === 0) {
    const allText = content;
    const plainIps = allText
      .split(/[\s,;|]+/)
      .map((token) => token.trim())
      .filter(looksLikeIp);
    return { ips: plainIps, sourceFileName: fileName, totalRows: lines.length, ipColumnIndex: null };
  }

  const ips = dataRows
    .map((row) => (row[bestColIdx] ?? '').trim())
    .filter(looksLikeIp);

  return { ips, sourceFileName: fileName, totalRows: dataRows.length, ipColumnIndex: bestColIdx };
}

/**
 * Read a File object and extract IPs.
 */
export async function extractIpsFromFile(
  file: File
): Promise<CsvParseResult | CsvParseError> {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return { message: `File too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum is 5 MB.` };
  }

  const validExtensions = ['.csv', '.tsv', '.txt', ''];
  const ext = file.name.includes('.') ? `.${file.name.split('.').pop()?.toLowerCase()}` : '';
  if (!validExtensions.includes(ext)) {
    return { message: `Unsupported file type "${ext}". Use .csv, .tsv, or .txt files.` };
  }

  const content = await file.text();
  return extractIpsFromCsv(content, file.name);
}
