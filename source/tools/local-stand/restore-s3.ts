// Read the freshly populated local buckets through the same adapter as jobs and the API.
import { AwsClient } from "aws4fetch";
import { createFileStorage } from "../../functions/_shared/file-storage.ts";

const env = (key: string) => Deno.env.get(key);
const storage = createFileStorage(env)!;
const client = new AwsClient({
  accessKeyId: env("AWS_ACCESS_KEY_ID")!,
  secretAccessKey: env("AWS_SECRET_ACCESS_KEY")!,
  service: "s3",
  region: "us-east-1",
  retries: 0,
});
const buckets = ["files-resident", "files-internal"];
for (const bucket of buckets) {
  const url = `${env("LOCAL_S3_ENDPOINT")}/${bucket}`;
  let ready = false;
  for (let attempt = 0; attempt < 60 && !ready; attempt++) {
    try {
      const response = await client.fetch(url, {
        method: "HEAD",
        signal: AbortSignal.timeout(2000),
      });
      ready = response.ok;
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof DOMException)) {
        throw error;
      }
    }
    if (!ready) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error(`Локальный S3: бакет ${bucket} недоступен`);
  const anonymous = await fetch(url + "?list-type=2");
  await anonymous.body?.cancel();
  if (anonymous.status !== 403) {
    throw new Error(`Проверьте права бакета ${bucket}`);
  }
  const probe = `.stand-check-${crypto.randomUUID()}`;
  const probeUrl = `${url}/${probe}`;
  await storage.put(
    bucket.slice("files-".length),
    probe,
    new Uint8Array([1]),
    "application/octet-stream",
  );
  const unsigned = await fetch(probeUrl);
  await unsigned.body?.cancel();
  if (unsigned.status !== 403) {
    throw new Error(`Проверьте доступ к объектам ${bucket}`);
  }
  const removal = await client.fetch(probeUrl, { method: "DELETE" });
  await removal.body?.cancel();
  if (!removal.ok) {
    throw new Error(`Не удалось удалить проверочный объект ${bucket}`);
  }
}

type SnapshotObject = {
  bucket: string;
  key: string;
  mime: string;
  sha256: string;
};
const [directory] = Deno.args;
const objects: SnapshotObject[] = JSON.parse(
  await Deno.readTextFile(`${directory}/objects.json`),
);
for (const object of objects.filter((o) => buckets.includes(o.bucket))) {
  const scope = object.bucket.slice("files-".length);
  const bytes = await Deno.readFile(`${directory}/${object.sha256}`);
  await storage.put(scope, object.key, bytes, object.mime);
  const response = await fetch(await storage.sign(scope, object.key, 300));
  if (!response.ok) {
    throw new Error(`Локальный S3: ошибка чтения HTTP ${response.status}`);
  }
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", await response.arrayBuffer()),
  );
  if (digest.toHex() !== object.sha256) {
    throw new Error("Байты объекта S3 расходятся со снимком");
  }
}
