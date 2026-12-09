import { describe, expect, it } from "vitest";

import { I18N_NAMESPACES, en } from "./en";
import { LOCALE_LOADERS, loadLocaleCatalog } from "./loaders";
import { LOCALE_METADATA, SUPPORTED_LOCALES } from "./locales";

const PLACEHOLDER_RE = /\{\{\s*([^},\s]+)(?:,[^}]*)?\s*\}\}/g;
const CLDR_PLURAL_VARIANT_RE = /^(.+)_(zero|one|two|few|many)$/;

function flattenLeafStrings(
  obj: Record<string, unknown>,
  prefix = "",
  out: Map<string, string> = new Map(),
): Map<string, string> {
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      out.set(fullKey, value);
    } else if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      flattenLeafStrings(value as Record<string, unknown>, fullKey, out);
    } else {
      throw new Error(`Invalid translation value at "${fullKey}": expected string or plain object`);
    }
  }
  return out;
}

function extractPlaceholders(template: string): string[] {
  const names = new Set<string>();
  for (const match of template.matchAll(PLACEHOLDER_RE)) {
    if (match[1]) names.add(match[1]);
  }
  return [...names].sort();
}

describe("i18n catalog parity", () => {
  it("registers metadata and loaders for every supported locale", () => {
    expect(LOCALE_METADATA.map((entry) => entry.code)).toEqual([...SUPPORTED_LOCALES]);

    const nonEnglish = SUPPORTED_LOCALES.filter((locale) => locale !== "en");
    expect(Object.keys(LOCALE_LOADERS).sort()).toEqual([...nonEnglish].sort());
  });

  it("canonical en catalog has 12 non-empty namespaces with non-empty string values", () => {
    expect(I18N_NAMESPACES).toHaveLength(12);
    for (const ns of I18N_NAMESPACES) {
      const leaves = flattenLeafStrings(en[ns] as Record<string, unknown>);
      expect(leaves.size, `en/${ns}.json must not be empty`).toBeGreaterThan(0);
      for (const [key, value] of leaves) {
        expect(value.trim().length, `en/${ns}.json:${key} must be non-empty`).toBeGreaterThan(0);
      }
    }
  });

  for (const locale of SUPPORTED_LOCALES.filter((code) => code !== "en")) {
    it(`${locale} matches en namespaces, keys (allowing CLDR plural variants), non-empty values, and {{var}} placeholders`, async () => {
      const catalog = await loadLocaleCatalog(locale);
      const catalogNamespaces = Object.keys(catalog).sort();
      expect(catalogNamespaces).toEqual([...I18N_NAMESPACES].sort());

      for (const ns of I18N_NAMESPACES) {
        const enLeaves = flattenLeafStrings(en[ns] as Record<string, unknown>);
        const localeLeaves = flattenLeafStrings(catalog[ns]);

        const missingKeys = [...enLeaves.keys()].filter((key) => !localeLeaves.has(key)).sort();
        expect(missingKeys, `${locale}/${ns}.json is missing keys from en/${ns}.json`).toEqual([]);

        const unexpectedExtraKeys: string[] = [];
        for (const [key, localeValue] of localeLeaves) {
          if (enLeaves.has(key)) continue;

          const pluralMatch = CLDR_PLURAL_VARIANT_RE.exec(key);
          const otherKey = pluralMatch ? `${pluralMatch[1]}_other` : null;
          const enOtherValue = otherKey ? enLeaves.get(otherKey) : undefined;

          if (!enOtherValue) {
            unexpectedExtraKeys.push(key);
            continue;
          }

          expect(
            localeValue.trim().length,
            `${locale}/${ns}.json:${key} must be a non-empty string`,
          ).toBeGreaterThan(0);

          expect(
            extractPlaceholders(localeValue),
            `${locale}/${ns}.json:${key} placeholders must match en ${otherKey}`,
          ).toEqual(extractPlaceholders(enOtherValue));
        }

        expect(
          unexpectedExtraKeys.sort(),
          `${locale}/${ns}.json has unexpected extra keys not in en/${ns}.json`,
        ).toEqual([]);

        for (const [key, enValue] of enLeaves) {
          const localeValue = localeLeaves.get(key) ?? "";
          expect(
            localeValue.trim().length,
            `${locale}/${ns}.json:${key} must be a non-empty string`,
          ).toBeGreaterThan(0);

          expect(
            extractPlaceholders(localeValue),
            `${locale}/${ns}.json:${key} placeholders must match en`,
          ).toEqual(extractPlaceholders(enValue));
        }
      }
    });
  }
});
