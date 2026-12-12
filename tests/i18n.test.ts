import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  LOCALES,
  messages,
  translate,
  type MessageKey,
} from "../src/popup/i18n";

const testDir = dirname(fileURLToPath(import.meta.url));
const popupDir = resolve(testDir, "..", "src", "popup");

function sourceFor(fileName: string): string {
  return readFileSync(resolve(popupDir, fileName), "utf8");
}

function railEngineSource(): string {
  return readFileSync(
    resolve(testDir, "..", "src", "content", "rail-engine.ts"),
    "utf8",
  );
}

function translateReferences(source: string): string[] {
  return [
    ...source.matchAll(
      /\btranslate\([^;]*?"([A-Za-z][A-Za-z0-9]*)"/g,
    ),
  ].flatMap((match) => (match[1] ? [match[1]] : []));
}

describe("popup i18n", () => {
  const keys = Object.keys(messages.en) as MessageKey[];

  it("has complete non-empty Russian and English catalogues", () => {
    expect([...LOCALES].sort()).toEqual(["en", "ru"]);

    for (const locale of LOCALES) {
      expect(Object.keys(messages[locale]).sort()).toEqual([...keys].sort());
      for (const key of keys) {
        expect(
          messages[locale][key].trim().length,
          `${locale}.${key}`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it("keeps popup redesign keys in sync", () => {
    const redesignKeys: MessageKey[] = [
      "version",
      "sectionSidebar",
      "sectionHint",
      "hideDelayRangeError",
      "disabledCopy",
      "resetDefaults",
    ];

    for (const key of redesignKeys) {
      expect(keys).toContain(key);
      expect(translate("en", key)).toBeTruthy();
      expect(translate("ru", key)).toBeTruthy();
    }
  });

  it("has a translation for every referenced key", () => {
    const sources = [
      sourceFor("App.tsx"),
      sourceFor("main.tsx"),
      sourceFor("i18n.ts"),
      railEngineSource(),
    ].join("\n");
    const references = [
      ...sources.matchAll(/\bt\("([A-Za-z][A-Za-z0-9]*)"\)/g),
    ].flatMap((match) => (match[1] ? [match[1]] : []));
    references.push(...translateReferences(railEngineSource()));

    for (const key of references) expect(keys).toContain(key);
  });

  it("has no unused keys", () => {
    const appSource = sourceFor("App.tsx");
    const references = [
      ...appSource.matchAll(/\bt\("([A-Za-z][A-Za-z0-9]*)"\)/g),
    ].flatMap((match) => (match[1] ? [match[1]] : []));
    // keys consumed outside the popup (the rail hint label lives in the
    // content script) count as used when the engine translates them
    references.push(...translateReferences(railEngineSource()));

    for (const key of keys) expect(references, key).toContain(key);
  });

  it("translates each key in both locales", () => {
    for (const key of keys) {
      expect(translate("en", key)).toBe(messages.en[key]);
      expect(translate("ru", key)).toBe(messages.ru[key]);
    }
  });
});
