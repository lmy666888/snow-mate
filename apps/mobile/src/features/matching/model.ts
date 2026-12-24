import type { SkillLevel, Stance } from "@snowmate/shared-types";
export type Purpose = "buddy" | "dating";
export interface Reason {
  code: string;
  value?: string;
}
export interface Card {
  rider_id: string;
  display_name: string;
  age: number;
  bio: string;
  level: SkillLevel;
  stance: Stance;
  region: string;
  styles: string[];
  photo_path: string | null;
  reasons: Reason[];
}
export interface MatchRow {
  match_id: string;
  conversation_id: string;
  purpose: Purpose;
  matched_at: string;
  first_speaker_id: string | null;
  rider_id: string;
  display_name: string;
  region: string | null;
  level: SkillLevel;
  photo_path: string | null;
  last_body: string | null;
  last_sender_id: string | null;
  last_at: string | null;
  reminder: "start" | "reply" | "waiting" | null;
}
export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
}
export interface Profile {
  id: string;
  display_name: string;
  bio: string;
  level: SkillLevel;
  stance: Stance;
  home_region: string | null;
  discovery_enabled: boolean;
  photo_path: string | null;
}
export interface Preferences {
  riding_styles: string[];
  favorite_resorts: string[];
  languages: string[];
  available_days: string[];
  active_times: string[];
  search_regions: string[];
  max_level_gap: number;
  buddy_enabled: boolean;
  personalization: boolean;
}
export interface Dating {
  gender: string;
  seeking: string[];
  age_min: number;
  age_max: number;
}
export const CONSENT_VERSION = "2026-12";
/** The same list as public.regions. A state or province is the finest location used. */
export const REGIONS: Record<string, string> = {
  "US-VT": "Vermont",
  "US-NH": "New Hampshire",
  "US-NY": "New York",
  "US-CO": "Colorado",
  "US-UT": "Utah",
  "US-CA": "California",
  "US-WA": "Washington",
  "CA-BC": "British Columbia",
  "CA-AB": "Alberta",
  "CA-ON": "Ontario",
  "CA-QC": "Quebec",
  "CN-BJ": "Beijing",
  "CN-HE": "Hebei",
  "CN-JL": "Jilin",
  "CN-HL": "Heilongjiang",
  "CN-XJ": "Xinjiang",
  "CN-SC": "Sichuan",
};
export const RESORTS: Record<string, string[]> = {
  US: ["Stowe Mountain", "Sugarbush", "Breckenridge"],
  CA: ["Whistler Blackcomb", "Mont Tremblant", "Blue Mountain"],
  CN: ["Chongli", "Yabuli", "Xiling Snow Mountain"],
};
export const LEVELS: SkillLevel[] = [
  "Beginner",
  "Intermediate",
  "Advanced",
  "Expert",
];
export const STYLES = ["All mountain", "Freestyle", "Freeride", "Groomers"];
export const LANGUAGES: Record<string, string> = {
  en: "English",
  zh: "中文",
  fr: "Français",
  es: "Español",
  ja: "日本語",
  ko: "한국어",
  de: "Deutsch",
};
export const TIMES: Record<string, string> = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
};
export const GENDERS: Record<string, string> = {
  woman: "Woman",
  man: "Man",
  nonbinary: "Non-binary",
};
/** The local calendar day, not the UTC day. */
export function isoDay(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
export function nextDays(count: number, from = new Date()): string[] {
  return Array.from({ length: count }, (_, i) =>
    isoDay(new Date(from.getFullYear(), from.getMonth(), from.getDate() + i)),
  );
}
/** Self-declared only. The database repeats this check. */
export function birthDateProblem(
  value: string,
  today = new Date(),
): "invalid" | "minor" | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return "invalid";
  const [year, month, day] = match.slice(1).map(Number),
    date = new Date(year, month - 1, day);
  if (isoDay(date) !== value || year < today.getFullYear() - 100)
    return "invalid";
  const adult = new Date(year + 18, month - 1, day);
  return adult > today ? "minor" : null;
}
type Translate = (key: string, values?: Record<string, string>) => string;
export function reasonText({ code, value = "" }: Reason, t: Translate): string {
  switch (code) {
    case "shared_resort":
      return t("You both ride {{value}}", { value });
    case "shared_days":
      return t("Free on {{value}} of the same days", { value });
    case "same_level":
      return t("Same riding level");
    case "shared_style":
      return t("You both like {{value}}", { value: t(value) });
    case "shared_language":
      return t("You both speak {{value}}", {
        value: LANGUAGES[value] ?? value,
      });
    case "same_region":
      return t("In your region");
    case "same_country":
      return t("In your search area");
    case "explore":
      return t("Picked at random, to widen your circle");
    case "new_rider":
      return t("New on Snowmate");
    case "not_personalized":
      return t("Shown at random: personalization is off");
    default:
      return t("In your search area");
  }
}
/** Network trouble is told apart from a refusal, so the app can offer a retry. */
export function isOffline(error: unknown): boolean {
  const e = error as { message?: string; name?: string } | null;
  return /failed to fetch|network request failed|load failed|networkerror|fetch failed/i.test(
    `${e?.name ?? ""} ${e?.message ?? ""}`,
  );
}
