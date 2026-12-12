// Cross-process lock so parallel Vitest workers never run build/package scripts at the same time.
// The lock lives under node_modules/ (ignored), is taken with an atomic mkdir, and stale
// locks older than the timeout are stolen so a killed worker cannot wedge later runs.
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const STALE_MS = 180_000;
const POLL_MS = 25;

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function withRepoBuildLock<T>(repoRoot: string, fn: () => T): T {
  const lockDir = resolve(repoRoot, "node_modules", ".rel-build.lock");
  const deadline = Date.now() + STALE_MS;

  for (;;) {
    try {
      mkdirSync(lockDir);
      break;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") throw error;
      let stolen = false;
      try {
        const { mtimeMs } = statSync(lockDir);
        if (Date.now() - mtimeMs > STALE_MS) {
          rmSync(lockDir, { recursive: true, force: true });
          stolen = true;
        }
      } catch {
        stolen = true; // lock vanished between mkdir and stat; retry immediately
      }
      if (!stolen && Date.now() > deadline) {
        throw new Error(`Timed out waiting for build lock at ${lockDir}`);
      }
      sleepSync(POLL_MS);
    }
  }

  try {
    writeFileSync(resolve(lockDir, "owner.txt"), `${process.pid} ${new Date().toISOString()}\n`, "utf8");
    return fn();
  } finally {
    rmSync(lockDir, { recursive: true, force: true });
  }
}
