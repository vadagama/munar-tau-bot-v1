export function isAllowedFileUrl(value: string): boolean {
  const url = new URL(value);
  return url.protocol === "https:" || (
    import.meta.env.MODE === "stand" && url.origin === import.meta.env.VITE_LOCAL_S3_ORIGIN
  );
}
