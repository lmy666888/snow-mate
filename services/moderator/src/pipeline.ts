import {
  CATEGORIES,
  type Classifier,
  type Finding,
  type Subject,
} from "./types.ts";
/** Runs every classifier. Rejects when one fails, is too slow or answers nonsense. */
export async function classify(
  subject: Subject,
  classifiers: Classifier[],
  timeoutMs = 10_000,
): Promise<Finding[]> {
  if (!classifiers.length) throw new Error("No classifier");
  const abort = new AbortController();
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort();
      reject(new Error("Check timed out"));
    }, timeoutMs);
  });
  try {
    const answers = await Promise.race([
      Promise.all(classifiers.map((c) => c.check(subject, abort.signal))),
      late,
    ]);
    const findings = answers.flat();
    for (const f of findings)
      if (
        !CATEGORIES.includes(f?.category) ||
        !["limit", "review"].includes(f.action)
      )
        throw new Error("Invalid finding");
    return findings;
  } finally {
    clearTimeout(timer!);
  }
}
