import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { collectSourceMaps } from "./collect-source-maps.ts";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "tower-maps-"));
});
afterEach(() => rm(folder, { recursive: true }));

it("names each map after its file and stops serving it", async () => {
  const chunks = join(folder, "next/static/chunks");
  const server = join(folder, "next/server");
  await mkdir(chunks, { recursive: true });
  await mkdir(server, { recursive: true });
  await writeFile(join(chunks, "a.js"), "code\n\n//# sourceMappingURL=b.js.map");
  await writeFile(join(chunks, "b.js.map"), "map of a");
  await writeFile(join(chunks, "no-map.js"), "code");
  await writeFile(join(server, "[root].js"), "code\n//# sourceMappingURL=%5Broot%5D.js.map\n");
  await writeFile(join(server, "[root].js.map"), "map of root");

  const out = join(folder, "dist");
  expect(await collectSourceMaps(join(folder, "next"), out)).toBe(2);
  expect(await readFile(join(out, "static/chunks/a.js.map"), "utf8")).toBe("map of a");
  expect(await readFile(join(out, "server/[root].js.map"), "utf8")).toBe("map of root");
  expect((await readdir(chunks)).toSorted()).toEqual(["a.js", "no-map.js"]);
});
