// Publish built release assets onto the GitHub Release for the pushed tag
// (this is the "Chrome job" in the release workflow: Chrome Web Store API
// publishing stays manual, the release asset is what CI owns).
// Idempotent by construction: `gh release view` finds an existing release
// (rerun) -> `gh release upload --clobber` replaces same-name assets;
// absent -> `gh release create --verify-tag` (the tag already exists,
// the workflow only runs on tag pushes) with the files attached.
// Uses the preinstalled gh CLI; GH_TOKEN comes from the workflow env
// (secrets.GITHUB_TOKEN) and is inherited by the child process, never
// passed as an argument or printed.
import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { PublishError, invokedDirectly } from "./publish-util.mjs";

const execFileAsync = promisify(execFile);

async function defaultExec(args) {
  const { stdout, stderr } = await execFileAsync("gh", args, {
    encoding: "utf8",
  });
  return { stdout: String(stdout), stderr: String(stderr) };
}

export async function publishGithubRelease({
  tag,
  files,
  exec = defaultExec,
  repo,
  log = (m) => console.log(m),
}) {
  if (!tag || !/^v\d+\.\d+\.\d+/.test(tag)) {
    throw new PublishError(
      `GitHub Release publish needs a version tag like v1.2.3, got "${tag ?? ""}"`,
    );
  }
  if (!Array.isArray(files) || files.length === 0) {
    throw new PublishError("no release assets to upload (empty file list)");
  }
  const repoArgs = repo ? ["--repo", repo] : [];
  let exists = true;
  try {
    await exec(["release", "view", tag, ...repoArgs]);
  } catch {
    exists = false;
  }
  if (exists) {
    log(
      `GitHub Release ${tag} already exists; uploading ${files.length} asset(s) with --clobber`,
    );
    await exec(["release", "upload", tag, ...files, "--clobber", ...repoArgs]);
  } else {
    log(
      `GitHub Release ${tag} absent; creating it with ${files.length} asset(s)`,
    );
    await exec([
      "release",
      "create",
      tag,
      "--title",
      tag,
      "--verify-tag",
      ...files,
      ...repoArgs,
    ]);
  }
  log(`GitHub Release ${tag} now carries ${files.length} asset(s)`);
}

async function main() {
  const args = process.argv.slice(2);
  const dirArg = args.find((a) => !a.startsWith("--")) ?? "release";
  const tagArg = args
    .find((a) => a.startsWith("--tag="))
    ?.slice("--tag=".length);
  const tag =
    tagArg ?? process.env.TAG_NAME ?? process.env.GITHUB_REF_NAME ?? "";
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const dir = resolve(root, dirArg);
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile()) continue;
    const full = resolve(dir, entry.name);
    const info = await stat(full);
    if (info.isFile()) files.push(full);
  }
  await publishGithubRelease({ tag, files });
}

if (invokedDirectly(import.meta.url)) {
  await main();
}
