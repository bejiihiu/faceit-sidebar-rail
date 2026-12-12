// Structural assertions on .github/workflows/release.yml: tag-only trigger,
// gate-before-publish job graph, per-job needs, secret names by reference
// only (never values), and the CRX key handling rules. Line/text based on
// purpose: the repo has no YAML dependency and adding one for CI config
// would be heavier than the contract it checks.
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { findSecretShapes } from "./rel-zip";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workflowPath = resolve(repoRoot, ".github", "workflows", "release.yml");
const workflow = readFileSync(workflowPath, "utf8");

const REQUIRED_SECRET_NAMES = [
  "AMO_JWT_ISSUER",
  "AMO_JWT_SECRET",
  "EDGE_CLIENT_ID",
  "EDGE_CLIENT_SECRET",
  "EDGE_TENANT_ID",
  "EDGE_EXTENSION_ID",
  "CRX_PRIVATE_PEM",
] as const;

function jobSection(jobId: string): string {
  const marker = `\n  ${jobId}:\n`;
  const start = workflow.indexOf(marker);
  expect(start, `job ${jobId} exists`).toBeGreaterThanOrEqual(0);
  const rest = workflow.slice(start + marker.length);
  const next = rest.search(/\n  [a-z][\w-]*:\n/);
  return next === -1 ? rest : rest.slice(0, next);
}

function indexOfOrFail(haystack: string, needle: string): number {
  const index = haystack.indexOf(needle);
  expect(index, `contains ${needle}`).toBeGreaterThanOrEqual(0);
  return index;
}

describe("release workflow trigger + concurrency", () => {
  it("runs only on v* tag pushes, never on branch pushes", () => {
    expect(workflow).toContain("tags:");
    expect(workflow).toMatch(/-\s*['"]v\*['"]/);
    expect(workflow).not.toMatch(/^\s*branches:/m);
    expect(workflow).not.toMatch(/^\s*branches-ignore:/m);
  });

  it("serializes per tag without cancel-in-progress", () => {
    const concurrency = workflow.slice(
      indexOfOrFail(workflow, "concurrency:"),
      indexOfOrFail(workflow, "jobs:"),
    );
    expect(concurrency).toContain("github.ref_name");
    expect(concurrency).toContain("cancel-in-progress: false");
  });

  it("defaults to read-only token; only release + manifest jobs get contents: write", () => {
    expect(workflow).toContain("contents: read");
    expect(jobSection("chrome")).toContain("contents: write");
    expect(jobSection("manifests")).toContain("contents: write");
    expect(jobSection("gate")).not.toContain("contents: write");
    expect(jobSection("firefox")).not.toContain("contents: write");
    expect(jobSection("edge")).not.toContain("contents: write");
  });
});

describe("gate job", () => {
  const gate = jobSection("gate");

  it("checks out the tag with full history and sets up Node 24", () => {
    expect(gate).toContain("actions/checkout@v7");
    expect(gate).toContain("fetch-depth: 0");
    expect(gate).toContain("actions/setup-node@v7");
    expect(gate).toContain("node-version: 24");
  });

  it("verifies tag == package version before install, then ci/typecheck/lint/test in order", () => {
    const verify = indexOfOrFail(gate, "verify-tag.mjs");
    const ci = indexOfOrFail(gate, "npm ci");
    const typecheck = indexOfOrFail(gate, "npm run typecheck");
    const lint = indexOfOrFail(gate, "npm run lint");
    const test = indexOfOrFail(gate, "npm test");
    expect(verify).toBeLessThan(ci);
    expect(ci).toBeLessThan(typecheck);
    expect(typecheck).toBeLessThan(lint);
    expect(lint).toBeLessThan(test);
  });

  it("packages every store target explicitly; chrome-selfhosted only with the CRX key secret", () => {
    for (const script of [
      "package:edge",
      "package:chrome",
      "package:firefox",
      "package:firefox-selfhosted",
    ]) {
      expect(gate).toContain(`npm run ${script}`);
    }
    expect(gate).not.toContain("npm run package:all");
    // the CRX step is gated on the secret and writes the key from env, never a literal
    const crxStep = gate.slice(
      indexOfOrFail(gate, "package:chrome-selfhosted") - 600,
      indexOfOrFail(gate, "package:chrome-selfhosted") + 200,
    );
    expect(crxStep).toContain("CRX_PRIVATE_PEM");
    expect(gate).toContain("secrets.CRX_PRIVATE_PEM");
    expect(gate).toContain("release/keys/crx-private.pem");
  });

  it("deletes the CRX key before upload and excludes release/keys from the artifact", () => {
    expect(gate).toContain("rm -rf release/keys");
    expect(gate.indexOf("rm -rf release/keys")).toBeLessThan(
      indexOfOrFail(gate, "upload-artifact@v7"),
    );
    expect(gate).toContain("!release/keys/");
    expect(gate).toContain("if-no-files-found: error");
  });
});

describe("publish job graph (independent, gate-only)", () => {
  for (const jobId of ["chrome", "firefox", "edge", "manifests"]) {
    it(`${jobId} needs only the gate and runs only when the gate succeeded`, () => {
      const section = jobSection(jobId);
      expect(section).toContain("needs: [gate]");
      expect(section).toContain("needs.gate.result == 'success'");
      expect(section).toContain("actions/download-artifact@v8");
    });
  }

  it("no publish job needs another publish job (one store failing cannot cancel the rest)", () => {
    for (const jobId of ["chrome", "firefox", "edge", "manifests"]) {
      const needsLine =
        jobSection(jobId)
          .split("\n")
          .find((line) => line.includes("needs:")) ?? "";
      expect(needsLine).toBe("    needs: [gate]");
    }
  });

  it("each publish job calls its publish script; no packaging happens outside the gate", () => {
    expect(jobSection("chrome")).toContain("publish-github-release.mjs");
    expect(jobSection("firefox")).toContain("publish-firefox.mjs");
    expect(jobSection("edge")).toContain("publish-edge.mjs");
    for (const jobId of ["chrome", "firefox", "edge", "manifests"]) {
      expect(jobSection(jobId), jobId).not.toMatch(/npm run package/);
    }
  });

  it("manifests job regenerates updates, commits only-if-changed to main with [skip ci], and warns without the CRX", () => {
    const manifests = jobSection("manifests");
    expect(manifests).toContain("generate-updates.mjs --channel firefox");
    expect(manifests).toContain("generate-updates.mjs --channel chrome");
    expect(manifests).toContain("[skip ci]");
    expect(manifests).toContain("HEAD:main");
    expect(manifests).toContain("::warning::");
    expect(manifests).toContain("git diff --cached --quiet");
  });
});

describe("secret references", () => {
  it("references every required secret by name via GitHub Secrets", () => {
    for (const name of REQUIRED_SECRET_NAMES) {
      expect(workflow, name).toContain(
        `\${{ secrets.${name} }}`.replace("\\", ""),
      );
    }
  });

  it("contains no hardcoded credential-shaped values", () => {
    expect(findSecretShapes(workflow)).toEqual([]);
    expect(workflow).not.toMatch(/ghp_[A-Za-z0-9]{20,}|github_pat_/);
    expect(workflow).not.toMatch(/-----BEGIN [A-Z ]*PRIVATE KEY-----/);
    expect(workflow).not.toMatch(/AMO_JWT_(ISSUER|SECRET):\s*["'][^$]/);
    expect(workflow).not.toMatch(/EDGE_CLIENT_SECRET:\s*["'][^$]/);
  });

  it("never echoes the CRX key material into logs (no cat/echo of the pem)", () => {
    expect(workflow).not.toMatch(/cat\s+release\/keys\/crx-private\.pem/);
  });
});

describe("docs/automation.md", () => {
  const automationPath = resolve(repoRoot, "docs", "automation.md");

  it("exists and inventories every secret name plus gh secret set instructions", () => {
    expect(existsSync(automationPath)).toBe(true);
    const doc = readFileSync(automationPath, "utf8");
    for (const name of REQUIRED_SECRET_NAMES) {
      expect(doc, name).toContain(name);
    }
    expect(doc).toContain("gh secret set");
    expect(doc).toContain("crx-private.pem");
  });
});
