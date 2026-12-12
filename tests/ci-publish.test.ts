// CI publish scripts: AMO JWT + upload/poll/submit flow, Edge draft
// upload/publish flow, GitHub Release clobber flow, shared poll/poll-error
// helpers. Everything network-shaped is injected (fetch/exec/sleep/now),
// so these run fully offline against the documented request shapes.
import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { publishEdge } from "../scripts/publish/publish-edge.mjs";
import {
  createAmoJwt,
  publishFirefox,
} from "../scripts/publish/publish-firefox.mjs";
import { publishGithubRelease } from "../scripts/publish/publish-github-release.mjs";
import {
  assertTagMatchesVersion,
  operationIdFromLocation,
  pollOperation,
  requireEnv,
} from "../scripts/publish/publish-util.mjs";
import type {
  FetchLike,
  FetchResponseLike,
} from "../scripts/publish/publish-util.mjs";

const GUID = "175496cb-4f8b-4a8d-8318-2d53d777ebc6";
const GECKO_ID = "faceit-sidebar-rail@bejiihiu.github.io";

interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): FetchResponseLike {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const lower = new Map(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name: string) => lower.get(name.toLowerCase()) ?? null },
    text: () => Promise.resolve(text),
  };
}

function headerValue(call: RecordedCall, name: string): string | undefined {
  const key = Object.keys(call.headers).find(
    (k) => k.toLowerCase() === name.toLowerCase(),
  );
  return key ? call.headers[key] : undefined;
}

function makeSleep() {
  const delays: number[] = [];
  let now = 0;
  const sleep = (ms: number): Promise<void> => {
    delays.push(ms);
    now += ms;
    return Promise.resolve();
  };
  return { delays, sleep, nowMs: () => now };
}

function decodeSegment(token: string, index: number): Record<string, unknown> {
  const segment = token.split(".")[index] ?? "";
  return JSON.parse(
    Buffer.from(segment, "base64url").toString("utf8"),
  ) as Record<string, unknown>;
}

describe("AMO JWT (HS256, iss/exp per Mozilla auth docs)", () => {
  it("header alg is HS256 and payload carries iss, iat, exp within five minutes, jti", () => {
    const token = createAmoJwt({
      issuer: "user:12345:67",
      signingKey: "test-secret-value",
      nowSeconds: 1_700_000_000,
      jti: "nonce-1",
    });
    const header = decodeSegment(token, 0);
    const payload = decodeSegment(token, 1);
    expect(header).toEqual({ alg: "HS256", typ: "JWT" });
    expect(payload.iss).toBe("user:12345:67");
    expect(payload.iat).toBe(1_700_000_000);
    expect(payload.exp).toBe(1_700_000_060);
    expect(payload.jti).toBe("nonce-1");
  });

  it("signature verifies with HMAC-SHA256 under the secret and not under a wrong one", () => {
    const token = createAmoJwt({
      issuer: "user:1:1",
      signingKey: "right-secret",
      nowSeconds: 100,
      jti: "x",
    });
    const [head, body, signature] = token.split(".");
    const expected = createHmac("sha256", "right-secret")
      .update(`${head}.${body}`)
      .digest("base64url");
    const wrong = createHmac("sha256", "wrong-secret")
      .update(`${head}.${body}`)
      .digest("base64url");
    expect(signature).toBe(expected);
    expect(signature).not.toBe(wrong);
  });

  it("rejects empty issuer or secret", () => {
    expect(() => createAmoJwt({ issuer: "", signingKey: "s" })).toThrow(/iss/i);
    expect(() => createAmoJwt({ issuer: "user:1:1", signingKey: "" })).toThrow(
      /secret/i,
    );
  });
});

describe("Firefox publish flow (upload -> poll validation -> version create)", () => {
  const amoEnv = {
    AMO_JWT_ISSUER: "user:12345:67",
    AMO_JWT_SECRET: "amo-test-secret",
  };

  it("uploads multipart field `upload` + channel=listed, polls processed, then creates the version", async () => {
    const calls: RecordedCall[] = [];
    const pollStates = [
      { uuid: "upl-1", processed: false, valid: false, submitted: false },
      {
        uuid: "upl-1",
        processed: true,
        valid: true,
        submitted: false,
        version: "1.3.0",
      },
    ];
    let pollIndex = 0;
    const fetchFn: FetchLike = (url, init) => {
      const method = init?.method ?? "GET";
      calls.push({
        url,
        method,
        headers: init?.headers ?? {},
        body: init?.body,
      });
      if (url.endsWith("/addons/upload/") && method === "POST") {
        return Promise.resolve(
          fakeResponse(201, { uuid: "upl-1", processed: false, valid: false }),
        );
      }
      if (url.endsWith("/addons/upload/upl-1/")) {
        const state =
          pollStates[Math.min(pollIndex, pollStates.length - 1)] ??
          pollStates[0];
        pollIndex += 1;
        return Promise.resolve(fakeResponse(200, state));
      }
      if (
        url.includes(`/addons/addon/${encodeURIComponent(GECKO_ID)}/versions/`)
      ) {
        return Promise.resolve(
          fakeResponse(201, {
            id: 42,
            version: "1.3.0",
            file: { status: "unreviewed" },
          }),
        );
      }
      return Promise.resolve(fakeResponse(404, { detail: "unexpected url" }));
    };
    const clock = makeSleep();
    const logs: string[] = [];
    const result = await publishFirefox({
      env: amoEnv,
      fetchFn,
      fileBytes: Buffer.from("fake-xpi-bytes"),
      fileName: "faceit-sidebar-rail-1.3.0-firefox.zip",
      sleep: clock.sleep,
      nowMs: clock.nowMs,
      log: (m) => logs.push(m),
      pollTimeoutMs: 60_000,
      pollIntervalMs: 100,
      maxPollIntervalMs: 1_000,
    });
    expect(result.uploadUuid).toBe("upl-1");
    expect(result.version).toBe("1.3.0");

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "POST https://addons.mozilla.org/api/v5/addons/upload/",
      "GET https://addons.mozilla.org/api/v5/addons/upload/upl-1/",
      "GET https://addons.mozilla.org/api/v5/addons/upload/upl-1/",
      `POST https://addons.mozilla.org/api/v5/addons/addon/${encodeURIComponent(GECKO_ID)}/versions/`,
    ]);
    const uploadCall = calls[0];
    expect(uploadCall).toBeDefined();
    expect(headerValue(uploadCall as RecordedCall, "Authorization")).toMatch(
      /^JWT /,
    );
    const form = (uploadCall as RecordedCall).body as FormData;
    expect(form).toBeInstanceOf(FormData);
    const uploaded = form.get("upload") as Blob;
    expect(uploaded).toBeInstanceOf(Blob);
    expect(await uploaded.text()).toBe("fake-xpi-bytes");
    expect(form.get("channel")).toBe("listed");

    const versionCall = calls[3];
    expect(JSON.parse(String((versionCall as RecordedCall).body))).toEqual({
      upload: "upl-1",
    });
    // one not-processed poll -> exactly one backoff sleep before the terminal poll
    expect(clock.delays).toEqual([100]);
    expect(logs.join("\n")).toContain("unreviewed");
  });

  it("fails loudly on validation errors and never creates a version", async () => {
    const calls: string[] = [];
    const fetchFn: FetchLike = (url, init) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/addons/upload/"))
        return Promise.resolve(fakeResponse(201, { uuid: "upl-9" }));
      if (url.endsWith("/addons/upload/upl-9/")) {
        return Promise.resolve(
          fakeResponse(200, {
            uuid: "upl-9",
            processed: true,
            valid: false,
            validation: {
              messages: [{ type: "error", message: "manifest is busted" }],
            },
          }),
        );
      }
      return Promise.resolve(
        fakeResponse(500, { detail: "should not be reached" }),
      );
    };
    const clock = makeSleep();
    await expect(
      publishFirefox({
        env: amoEnv,
        fetchFn,
        fileBytes: Buffer.from("x"),
        sleep: clock.sleep,
        nowMs: clock.nowMs,
      }),
    ).rejects.toThrow(/manifest is busted/);
    expect(calls.some((c) => c.includes("/versions/"))).toBe(false);
  });

  it("treats a 409 version-exists at version create as a clear rerun failure", async () => {
    const fetchFn: FetchLike = (url, init) => {
      if (url.endsWith("/addons/upload/"))
        return Promise.resolve(fakeResponse(201, { uuid: "upl-2" }));
      if (url.endsWith("/addons/upload/upl-2/")) {
        return Promise.resolve(
          fakeResponse(200, {
            uuid: "upl-2",
            processed: true,
            valid: true,
            version: "1.3.0",
          }),
        );
      }
      if (url.includes("/versions/") && init?.method === "POST") {
        return Promise.resolve(
          fakeResponse(409, { detail: "Version already exists." }),
        );
      }
      return Promise.resolve(fakeResponse(500, { detail: "unexpected" }));
    };
    const clock = makeSleep();
    await expect(
      publishFirefox({
        env: amoEnv,
        fetchFn,
        fileBytes: Buffer.from("x"),
        sleep: clock.sleep,
        nowMs: clock.nowMs,
      }),
    ).rejects.toThrow(/already exists/i);
  });

  it("falls back to PUT create-or-edit when the add-on does not exist yet (404 on versions)", async () => {
    const calls: RecordedCall[] = [];
    const fetchFn: FetchLike = (url, init) => {
      const method = init?.method ?? "GET";
      calls.push({
        url,
        method,
        headers: init?.headers ?? {},
        body: init?.body,
      });
      if (url.endsWith("/addons/upload/"))
        return Promise.resolve(fakeResponse(201, { uuid: "upl-3" }));
      if (url.endsWith("/addons/upload/upl-3/")) {
        return Promise.resolve(
          fakeResponse(200, {
            uuid: "upl-3",
            processed: true,
            valid: true,
            version: "1.3.0",
          }),
        );
      }
      if (url.includes("/versions/"))
        return Promise.resolve(fakeResponse(404, { detail: "not found" }));
      if (method === "PUT")
        return Promise.resolve(
          fakeResponse(201, { version: { version: "1.3.0" } }),
        );
      return Promise.resolve(fakeResponse(500, { detail: "unexpected" }));
    };
    const clock = makeSleep();
    const result = await publishFirefox({
      env: amoEnv,
      fetchFn,
      fileBytes: Buffer.from("x"),
      sleep: clock.sleep,
      nowMs: clock.nowMs,
    });
    expect(result.version).toBe("1.3.0");
    const putCall = calls.find((c) => c.method === "PUT");
    expect(putCall).toBeDefined();
    expect(JSON.parse(String((putCall as RecordedCall).body))).toEqual({
      version: { upload: "upl-3", channel: "listed" },
    });
  });

  it("fails by name when AMO secrets are missing and makes no requests", async () => {
    let called = false;
    const fetchFn: FetchLike = () => {
      called = true;
      return Promise.resolve(fakeResponse(200, {}));
    };
    await expect(
      publishFirefox({ env: {}, fetchFn, fileBytes: Buffer.from("x") }),
    ).rejects.toThrow(/AMO_JWT_ISSUER/);
    await expect(
      publishFirefox({
        env: { AMO_JWT_ISSUER: "user:1:1" },
        fetchFn,
        fileBytes: Buffer.from("x"),
      }),
    ).rejects.toThrow(/AMO_JWT_SECRET/);
    expect(called).toBe(false);
  });
});

describe("Edge publish flow (draft package upload -> publish -> poll)", () => {
  const edgeEnv = {
    EDGE_CLIENT_ID: "edge-client-123",
    EDGE_CLIENT_SECRET: "edge-api-key-value",
    EDGE_EXTENSION_ID: GUID,
  };

  function sequenceFetch(
    calls: RecordedCall[],
    overrides: { uploadStatus?: string; publishStatus?: string } = {},
  ): FetchLike {
    let uploadPolls = 0;
    return (url, init) => {
      const method = init?.method ?? "GET";
      calls.push({
        url,
        method,
        headers: init?.headers ?? {},
        body: init?.body,
      });
      if (url.endsWith("/submissions/draft/package")) {
        return Promise.resolve(
          fakeResponse(202, "", {
            Location: `https://api.addons.microsoftedge.microsoft.com/v1/products/${GUID}/submissions/draft/package/operations/op-upload-1`,
          }),
        );
      }
      if (url.includes("/submissions/draft/package/operations/")) {
        uploadPolls += 1;
        const status =
          overrides.uploadStatus ??
          (uploadPolls === 1 ? "InProgress" : "Succeeded");
        return Promise.resolve(
          fakeResponse(
            200,
            status === "Failed"
              ? {
                  id: "op-upload-1",
                  status,
                  errorCode: "BadPackage",
                  errors: ["zip is bad"],
                }
              : { id: "op-upload-1", status },
          ),
        );
      }
      if (url.endsWith(`/products/${GUID}/submissions`)) {
        return Promise.resolve(
          fakeResponse(202, "", {
            Location: `https://api.addons.microsoftedge.microsoft.com/v1/products/${GUID}/submissions/operations/op-publish-1`,
          }),
        );
      }
      if (url.includes("/submissions/operations/")) {
        return Promise.resolve(
          fakeResponse(200, {
            id: "op-publish-1",
            status: overrides.publishStatus ?? "Succeeded",
            message: "created submission",
          }),
        );
      }
      return Promise.resolve(fakeResponse(404, { detail: "unexpected url" }));
    };
  }

  it("ApiKey mode: raw zip upload, poll upload op, publish with notes, poll publish op", async () => {
    const calls: RecordedCall[] = [];
    const zip = Buffer.from("fake-edge-zip");
    const clock = makeSleep();
    const result = await publishEdge({
      env: edgeEnv,
      fetchFn: sequenceFetch(calls),
      zipBytes: zip,
      sleep: clock.sleep,
      nowMs: clock.nowMs,
      pollTimeoutMs: 60_000,
      pollIntervalMs: 100,
      maxPollIntervalMs: 1_000,
    });
    expect(result.uploadOperationId).toBe("op-upload-1");
    expect(result.publishOperationId).toBe("op-publish-1");
    expect(
      calls.map(
        (c) =>
          `${c.method} ${c.url.replace("https://api.addons.microsoftedge.microsoft.com", "")}`,
      ),
    ).toEqual([
      `POST /v1/products/${GUID}/submissions/draft/package`,
      `GET /v1/products/${GUID}/submissions/draft/package/operations/op-upload-1`,
      `GET /v1/products/${GUID}/submissions/draft/package/operations/op-upload-1`,
      `POST /v1/products/${GUID}/submissions`,
      `GET /v1/products/${GUID}/submissions/operations/op-publish-1`,
    ]);
    const uploadCall = calls[0] as RecordedCall;
    expect(headerValue(uploadCall, "Authorization")).toBe(
      "ApiKey edge-api-key-value",
    );
    expect(headerValue(uploadCall, "X-ClientID")).toBe("edge-client-123");
    expect(headerValue(uploadCall, "Content-Type")).toBe("application/zip");
    expect(uploadCall.body).toBe(zip);
    expect(uploadCall.url).not.toContain("edge-api-key-value");
    const publishCall = calls[3] as RecordedCall;
    expect(headerValue(publishCall, "Authorization")).toBe(
      "ApiKey edge-api-key-value",
    );
    expect(
      (JSON.parse(String(publishCall.body)) as Record<string, unknown>).notes,
    ).toContain("Automated");
    expect(clock.delays).toEqual([100]);
  });

  it("legacy token mode (tenant set): client-credentials POST shapes the grant, then Bearer headers", async () => {
    const calls: RecordedCall[] = [];
    const base = sequenceFetch(calls);
    const fetchFn: FetchLike = (url, init) => {
      if (url.includes("login.microsoftonline.com")) {
        calls.push({
          url,
          method: init?.method ?? "GET",
          headers: init?.headers ?? {},
          body: init?.body,
        });
        return Promise.resolve(
          fakeResponse(200, {
            token_type: "Bearer",
            expires_in: 3599,
            access_token: "tok-abc-123",
          }),
        );
      }
      return base(url, init);
    };
    const clock = makeSleep();
    await publishEdge({
      env: {
        ...edgeEnv,
        EDGE_TENANT_ID: "11111111-2222-3333-4444-555555555555",
      },
      fetchFn,
      zipBytes: Buffer.from("z"),
      sleep: clock.sleep,
      nowMs: clock.nowMs,
    });
    const tokenCall = calls[0] as RecordedCall;
    expect(tokenCall.url).toBe(
      "https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555/oauth2/v2.0/token",
    );
    expect(tokenCall.method).toBe("POST");
    expect(headerValue(tokenCall, "Content-Type")).toBe(
      "application/x-www-form-urlencoded",
    );
    const form = new URLSearchParams(String(tokenCall.body));
    expect(form.get("grant_type")).toBe("client_credentials");
    expect(form.get("scope")).toBe(
      "https://api.addons.microsoftedge.microsoft.com/.default",
    );
    expect(form.get("client_id")).toBe("edge-client-123");
    expect(form.get("client_secret")).toBe("edge-api-key-value");
    expect(tokenCall.url).not.toContain("edge-api-key-value");
    const uploadCall = calls[1] as RecordedCall;
    expect(headerValue(uploadCall, "Authorization")).toBe("Bearer tok-abc-123");
  });

  it("fails loudly when the upload operation reports Failed, and never publishes", async () => {
    const calls: RecordedCall[] = [];
    const clock = makeSleep();
    await expect(
      publishEdge({
        env: edgeEnv,
        fetchFn: sequenceFetch(calls, { uploadStatus: "Failed" }),
        zipBytes: Buffer.from("z"),
        sleep: clock.sleep,
        nowMs: clock.nowMs,
      }),
    ).rejects.toThrow(/BadPackage/);
    expect(
      calls.some(
        (c) =>
          c.method === "POST" &&
          c.url.endsWith(`/products/${GUID}/submissions`),
      ),
    ).toBe(false);
  });

  it("times out (bounded) while an operation stays InProgress", async () => {
    const calls: RecordedCall[] = [];
    const clock = makeSleep();
    const fetchFn: FetchLike = (url, init) => {
      calls.push({
        url,
        method: init?.method ?? "GET",
        headers: init?.headers ?? {},
        body: init?.body,
      });
      if (url.endsWith("/submissions/draft/package")) {
        return Promise.resolve(
          fakeResponse(202, "", { Location: "https://x/op-1" }),
        );
      }
      return Promise.resolve(
        fakeResponse(200, { id: "op-1", status: "InProgress" }),
      );
    };
    await expect(
      publishEdge({
        env: edgeEnv,
        fetchFn,
        zipBytes: Buffer.from("z"),
        sleep: clock.sleep,
        nowMs: clock.nowMs,
        pollTimeoutMs: 250,
        pollIntervalMs: 100,
        maxPollIntervalMs: 100,
      }),
    ).rejects.toThrow(/timed out/i);
  });

  it("fails by name on missing Edge config; rejects a non-GUID extension id", async () => {
    let called = false;
    const fetchFn: FetchLike = () => {
      called = true;
      return Promise.resolve(fakeResponse(200, {}));
    };
    await expect(
      publishEdge({ env: {}, fetchFn, zipBytes: Buffer.from("z") }),
    ).rejects.toThrow(/EDGE_CLIENT_ID/);
    await expect(
      publishEdge({
        env: { EDGE_CLIENT_ID: "a", EDGE_CLIENT_SECRET: "b" },
        fetchFn,
        zipBytes: Buffer.from("z"),
      }),
    ).rejects.toThrow(/EDGE_EXTENSION_ID/);
    await expect(
      publishEdge({
        env: {
          EDGE_CLIENT_ID: "a",
          EDGE_CLIENT_SECRET: "b",
          EDGE_EXTENSION_ID: "not-a-guid",
        },
        fetchFn,
        zipBytes: Buffer.from("z"),
      }),
    ).rejects.toThrow(/GUID/);
    expect(called).toBe(false);
  });
});

describe("GitHub Release publish (create-if-absent + clobber upload)", () => {
  it("existing release: uploads with --clobber and never creates", async () => {
    const seen: string[][] = [];
    const exec = (
      args: string[],
    ): Promise<{ stdout: string; stderr: string }> => {
      seen.push(args);
      return Promise.resolve({ stdout: "", stderr: "" });
    };
    await publishGithubRelease({
      tag: "v1.3.0",
      files: ["release/a.zip", "release/b.xpi"],
      exec,
    });
    expect(seen).toEqual([
      ["release", "view", "v1.3.0"],
      [
        "release",
        "upload",
        "v1.3.0",
        "release/a.zip",
        "release/b.xpi",
        "--clobber",
      ],
    ]);
  });

  it("absent release: creates at the existing tag with files attached", async () => {
    const seen: string[][] = [];
    const exec = (
      args: string[],
    ): Promise<{ stdout: string; stderr: string }> => {
      seen.push(args);
      if (args[1] === "view") return Promise.reject(new Error("not found"));
      return Promise.resolve({ stdout: "", stderr: "" });
    };
    await publishGithubRelease({
      tag: "v1.3.0",
      files: ["release/a.zip"],
      exec,
    });
    expect(seen[1]).toEqual([
      "release",
      "create",
      "v1.3.0",
      "--title",
      "v1.3.0",
      "--verify-tag",
      "release/a.zip",
    ]);
  });

  it("rejects empty file lists and non-version tags before calling gh", async () => {
    let called = false;
    const exec = (): Promise<{ stdout: string; stderr: string }> => {
      called = true;
      return Promise.resolve({ stdout: "", stderr: "" });
    };
    await expect(
      publishGithubRelease({ tag: "v1.3.0", files: [], exec }),
    ).rejects.toThrow(/no release assets/);
    await expect(
      publishGithubRelease({ tag: "release-1", files: ["x.zip"], exec }),
    ).rejects.toThrow(/tag/);
    expect(called).toBe(false);
  });
});

describe("shared publish helpers", () => {
  it("tag must equal v<package version> exactly", () => {
    expect(() => assertTagMatchesVersion("v1.2.0", "1.2.0")).not.toThrow();
    expect(() => assertTagMatchesVersion("v1.2.1", "1.2.0")).toThrow(
      /v1\.2\.0/,
    );
    expect(() => assertTagMatchesVersion("1.2.0", "1.2.0")).toThrow(/v1\.2\.0/);
  });

  it("requireEnv names every missing variable and trims values", () => {
    expect(requireEnv({ A: " x " }, ["A"])).toEqual({ A: "x" });
    expect(() => requireEnv({ A: "x", B: " " }, ["A", "B", "C"])).toThrow(
      /B, C/,
    );
  });

  it("operationIdFromLocation takes the last path segment of a URL or bare id", () => {
    expect(
      operationIdFromLocation(
        "https://api.example.com/v1/products/p/operations/op-9",
      ),
    ).toBe("op-9");
    expect(operationIdFromLocation("op-9")).toBe("op-9");
    expect(() => operationIdFromLocation("")).toThrow(/operation id/i);
    expect(() => operationIdFromLocation(undefined)).toThrow(/operation id/i);
  });

  it("pollOperation backs off with a cap and stops at the terminal state", async () => {
    const clock = makeSleep();
    const states = ["InProgress", "InProgress", "InProgress", "Succeeded"];
    let index = 0;
    const result = await pollOperation<string>({
      label: "test op",
      fetchStatus: () =>
        Promise.resolve(
          states[Math.min(index++, states.length - 1)] ?? "InProgress",
        ),
      isSucceeded: (s) => s === "Succeeded",
      isFailed: (s) => s === "Failed",
      describeFailure: (s) => `failed with ${s}`,
      timeoutMs: 60_000,
      initialIntervalMs: 100,
      maxIntervalMs: 200,
      sleep: clock.sleep,
      now: clock.nowMs,
    });
    expect(result).toBe("Succeeded");
    expect(clock.delays).toEqual([100, 150, 200]);
  });
});
