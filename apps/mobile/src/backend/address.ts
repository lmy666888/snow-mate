/** M1.3 is local only. Anything that is not this computer or its private network is refused. */
export function isLocalAddress(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname;
  if (host === "localhost") return true;
  const parts = host.split(".");
  if (
    parts.length !== 4 ||
    !parts.every((p) => /^\d{1,3}$/.test(p) && +p < 256)
  )
    return false;
  const [a, b] = parts.map(Number);
  return (
    a === 127 ||
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b < 32)
  );
}
/** On a phone, 127.0.0.1 is the phone. Use the computer that serves the app instead. */
export function reachableAddress(value: string, devHost?: string | null) {
  if (!devHost || !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(value))
    return value;
  return value.replace(/127\.0\.0\.1|localhost/, devHost.split(":")[0]);
}
