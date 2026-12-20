import { expect, it } from "vitest";
import { toAndroidXml, toXcstrings, validate } from "./catalog.ts";

const ok = { "a.b": { en: "Hi {name}, {n} left", es: "Hola {name}, quedan {n}" } };

it("accepts a complete catalog", () => expect(validate(ok)).toEqual([]));

it("reports a missing locale", () => {
  expect(validate({ "a.b": { en: "Hi" } })).toContain("a.b: missing es");
});

it("reports placeholders that differ between locales", () => {
  expect(validate({ "a.b": { en: "Hi {name}", es: "Hola" } })).toContain(
    "a.b: es placeholders differ from en",
  );
});

it("rejects keys that are not dotted lower snake case", () => {
  expect(validate({ Bad: { en: "x", es: "x" } })).toHaveLength(1);
});

it("numbers positional specifiers by source order, even when the translation reorders", () => {
  const reordered = { "a.b": { en: "{x} of {y}", es: "{y} de {x}" } };
  expect(toAndroidXml(reordered, "es")).toContain(">%2$s de %1$s<");
  expect(toXcstrings(reordered)).toContain("%2$@ de %1$@");
});

it("escapes backslashes before the other characters for Android", () => {
  const xml = toAndroidXml({ "a.b": { en: String.raw`a\b 'c'`, es: "x" } }, "en");
  expect(xml).toContain(String.raw`a\\b \'c\'`);
});

it("escapes apostrophes for Android", () => {
  expect(toAndroidXml({ "a.b": { en: "Don't", es: "No" } }, "en")).toContain("Don\\'t");
});
