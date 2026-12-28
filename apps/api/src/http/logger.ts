import { reportError } from "../observability/error-tracking.ts";

/** Console logger that names its source, enough for a service that logs to stdout for the platform to collect. */
export class Logger {
  constructor(private readonly source: string) {}

  log(message: string) {
    console.log(`[${this.source}] ${message}`);
  }
  warn(message: string) {
    console.warn(`[${this.source}] ${message}`);
  }
  /** Pass the error itself to also send it to error tracking. */
  error(message: string, error?: unknown) {
    console.error(`[${this.source}] ${message}`);
    if (error !== undefined) reportError(error, this.source);
  }
}
