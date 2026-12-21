import {
  assertEquals,
  assertRejects,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";
import { ConfigError, envFromRecord } from "../../core/src/config/env.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import { createFileStorage } from "./file-storage.ts";

const config = {
  FILE_STORAGE_BACKEND: "r2",
  R2_ACCOUNT_ID: "a".repeat(32),
  R2_ACCESS_KEY_ID: "test-access-key",
  R2_SECRET_ACCESS_KEY: "test-secret-key",
};

Deno.test("R2 preserves bucket and object key and signs a five-minute download", async () => {
  const storage = createFileStorage(envFromRecord(config))!;
  const url = new URL(await storage.sign("resident", "id/test #.pdf", 300));
  assertEquals(
    url.hostname,
    `${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  );
  assertEquals(url.pathname, "/files-resident/id/test%20%23.pdf");
  assertEquals(url.searchParams.get("X-Amz-Expires"), "300");
  assertEquals(url.searchParams.get("X-Amz-SignedHeaders"), "host");
  assertEquals(url.searchParams.get("X-Amz-Signature")?.length, 64);
  await assertRejects(
    () => storage.sign("internal", "../test.pdf", 300),
    ApiError,
  );
});

Deno.test("R2 writes are create-only and metadata uses the same private key", async () => {
  const storage = createFileStorage(envFromRecord(config))!;
  const realFetch = globalThis.fetch;
  const methods: string[] = [];
  globalThis.fetch = (input) => {
    const request = new Request(input);
    methods.push(request.method);
    assertEquals(new URL(request.url).pathname, "/files-internal/id/file");
    assertStringIncludes(
      request.headers.get("authorization") ?? "",
      "/auto/s3/aws4_request",
    );
    if (request.method === "PUT") {
      assertEquals(request.headers.get("if-none-match"), "*");
      assertEquals(request.headers.get("content-type"), "application/pdf");
      assertEquals(request.headers.get("content-disposition"), "attachment; filename*=UTF-8''report.xlsx");
    }
    return Promise.resolve(
      new Response(null, {
        headers: { "content-length": "2", "content-type": "application/pdf" },
      }),
    );
  };
  try {
    await storage.put(
      "internal",
      "id/file",
      new Uint8Array([1, 2]),
      "application/pdf",
      "report.xlsx",
    );
    assertEquals(await storage.info("internal", "id/file"), {
      size: 2,
      mime: "application/pdf",
    });
    assertEquals(methods, ["PUT", "HEAD"]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

Deno.test("migration signs a legacy URL only when the R2 object is missing", async () => {
  const storage = createFileStorage(envFromRecord({
    ...config,
    R2_READ_LEGACY: "true",
    SUPABASE_URL: "https://test.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  }))!;
  const realFetch = globalThis.fetch;
  let r2Status = 404;
  let legacyCalls = 0;
  globalThis.fetch = (input, init) => {
    const request = new Request(input, init);
    if (new URL(request.url).hostname.endsWith(".r2.cloudflarestorage.com")) {
      assertEquals(request.method, "HEAD");
      return Promise.resolve(new Response(null, { status: r2Status }));
    }
    legacyCalls++;
    return Promise.resolve(Response.json({ signedURL: "/object/sign/legacy" }));
  };
  try {
    assertEquals(
      await storage.sign("resident", "id/file", 300, "report.xlsx"),
      "https://test.supabase.co/storage/v1/object/sign/legacy?download=report.xlsx",
    );
    r2Status = 200;
    assertEquals(
      new URL(await storage.sign("resident", "id/file", 300)).hostname,
      `${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    );
    r2Status = 403;
    await assertRejects(
      () => storage.sign("resident", "id/file", 300),
      ApiError,
    );
    assertEquals(legacyCalls, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

Deno.test("selecting R2 requires complete credentials", () => {
  assertThrows(
    () => {
      createFileStorage(
        envFromRecord({ ...config, R2_SECRET_ACCESS_KEY: undefined }),
      );
    },
    ConfigError,
    "R2_SECRET_ACCESS_KEY",
  );
});

Deno.test("local S3 signs private paths at the loopback endpoint with local credentials", async () => {
  const env = {
    FILE_STORAGE_BACKEND: "local-s3",
    LOCAL_S3_ENDPOINT: "http://127.0.0.1:55323",
    AWS_ACCESS_KEY_ID: "local-key",
    AWS_SECRET_ACCESS_KEY: "local-secret",
  };
  const storage = createFileStorage(envFromRecord(env))!;
  const url = new URL(await storage.sign("internal", "doc/Файл #1.pdf", 300));
  assertEquals(url.origin, env.LOCAL_S3_ENDPOINT);
  assertEquals(
    decodeURIComponent(url.pathname),
    "/files-internal/doc/Файл #1.pdf",
  );
  assertStringIncludes(
    url.searchParams.get("X-Amz-Credential")!,
    "/us-east-1/s3/aws4_request",
  );
  assertThrows(
    () =>
      createFileStorage(
        envFromRecord({ ...env, LOCAL_S3_ENDPOINT: "https://example.com" }),
      ),
    ConfigError,
  );
});
