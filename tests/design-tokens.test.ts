import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, "..");
const tokens = readFileSync(
  resolve(repoRoot, "src", "styles", "tokens.css"),
  "utf8",
);
const popupCss = readFileSync(
  resolve(repoRoot, "src", "popup", "popup.css"),
  "utf8",
);

function token(name: string): string {
  const match = tokens.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`, "i"));
  const value = match?.[1];
  if (!value) throw new Error(`Missing hex token ${name}`);
  return value;
}

function luminance(hex: string): number {
  const value = hex.replace("#", "");
  const r = Number.parseInt(value.slice(0, 2), 16) / 255;
  const g = Number.parseInt(value.slice(2, 4), 16) / 255;
  const b = Number.parseInt(value.slice(4, 6), 16) / 255;
  const linear = (channel: number): number =>
    channel <= 0.03928
      ? channel / 12.92
      : Math.pow((channel + 0.055) / 1.055, 2.4);

  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: string, b: string): number {
  const lighter = Math.max(luminance(a), luminance(b));
  const darker = Math.min(luminance(a), luminance(b));
  return (lighter + 0.05) / (darker + 0.05);
}

const surface = token("--rail-surface");
const raised = token("--rail-surface-raised");
const hover = token("--rail-surface-hover");
const ink = token("--rail-text");
const muted = token("--rail-text-muted");
const inverse = token("--rail-text-inverse");
const accent = token("--rail-accent");
const accentHover = token("--rail-accent-hover");
const danger = token("--rail-danger");

describe("design tokens", () => {
  it("keeps WCAG AA text contrast on dark surfaces", () => {
    const checks = [
      ["ink on surface", contrast(ink, surface)],
      ["ink on raised", contrast(ink, raised)],
      ["ink on hover", contrast(ink, hover)],
      ["muted on surface", contrast(muted, surface)],
      ["muted on raised", contrast(muted, raised)],
      ["muted on hover", contrast(muted, hover)],
      ["accent on surface", contrast(accent, surface)],
      ["accent on raised", contrast(accent, raised)],
      ["inverse on accent", contrast(inverse, accent)],
      ["inverse on accent hover", contrast(inverse, accentHover)],
      ["danger on raised", contrast(danger, raised)],
    ] as const;

    for (const [name, ratio] of checks) {
      expect(ratio, name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps WCAG AA non-text contrast for accent and focus UI", () => {
    expect(contrast(accent, surface)).toBeGreaterThanOrEqual(3);
    expect(contrast(accent, raised)).toBeGreaterThanOrEqual(3);
    expect(contrast(accentHover, raised)).toBeGreaterThanOrEqual(3);
    expect(contrast(danger, raised)).toBeGreaterThanOrEqual(3);
    expect(contrast(muted, raised)).toBeGreaterThanOrEqual(3);
  });

  it("uses dark color scheme, reduced motion, explicit transitions, and no external fonts", () => {
    expect(popupCss).toContain("color-scheme: dark");
    expect(popupCss).toContain("prefers-reduced-motion: reduce");
    expect(popupCss).not.toMatch(/transition:\s*all/i);
    expect(popupCss).not.toMatch(/@import\s+url\(/i);
    expect(tokens).not.toMatch(/@import\s+url\(/i);
    expect(tokens).toContain("--rail-font");
    expect(tokens).toContain("--rail-font-mono");
    expect(tokens).not.toMatch(/https?:\/\//i);
  });

  it("stacks setting rows under 300px and the header under 260px", () => {
    const narrowStart = popupCss.indexOf("@media (max-width: 299px)");
    const headerStart = popupCss.indexOf("@media (max-width: 260px)");
    expect(narrowStart).toBeGreaterThan(-1);
    expect(headerStart).toBeGreaterThan(narrowStart);

    // string presence in the media blocks only; layout itself is covered by screenshots
    const narrow = popupCss.slice(narrowStart, headerStart);
    expect(narrow).toContain(".setting-row");
    expect(narrow).toContain("flex-direction: column");
    expect(narrow).toContain(".setting-copy");
    expect(narrow).toContain("width: 100%");
    expect(narrow).toContain(".setting-description");
    expect(narrow).toContain("overflow-wrap: normal");
    expect(narrow).toContain("word-break: normal");

    const header = popupCss.slice(headerStart);
    expect(header).toContain(".app-header");
    expect(header).toContain(".app-header-copy");
    expect(header).toContain(".app-subtitle");
    expect(header).toContain("white-space: normal");
  });

  it("keeps decorative overlays from swallowing clicks meant for the hidden input", () => {
    // jsdom cannot hit-test, so this pins the CSS contract instead: the
    // switch track/thumb are pure paint sitting on top of the input, and
    // the segmented label text sits on top of its radio. If any of them
    // takes pointer events again, the visible control becomes a dead zone
    // and only the invisible strips around it stay clickable.
    expect(popupCss).toMatch(
      /\.switch-track\s*\{[^}]*pointer-events:\s*none/,
    );
    expect(popupCss).toMatch(
      /\.switch-thumb\s*\{[^}]*pointer-events:\s*none/,
    );
    expect(popupCss).toMatch(
      /\.segmented-text\s*\{[^}]*pointer-events:\s*none/,
    );
    expect(popupCss).toMatch(
      /\.switch\s*\{[^}]*position:\s*relative/,
    );
    expect(popupCss).toMatch(
      /\.switch-input\s*\{[^}]*position:\s*absolute[^}]*inset:\s*0/,
    );
    expect(popupCss).toMatch(
      /\.segmented-input\s*\{[^}]*position:\s*absolute[^}]*inset:\s*0/,
    );
  });

  it("provides focus-visible, hover, active, disabled, truncation, and readable disabled styles", () => {
    expect(popupCss).toContain(":focus-visible");
    expect(popupCss).toContain(":hover");
    expect(popupCss).toContain(":active");
    expect(popupCss).toContain(":disabled");
    expect(popupCss).toContain(".truncate");
    expect(popupCss).toContain(".disabled-note");
    expect(popupCss).toContain(".number-input:disabled");
    expect(popupCss).toContain(".switch-input:disabled");
  });
});
