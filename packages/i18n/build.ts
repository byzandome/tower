import { mkdir, readFile, writeFile } from "node:fs/promises";
import {
  type Catalog,
  LOCALES,
  SOURCE_LOCALE,
  toAndroidXml,
  toWebJson,
  toXcstrings,
  validate,
} from "./src/catalog.ts";

// One catalog (es, en) for every client; see ADR 0011. Output is committed and checked for drift in CI.
const catalog: Catalog = JSON.parse(
  await readFile(new URL("./catalog.json", import.meta.url), "utf8"),
);
const errors = validate(catalog);
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}

const out = async (path: string, content: string) => {
  const file = new URL(`./generated/${path}`, import.meta.url);
  await mkdir(new URL("./", file), { recursive: true });
  await writeFile(file, content);
};

await out("ios/Localizable.xcstrings", toXcstrings(catalog));
for (const locale of LOCALES) {
  await out(
    `android/values${locale === SOURCE_LOCALE ? "" : `-${locale}`}/strings.xml`,
    toAndroidXml(catalog, locale),
  );
  await out(`web/${locale}.json`, toWebJson(catalog, locale));
}
