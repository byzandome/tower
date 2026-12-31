/** The DSN with its host swapped, for when a server cannot send events to the one it was given. */
export function ingestDsn(dsn: string, host?: string): string {
  if (!host) return dsn;
  const url = new URL(dsn);
  url.host = host;
  return url.toString();
}
