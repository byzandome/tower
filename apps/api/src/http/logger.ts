/** Console logger that names its source, enough for a service that logs to stdout for the platform to collect. */
export class Logger {
  constructor(private readonly source: string) {}

  log(message: string) {
    console.log(`[${this.source}] ${message}`);
  }
  warn(message: string) {
    console.warn(`[${this.source}] ${message}`);
  }
  error(message: string) {
    console.error(`[${this.source}] ${message}`);
  }
}
