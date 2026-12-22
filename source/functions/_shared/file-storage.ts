import { AwsClient } from "aws4fetch";
import {
  ConfigError,
  type EnvSource,
  optionalEnv,
  requireEnv,
} from "../../core/src/config/env.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import {
  type FileStorage,
  SupabaseFileStorage,
} from "../../core/src/domains/requests/files.ts";

class S3FileStorage implements FileStorage {
  constructor(
    private readonly endpoint: string,
    private readonly client: AwsClient,
    private readonly legacy?: FileStorage,
  ) {}

  private objectUrl(bucket: string, path: string): URL {
    const segments = path.split("/");
    if (
      (bucket !== "resident" && bucket !== "internal") ||
      segments.some((segment) =>
        !segment || segment === "." || segment === ".."
      )
    ) {
      throw new ApiError("INTERNAL", "Некорректный путь файла");
    }
    return new URL(
      `/files-${bucket}/${segments.map(encodeURIComponent).join("/")}`,
      this.endpoint,
    );
  }

  private async request(url: URL, init: RequestInit): Promise<Response> {
    return await fetch(
      await this.client.sign(url.toString(), {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        aws: { allHeaders: true },
      }),
    );
  }

  async put(
    bucket: string,
    path: string,
    bytes: Uint8Array,
    mime: string,
    downloadFilename?: string,
  ): Promise<void> {
    const response = await this.request(this.objectUrl(bucket, path), {
      method: "PUT",
      body: new Blob([bytes as BlobPart]),
      headers: {
        "content-type": mime,
        "if-none-match": "*",
        ...(downloadFilename && {
          "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(downloadFilename)}`,
        }),
      },
    });
    await response.body?.cancel();
    if (!response.ok) {
      throw new ApiError(
        "VALIDATION_FAILED",
        "Хранилище не подтвердило файл. Повторите загрузку.",
      );
    }
  }

  private async head(bucket: string, path: string): Promise<Response> {
    const response = await this.request(this.objectUrl(bucket, path), {
      method: "HEAD",
    });
    if (!response.ok && response.status !== 404) {
      throw new ApiError("INTERNAL", "Хранилище недоступно");
    }
    return response;
  }

  async info(
    bucket: string,
    path: string,
  ): Promise<{ size: number; mime: string }> {
    const response = await this.head(bucket, path);
    if (response.status === 404) {
      if (this.legacy) return await this.legacy.info(bucket, path);
      throw new ApiError("NOT_FOUND", "Файл ещё не сохранён");
    }
    const size = response.headers.get("content-length");
    const mime = response.headers.get("content-type");
    if (!size || !/^\d+$/.test(size) || !mime) {
      throw new ApiError(
        "INTERNAL",
        "Хранилище вернуло неполные сведения о файле",
      );
    }
    return { size: Number(size), mime };
  }

  async sign(bucket: string, path: string, seconds: number, downloadFilename?: string): Promise<string> {
    if (this.legacy && (await this.head(bucket, path)).status === 404) {
      return await this.legacy.sign(bucket, path, seconds, downloadFilename);
    }
    const url = this.objectUrl(bucket, path);
    url.searchParams.set("X-Amz-Expires", String(seconds));
    return (await this.client.sign(url.toString(), {
      method: "GET",
      aws: { signQuery: true },
    })).url;
  }
}

export function createFileStorage(env: EnvSource): FileStorage | undefined {
  const backend = optionalEnv(env, "FILE_STORAGE_BACKEND") ?? "supabase";
  const url = optionalEnv(env, "SUPABASE_URL");
  const key = optionalEnv(env, "SUPABASE_SERVICE_ROLE_KEY");
  const legacy = url && key ? new SupabaseFileStorage(url, key) : undefined;
  if (backend === "supabase") return legacy;
  if (backend === "local-s3") {
    const endpoint = new URL(requireEnv(env, "LOCAL_S3_ENDPOINT"));
    if (
      endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1" ||
      endpoint.href !== endpoint.origin + "/"
    ) {
      throw new ConfigError(
        "LOCAL_S3_ENDPOINT",
        "Нужен локальный S3 на 127.0.0.1",
      );
    }
    return new S3FileStorage(
      endpoint.origin,
      new AwsClient({
        accessKeyId: requireEnv(env, "AWS_ACCESS_KEY_ID"),
        secretAccessKey: requireEnv(env, "AWS_SECRET_ACCESS_KEY"),
        service: "s3",
        region: "us-east-1",
        retries: 0,
      }),
    );
  }
  if (backend !== "r2") {
    throw new ConfigError(
      "FILE_STORAGE_BACKEND",
      "Допустимые хранилища: supabase, r2, local-s3",
    );
  }

  const accountId = requireEnv(env, "R2_ACCOUNT_ID");
  if (!/^[a-f0-9]{32}$/.test(accountId)) {
    throw new ConfigError(
      "R2_ACCOUNT_ID",
      "Некорректный Cloudflare Account ID",
    );
  }
  const readLegacy = optionalEnv(env, "R2_READ_LEGACY") === "true";
  if (readLegacy && !legacy) {
    throw new ConfigError(
      "R2_READ_LEGACY",
      "Для чтения старых файлов требуется Supabase Storage",
    );
  }
  return new S3FileStorage(
    `https://${accountId}.r2.cloudflarestorage.com`,
    new AwsClient({
      accessKeyId: requireEnv(env, "R2_ACCESS_KEY_ID"),
      secretAccessKey: requireEnv(env, "R2_SECRET_ACCESS_KEY"),
      service: "s3",
      region: "auto",
      retries: 0,
    }),
    readLegacy ? legacy : undefined,
  );
}
