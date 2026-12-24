import type { SkillLevel } from "@snowmate/shared-types";
import type { Reason } from "../matching/model";
export type PostState =
  "draft" | "checking" | "review" | "limited" | "published" | "removed";
/** Numbers only. A start point, track, time of day or resort has no field here. */
export interface RideCard {
  source: "simulated";
  runs: number;
  minutes: number;
  vertical_m: number;
  top_speed_kmh: number;
}
export interface PostMedia {
  path: string;
  width: number;
  height: number;
  alt: string;
}
export interface Post {
  id: string;
  author_id: string;
  author_name: string;
  author_level: SkillLevel;
  body: string;
  circle: string | null;
  resort: string | null;
  region_code: string | null;
  tags: string[];
  ride_card: RideCard | null;
  state: PostState;
  show_help: boolean;
  created_at: string;
  published_at: string | null;
  media: PostMedia[];
  likes: number;
  comments: number;
  liked: boolean;
  saved: boolean;
  following: boolean;
  reasons: Reason[];
}
export interface Comment {
  id: string;
  author_id: string;
  author_name: string;
  body: string;
  state: PostState;
  show_help: boolean;
  created_at: string;
}
export interface Notice {
  id: string;
  type: "decision" | "report_result" | "appeal_result" | "help";
  kind: string;
  subject_id: string | null;
  case_id: string | null;
  category: string | null;
  decision: string | null;
  created_at: string;
  read_at: string | null;
}
export type Feed = "recommended" | "nearby" | "following";
export const FEEDS: Record<Feed, string> = {
  recommended: "For you",
  nearby: "Nearby resorts",
  following: "Following",
};
export const CIRCLES: Record<string, { name: string; about: string }> = {
  beginners: {
    name: "Beginner help",
    about: "First turns, small questions, patient answers.",
  },
  carving: { name: "Carving", about: "Edges, angles and quiet mornings." },
  park: { name: "Park", about: "Boxes, rails and trying once more." },
  carpool: {
    name: "Carpool",
    about: "Share a ride. Agree on details in a chat, never in a post.",
  },
  gear: { name: "Gear", about: "What works, what broke, what to skip." },
};
export const TAGS: Record<string, string> = {
  first_turns: "First turns",
  carving: "Carving",
  switch: "Switch",
  butter: "Butter",
  ollie: "Ollie",
  spin: "Spin",
  box: "Box",
  rail: "Rail",
  powder: "Powder",
  trees: "Trees",
};
export const REPORT_CATEGORIES: Record<string, string> = {
  sexual: "Sexual content",
  nonconsensual: "Private images shared without consent",
  child_safety: "Child safety",
  hate: "Hate",
  harassment: "Harassment",
  self_harm: "Self-harm",
  violence: "Violence",
  scam: "Scam",
  contact_info: "Contact details",
  dangerous_riding: "Dangerous riding",
  other: "Something else",
};
export const categoryLabel = (code: string | null) =>
  (code && REPORT_CATEGORIES[code]) || "Community guidelines";
export const STATE_LABEL: Record<PostState, string> = {
  draft: "Draft",
  checking: "Being checked",
  review: "Waiting for a person",
  limited: "Limited",
  published: "Published",
  removed: "Removed",
};
export const STATE_HELP: Record<PostState, string> = {
  draft: "Only you can see this.",
  checking: "Only you can see this until the check ends.",
  review: "A person will look at it. Until then only you can see it.",
  limited: "Shown behind a cover, and not recommended.",
  published: "Visible to Snowmate members.",
  removed: "Nobody else can see this. You can appeal in your notices.",
};
type Translate = (key: string, values?: Record<string, string>) => string;
export function postReason({ code, value = "" }: Reason, t: Translate): string {
  switch (code) {
    case "circle":
      return t("From your circle {{value}}", {
        value: t(CIRCLES[value]?.name ?? value),
      });
    case "following":
      return t("You follow this rider");
    case "resort":
      return t("You ride {{value}}", { value });
    case "region":
      return t("In your region");
    case "new_author":
      return t("One of their first posts");
    case "latest":
      return t("Newest first");
    case "not_personalized":
      return t("Newest first: personalization is off");
    default:
      return t("Posted recently");
  }
}
export function noticeText(n: Notice, t: Translate): string {
  const category = t(categoryLabel(n.category));
  if (n.type === "help") return t("You matter to us. Help is available now.");
  if (n.type === "report_result")
    return n.decision === "action"
      ? t("Thank you for your report. We took action.")
      : t(
          "Thank you for your report. We did not find a break of the guidelines.",
        );
  if (n.type === "appeal_result")
    return n.decision === "keep"
      ? t("Your appeal was accepted. The decision was reversed.")
      : t("A second person looked again. The decision stays.");
  switch (n.decision) {
    case "keep":
      return t("We checked your content. It stays up.");
    case "limit":
      return t("Your content is shown with limits. Reason: {{category}}.", {
        category,
      });
    case "suspend":
      return t("Your account is suspended. Reason: {{category}}.", {
        category,
      });
    default:
      return t("Your content was removed. Reason: {{category}}.", { category });
  }
}
export const canAppeal = (n: Notice) =>
  n.type === "decision" &&
  !!n.case_id &&
  n.kind !== "message" &&
  ["limit", "remove", "suspend"].includes(n.decision ?? "");
export interface HelpLine {
  number: string;
  about: string;
  text: boolean;
}
/** Public lines, checked on 2026-12-23. Sources are in docs/compliance/README.md. */
export function helpLine(region: string | null | undefined): HelpLine | null {
  switch (region?.slice(0, 2)) {
    case "US":
      return {
        number: "988",
        about: "Suicide & Crisis Lifeline: call or text, day and night.",
        text: true,
      };
    case "CA":
      return {
        number: "988",
        about: "Suicide Crisis Helpline: call or text, day and night.",
        text: true,
      };
    case "CN":
      return {
        number: "12356",
        about: "National psychological support line. Hours depend on the city.",
        text: false,
      };
    default:
      return null;
  }
}
/** Example numbers for the generated ride. No sensor has measured a real ride yet. */
export const SAMPLE_RIDE: RideCard = {
  source: "simulated",
  runs: 8,
  minutes: 142,
  vertical_m: 2140,
  top_speed_kmh: 46,
};
/** What a shared picture says. It takes no resort, region, date or author id, so none can leak. */
export function shareText(post: Pick<Post, "body" | "ride_card">) {
  const body = post.body.trim();
  return {
    body:
      [...body].length > 220 ? `${[...body].slice(0, 219).join("")}…` : body,
    ride: post.ride_card,
  };
}
export function ago(value: string, language: string, now = Date.now()): string {
  const minutes = Math.round((new Date(value).getTime() - now) / 60_000);
  const [amount, unit]: [number, Intl.RelativeTimeFormatUnit] =
    minutes > -60
      ? [minutes, "minute"]
      : minutes > -1440
        ? [Math.round(minutes / 60), "hour"]
        : [Math.round(minutes / 1440), "day"];
  // Hermes on iOS has no RelativeTimeFormat.
  if (typeof Intl.RelativeTimeFormat !== "function")
    return new Date(value).toLocaleDateString(language);
  return new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(
    amount,
    unit,
  );
}
/** The newest suspension that no appeal has lifted. Notices are the only thing the author is told. */
export function openSuspension(notices: Notice[]): Notice | null {
  const byAge = [...notices].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  return (
    byAge.find(
      (n) =>
        n.decision === "suspend" &&
        n.type === "decision" &&
        !byAge.some(
          (later) =>
            later.type === "appeal_result" &&
            later.kind === n.kind &&
            later.subject_id === n.subject_id &&
            later.created_at > n.created_at &&
            later.decision !== "suspend",
        ),
    ) ?? null
  );
}
