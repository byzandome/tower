import { copyFile, glob, mkdir, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

const COMMENT = /\/\/# sourceMappingURL=(\S+\.map)\s*$/;

/**
 * Copies the source maps of a Next.js build to `out`, each with the name of its file plus `.map`.
 * Next.js names them otherwise and says which is which in a comment of the file, which Temps does
 * not read. It also takes them out of the files served to the browser.
 */
export async function collectSourceMaps(build: string, out: string) {
  let collected = 0;
  for await (const file of glob("{static,server}/**/*.js", { cwd: build })) {
    const map = COMMENT.exec(await readFile(join(build, file), "utf8"))?.[1];
    if (!map) continue;
    const target = join(out, `${file}.map`);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(build, dirname(file), decodeURIComponent(map)), target);
    collected++;
  }
  for await (const map of glob("static/**/*.map", { cwd: build })) await rm(join(build, map));
  return collected;
}

if (import.meta.main) {
  const [build, out] = process.argv.slice(2);
  if (!build || !out) throw new Error("Usage: collect-source-maps.ts <.next folder> <out folder>");
  const collected = await collectSourceMaps(build, out);
  if (collected === 0) throw new Error(`No source maps in ${build}`);
  console.log(`Collected ${collected} source maps`);
}
