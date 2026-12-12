// Area D: popup i18n + _locales Chrome extension listing parity/format/schema/lengths.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  LOCALES,
  detectLocale,
  messages,
  translate,
  type Locale,
  type MessageKey,
} from "../src/popup/i18n";

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, "..");
const popupDir = resolve(repoRoot, "src", "popup");

function sourceFor(fileName: string): string {
  return readFileSync(resolve(popupDir, fileName), "utf8");
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const CHROME_MESSAGE_NAME = /^[A-Za-z0-9_@]+$/;
const CHROME_MESSAGE_FIELDS = new Set(["message", "description", "placeholders"]);

/** Chrome uses $$ for a literal dollar, $1..$9 for substitutions, $name$ for named placeholders. */
function invalidDollarUsage(message: string): string[] {
  const problems: string[] = [];
  for (let i = 0; i < message.length; i += 1) {
    if (message[i] !== "$") continue;
    const next = message[i + 1];
    if (next === "$") { i += 1; continue; } // escaped literal dollar
    if (next && /[1-9]/.test(next)) { i += 1; continue; } // $1..$9
    const named = /^\$([A-Za-z0-9_@]+)\$/.exec(message.slice(i));
    if (named?.[1]) { i += named[0].length - 1; continue; }
    problems.push(`invalid $ at index ${i}`);
  }
  return problems;
}

function namedPlaceholders(message: string): string[] {
  // strip $$ escaped literal dollars first
  const unescaped = message.replace(/\$\$/g, "");
  return [...unescaped.matchAll(/\$([A-Za-z0-9_@]+)\$/g)].flatMap((m) =>
    m[1] ? [m[1].toLowerCase()] : [],
  );
}

function declaredPlaceholderNames(entry: Record<string, unknown>): string[] {
  const placeholders = entry.placeholders;
  if (!isRecord(placeholders)) return [];
  return Object.keys(placeholders).map((k) => k.toLowerCase());
}

describe("popup i18n", () => {
  const keys = Object.keys(messages.en) as MessageKey[];

  it("has complete non-empty Russian and English catalogues with identical keysets", () => {
    expect([...LOCALES].sort()).toEqual(["en", "ru"]);

    for (const locale of LOCALES) {
      expect(Object.keys(messages[locale]).sort()).toEqual([...keys].sort());
      for (const key of keys) {
        expect(messages[locale][key].trim().length, `${locale}.${key}`).toBeGreaterThan(0);
        expect(messages[locale][key], `${locale}.${key}`).not.toMatch(/^\s*__MSG_/); // popup uses direct strings, not chrome __MSG__
      }
    }
  });

  it("has matching placeholders across en + ru; placeholders match declarations (Chrome) separately below", () => {
    function placeholdersIn(text: string): string[] {
      // popup messages currently use no placeholders; scan both $name$ + $1 forms to keep keysets aligned
      const named = namedPlaceholders(text);
      const numbered = [...text.matchAll(/(?<!\$)\$([1-9])(?!\$)/g)].flatMap((m) =>
        m[1] ? [`$${m[1]}`] : [],
      );
      return [...named, ...numbered].sort();
    }

    for (const key of keys) {
      expect(placeholdersIn(messages.en[key]), key).toEqual(
        placeholdersIn(messages.ru[key]),
      );
    }
  });

  it("has no invalid `$` usage in popup strings", () => {
    for (const locale of LOCALES) {
      for (const key of keys) {
        expect(invalidDollarUsage(messages[locale][key]), `${locale}.${key}`).toEqual([]);
      }
    }
  });

  it("has a translation for every referenced key; no unused keys; referenced + defined keys in sync", () => {
    const railEngine = readFileSync(
      resolve(repoRoot, "src", "content", "rail-engine.ts"),
      "utf8",
    );
    const sources = [sourceFor("App.tsx"), sourceFor("main.tsx"), sourceFor("i18n.ts"), railEngine].join("\n");
    const references = [
      ...sources.matchAll(/\bt\("([A-Za-z][A-Za-z0-9]*)"\)/g),
    ].flatMap((match) => (match[1] ? [match[1]] : []));
    const railReferences = [
      ...railEngine.matchAll(/\btranslate\([^;]*?"([A-Za-z][A-Za-z0-9]*)"/g),
    ].flatMap((match) => (match[1] ? [match[1]] : []));
    references.push(...railReferences);

    for (const key of references) expect(keys).toContain(key);

    const appSource = sourceFor("App.tsx");
    const appReferences = [
      ...appSource.matchAll(/\bt\("([A-Za-z][A-Za-z0-9]*)"\)/g),
    ].flatMap((match) => (match[1] ? [match[1]] : []));
    // keys consumed by the content-script hint count as used too
    appReferences.push(...railReferences);
    for (const key of keys) expect(appReferences, key).toContain(key);
  });

  it("translates each key in both locales; returns exactly the catalogue string", () => {
    for (const key of keys) {
      expect(translate("en", key)).toBe(messages.en[key]);
      expect(translate("ru", key)).toBe(messages.ru[key]);
    }
  });

  it("has no fallback for unknown keys or invalid locales; verified, not silently shimmed", () => {
    expect(translate("en", "nope" as MessageKey)).toBeUndefined();
    expect(translate("en", "" as MessageKey)).toBeUndefined();
    expect(() => translate("fr" as Locale, keys[0] ?? "title")).toThrow();
    expect(() => translate(undefined as unknown as Locale, keys[0] ?? "title")).toThrow();
  });

  it("detectLocale: en/en-US/ru/ru-RU/RU/fr/empty/undefined-string/ru_RU/en-GB + variants", () => {
    expect(detectLocale("en")).toBe("en");
    expect(detectLocale("en-US")).toBe("en");
    expect(detectLocale("en-GB")).toBe("en");
    expect(detectLocale("ru")).toBe("ru");
    expect(detectLocale("ru-RU")).toBe("ru");
    expect(detectLocale("RU")).toBe("ru");
    expect(detectLocale("ru_RU")).toBe("ru"); // startsWith("ru") after lowercasing
    expect(detectLocale("fr")).toBe("en");
    expect(detectLocale("")).toBe("en");
    expect(detectLocale("undefined")).toBe("en"); // string form
    // missing/odd embedding values must mean English, never a crash
    expect(detectLocale(undefined)).toBe("en");
    expect(detectLocale(null)).toBe("en");
    expect(detectLocale(42)).toBe("en");
    expect(detectLocale({})).toBe("en");
    expect(detectLocale("ru_RU.UTF-8")).toBe("ru");
    expect(detectLocale("ru-RU,ru;q=0.9")).toBe("ru");
    expect(detectLocale("en-US,en;q=0.9")).toBe("en");
  });
});

describe("Chrome _locales extension listing", () => {
  const sourceLocalesDir = resolve(repoRoot, "_locales");

  function localeMessages(locale: string): Record<string, unknown> {
    const value = readJson(resolve(sourceLocalesDir, locale, "messages.json"));
    expect(isRecord(value)).toBe(true);
    return isRecord(value) ? value : {};
  }

  it("has en + ru; complete keyset parity; no empty; schema fields valid; name + description length limits", () => {
    const en = localeMessages("en");
    const ru = localeMessages("ru");
    const extraLocales = LOCALES; // popup locales mirror listing locales
    expect([...extraLocales].sort()).toEqual(["en", "ru"]);

    const enKeys = Object.keys(en).sort();
    const ruKeys = Object.keys(ru).sort();
    expect(enKeys).toEqual(ruKeys);
    expect(enKeys).toContain("extensionName");
    expect(enKeys).toContain("extensionDescription");

    for (const [locale, catalogue] of [["en", en], ["ru", ru]] as const) {
      for (const [name, rawEntry] of Object.entries(catalogue)) {
        expect(CHROME_MESSAGE_NAME.test(name), `${locale}.${name}`).toBe(true);
        expect(name.startsWith("@@"), `${locale}.${name}`).toBe(false);
        expect(name.includes(":"), `${locale}.${name}`).toBe(false);
        expect(isRecord(rawEntry), `${locale}.${name}`).toBe(true);
        if (!isRecord(rawEntry)) continue;

        for (const field of Object.keys(rawEntry)) {
          expect(CHROME_MESSAGE_FIELDS.has(field), `${locale}.${name}.${field}`).toBe(true);
        }

        const message = rawEntry.message;
        expect(typeof message, `${locale}.${name}.message`).toBe("string");
        expect((message as string).trim().length, `${locale}.${name}.message`).toBeGreaterThan(0);
        expect(invalidDollarUsage(message as string), `${locale}.${name}.message`).toEqual([]);

        if (rawEntry.description !== undefined) {
          expect(typeof rawEntry.description).toBe("string");
          expect((rawEntry.description as string).trim().length).toBeGreaterThan(0);
        }

        // named placeholders referenced in message must be declared + shaped
        const referenced = namedPlaceholders(message as string);
        const declared = declaredPlaceholderNames(rawEntry);
        for (const placeholder of referenced) {
          expect(declared, `${locale}.${name}.$${placeholder}$`).toContain(placeholder);
        }
        if (isRecord(rawEntry.placeholders)) {
          for (const [placeholderName, placeholder] of Object.entries(rawEntry.placeholders)) {
            expect(CHROME_MESSAGE_NAME.test(placeholderName)).toBe(true);
            expect(isRecord(placeholder)).toBe(true);
            if (isRecord(placeholder)) {
              expect(typeof placeholder.content).toBe("string");
              if (placeholder.example !== undefined) expect(typeof placeholder.example).toBe("string");
              for (const field of Object.keys(placeholder)) {
                expect(["content", "example"].includes(field), `${locale}.${name}.${placeholderName}.${field}`).toBe(true);
              }
            }
          }
        }
      }
    }

    const name = (en.extensionName as { message?: unknown }).message;
    const description = (en.extensionDescription as { message?: unknown }).message;
    expect(typeof name).toBe("string");
    expect((name as string).length).toBeLessThanOrEqual(45); // Chrome Web Store name limit per contract
    expect(typeof description).toBe("string");
    expect((description as string).length).toBeLessThanOrEqual(132); // Chrome description max

    // Russian listing strings aren't over Chrome's limits either
    const ruName = (ru.extensionName as { message?: unknown }).message;
    const ruDescription = (ru.extensionDescription as { message?: unknown }).message;
    expect((ruName as string).length).toBeLessThanOrEqual(45);
    expect((ruDescription as string).length).toBeLessThanOrEqual(132);
  });

  it("matching placeholders across locales for every message", () => {
    const en = localeMessages("en");
    const ru = localeMessages("ru");

    for (const key of Object.keys(en)) {
      const enEntry = en[key];
      const ruEntry = ru[key];
      if (!isRecord(enEntry) || !isRecord(ruEntry)) throw new Error(`bad entries for ${key}`);
      const enMessage = typeof enEntry.message === "string" ? enEntry.message : "";
      const ruMessage = typeof ruEntry.message === "string" ? ruEntry.message : "";
      expect(namedPlaceholders(enMessage).sort(), key).toEqual(namedPlaceholders(ruMessage).sort());
      expect(declaredPlaceholderNames(enEntry).sort(), key).toEqual(declaredPlaceholderNames(ruEntry).sort());
      expect(invalidDollarUsage(enMessage), key).toEqual(invalidDollarUsage(ruMessage));
    }
  });
});

describe("hardcoded user-facing string scan in src/popup (report-only contract, verified)", () => {
  it("App renders copy through t(); no hardcoded English user-facing literals or attributes", () => {
    const app = sourceFor("App.tsx");

    for (const key of keysForHardcodedScan()) {
      const value = messages.en[key];
      expect(app, key).not.toContain(`>${value}<`);
      expect(app, key).not.toContain(`>${value}{`);
      expect(app, key).not.toContain(`>${value} `);
    }

    // attribute scan for hardcoded user-facing attributes
    for (const attr of ["aria-label", "title", "placeholder", "alt"]) {
      expect(app).not.toMatch(new RegExp(`${attr}="[^"]`));
    }
  });
});

function keysForHardcodedScan(): MessageKey[] {
  return Object.keys(messages.en) as MessageKey[];
}
