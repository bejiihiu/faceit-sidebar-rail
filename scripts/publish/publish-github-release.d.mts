// Type surface for publish-github-release.mjs (runtime stays plain .mjs).
import type { LogLike } from "./publish-util.d.mts";

export type ExecLike = (
  args: string[],
) => Promise<{ stdout: string; stderr: string }>;

export interface GithubReleaseDeps {
  tag: string;
  files: string[];
  exec?: ExecLike;
  repo?: string;
  log?: LogLike;
}

export function publishGithubRelease(deps: GithubReleaseDeps): Promise<void>;
