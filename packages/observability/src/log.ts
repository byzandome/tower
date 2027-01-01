import { format, stripVTControlCharacters } from "node:util";

/** Room for any stack, and below the 16 KB where Docker splits a line. */
const LONGEST = 8000;

export const logEntry = (level: "warn" | "error", parts: unknown[]) =>
  JSON.stringify({
    level,
    msg: stripVTControlCharacters(format(...parts)).slice(0, LONGEST),
  });

/**
 * From here on, `console.warn` and `console.error` write one line of JSON. Platforms take each line
 * as an entry, so an error with its stack would be one entry per line, and none marked as an error.
 */
export function logInEntries() {
  const last = new WeakMap<Error, string>();
  for (const level of ["warn", "error"] as const)
    console[level] = (...parts: unknown[]) => {
      const entry = logEntry(level, parts);
      const error = parts.find((part) => part instanceof Error);
      if (error) {
        // Next.js writes the errors of a page twice.
        if (last.get(error) === entry) return;
        last.set(error, entry);
      }
      process.stderr.write(`${entry}\n`);
    };
}
