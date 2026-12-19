const uuidPattern = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";

export function residentCardRoute(startParam: string | null): string {
  const match = startParam?.match(new RegExp(`^(request|application|publication)_(${uuidPattern})$`, "i"));
  return match ? `#${match[1]!.toLowerCase()}s/${match[2]!.toLowerCase()}` : "";
}
