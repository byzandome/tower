import { reportError } from "@tower/observability/bun";

/** Something the shell needs did not work: said on the console and sent to error tracking. */
export function logFailure(message: string, error: unknown) {
  console.error(`${message}: ${String(error)}`);
  reportError(error, "shell");
}
