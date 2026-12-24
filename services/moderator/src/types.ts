export const CATEGORIES = [
  "sexual",
  "nonconsensual",
  "child_safety",
  "hate",
  "harassment",
  "self_harm",
  "violence",
  "scam",
  "contact_info",
  "dangerous_riding",
  "unchecked_image",
  "check_failed",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];
/** There is no "allow" and no score: a classifier only reports what a person or a limit should handle. */
export interface Finding {
  category: Category;
  action: "limit" | "review";
  /** Which rule matched. Never the matched text. */
  rule: string;
}
export interface Subject {
  kind: "post" | "comment";
  text: string;
  /** Re-encoded pictures. A classifier never sees the original file or its metadata. */
  images: Uint8Array[];
}
/** Replace or add classifiers here. One that throws or is too slow sends the content to a person. */
export interface Classifier {
  name: string;
  check(subject: Subject, signal: AbortSignal): Promise<Finding[]>;
}
