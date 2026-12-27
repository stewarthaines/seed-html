import { EpubCheck } from '@likecoin/epubcheck-ts';
import { writeOpfsFile } from './opfs-write.js';

export interface ValidationReport {
  filename: string;
  /** Validated EPUB's package identifier (dc:identifier), so the host's spine
   *  editor only surfaces this report for the matching project. */
  identifier?: string;
  isValid: boolean;
  timestamp: number;
  errorCount: number;
  warningCount: number;
  messages: Array<{
    level: 'error' | 'warning' | 'info';
    /** epubcheck rule id, e.g. "RSC-007". */
    id?: string;
    message: string;
    /** Where the issue is — the referencing file and position. */
    location?: { path: string; line?: number; column?: number };
    /** epubcheck's fix suggestion, when offered. */
    suggestion?: string;
  }>;
}

// epubcheck severities: fatal | error | warning | info | usage. Fold to the three
// the report renders so fatals count as errors.
function toLevel(severity: string): 'error' | 'warning' | 'info' {
  if (severity === 'fatal' || severity === 'error') return 'error';
  if (severity === 'warning') return 'warning';
  return 'info';
}

// epubcheck leaves usage notes out by default, and rightly: most describe normal books
// (a viewport line in every chapter, a font-face rule). This one is reported, as a warning:
// a non-linear chapter with no link to it, which is an error unless the book has scripts.
const USAGE_AS_WARNING = new Set(['OPF-096b']);

export interface ValidationSummary {
  error: number;
  warning: number;
  info: number;
}

/**
 * Per-level message counts for a compact at-a-glance summary. Derived from the
 * messages (which already fold fatal→error), so it covers every
 * epubcheck severity and matches the report's own error/warning counts.
 */
export function summarizeReport(report: ValidationReport): ValidationSummary {
  const summary: ValidationSummary = { error: 0, warning: 0, info: 0 };
  for (const msg of report.messages) summary[msg.level] += 1;
  return summary;
}

export async function validateEpub(
  file: File,
  identifier?: string,
): Promise<ValidationReport> {
  const buffer = await file.arrayBuffer();

  try {
    const result = await EpubCheck.validate(new Uint8Array(buffer), {
      includeUsage: true,
    });

    const messages: ValidationReport['messages'] = (result.messages ?? [])
      .filter(
        (msg) => msg.severity !== 'usage' || USAGE_AS_WARNING.has(msg.id ?? ''),
      )
      .map((msg) => ({
        level: msg.severity === 'usage' ? 'warning' : toLevel(msg.severity),
        id: msg.id || undefined,
        message: msg.message,
        // The path lives at msg.location.path (not msg.path) — this is what was missing.
        location: msg.location
          ? {
              path: msg.location.path,
              line: msg.location.line,
              column: msg.location.column,
            }
          : undefined,
        suggestion: msg.suggestion || undefined,
      }));

    return {
      filename: file.name,
      identifier,
      isValid: result.valid,
      timestamp: Date.now(),
      // epubcheck's own count, so fatal errors are included.
      errorCount: result.fatalCount + result.errorCount,
      warningCount: messages.filter((m) => m.level === 'warning').length,
      messages,
    };
  } catch (error) {
    return {
      filename: file.name,
      identifier,
      isValid: false,
      timestamp: Date.now(),
      errorCount: 1,
      warningCount: 0,
      messages: [
        {
          level: 'error',
          message: `Validation failed: ${String(error)}`,
        },
      ],
    };
  }
}

/**
 * Shared localStorage key the core reads to mirror the latest report into the
 * spine editor (same-origin host ↔ plugin). Mirrors the `seedhtml_` convention used
 * by the core's navigation/layout stores.
 */
const LATEST_REPORT_KEY = 'seedhtml_validation_report';

/**
 * Drop the latest report where the same-origin host can read it (the spine
 * editor's per-chapter reference panel). Best-effort: a quota/serialize failure
 * must not break validation.
 */
export function publishLatestReport(report: ValidationReport): void {
  try {
    localStorage.setItem(LATEST_REPORT_KEY, JSON.stringify(report));
  } catch {
    // Non-fatal: the report still lives in OPFS; the editor panel just won't update.
  }
}

/**
 * Remove the mirrored report, but only when it's the one for `filename` — so
 * deleting an epub the panel is referencing clears it without clobbering a newer
 * report for a different file.
 */
export function clearLatestReport(filename: string): void {
  try {
    const raw = localStorage.getItem(LATEST_REPORT_KEY);
    if (!raw) return;
    const stored = JSON.parse(raw) as Partial<ValidationReport>;
    if (stored.filename === filename)
      localStorage.removeItem(LATEST_REPORT_KEY);
  } catch {
    // Malformed/absent mirror — nothing to clear.
  }
}

// Report files are read and written one operation at a time. A file exists,
// empty, from the moment a save creates it until the save closes it, and a
// stale-report check that overlapped a save could delete the newer report.
let lastAccess: Promise<unknown> = Promise.resolve();

function inTurn<T>(operation: () => Promise<T>): Promise<T> {
  const result = lastAccess.then(operation);
  lastAccess = result.catch(() => {});
  return result;
}

export function saveValidationReport(report: ValidationReport): Promise<void> {
  return inTurn(() =>
    writeOpfsFile(
      ['validations', `${report.filename}.json`],
      JSON.stringify(report, null, 2),
    ),
  );
}

/**
 * The saved report for the package `filename`, last modified at
 * `packageModified`, or null when it has none. A report older than the package
 * is about a package that no longer exists, so it is deleted, mirror included.
 */
export function loadReportForPackage(
  filename: string,
  packageModified: number,
): Promise<ValidationReport | null> {
  return inTurn(async () => {
    const report = await readReport(filename);
    if (!report || packageModified <= report.timestamp) return report;
    await deleteReport(filename);
    clearLatestReport(filename);
    return null;
  });
}

async function readReport(filename: string): Promise<ValidationReport | null> {
  try {
    const root = await navigator.storage.getDirectory();
    const validationDir = await root.getDirectoryHandle('validations');
    const fileHandle = await validationDir.getFileHandle(`${filename}.json`);
    const file = await fileHandle.getFile();
    return JSON.parse(await file.text());
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') {
      return null;
    }
    // A tab closed partway through a save leaves an empty file. The package
    // counts as not validated; validating it again replaces the file.
    if (error instanceof SyntaxError) {
      console.warn(`Unreadable validation report for ${filename}:`, error);
      return null;
    }
    throw error;
  }
}

async function deleteReport(filename: string): Promise<void> {
  try {
    const root = await navigator.storage.getDirectory();
    const validationDir = await root.getDirectoryHandle('validations');
    await validationDir.removeEntry(`${filename}.json`);
  } catch (error) {
    // Idempotent: no report (or no validations dir) is fine.
    if (error instanceof DOMException && error.name === 'NotFoundError') {
      return;
    }
    throw error;
  }
}
