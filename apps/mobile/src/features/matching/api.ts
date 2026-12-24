import * as ImageManipulator from "expo-image-manipulator";
import { requireBackend } from "../../backend/client";
import {
  CONSENT_VERSION,
  type Card,
  type Dating,
  type MatchRow,
  type Message,
  type Preferences,
  type Profile,
  type Purpose,
} from "./model";
/** Every permission is enforced by row level security. Nothing here is a security boundary. */
export async function must<T>(
  request: PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T> {
  const { data, error } = await request;
  if (error) throw new Error(error.message);
  return data as T;
}
export interface Account {
  profile: Profile | null;
  preferences: Preferences | null;
  dating: Dating | null;
  birthDate: string | null;
}
export async function loadAccount(userId: string): Promise<Account> {
  const db = requireBackend();
  const [profile, preferences, dating, age] = await Promise.all([
    must<Profile | null>(
      db
        .from("profiles")
        .select(
          "id,display_name,bio,level,stance,home_region,discovery_enabled,photo_path",
        )
        .eq("id", userId)
        .maybeSingle(),
    ),
    must<Preferences | null>(
      db
        .from("user_preferences")
        .select(
          "riding_styles,favorite_resorts,languages,available_days,active_times,search_regions,max_level_gap,buddy_enabled,personalization",
        )
        .eq("user_id", userId)
        .maybeSingle(),
    ),
    must<Dating | null>(
      db
        .from("dating_profiles")
        .select("gender,seeking,age_min,age_max")
        .eq("user_id", userId)
        .maybeSingle(),
    ),
    must<{ birth_date: string } | null>(
      db
        .from("rider_private")
        .select("birth_date")
        .eq("user_id", userId)
        .maybeSingle(),
    ),
  ]);
  return { profile, preferences, dating, birthDate: age?.birth_date ?? null };
}
export async function saveAccount(
  userId: string,
  account: Account,
  profile: Omit<Profile, "id" | "discovery_enabled" | "photo_path">,
  preferences: Partial<Preferences>,
  birthDate: string,
) {
  const db = requireBackend();
  await must(
    account.profile
      ? db.from("profiles").update(profile).eq("id", userId)
      : db.from("profiles").insert({ id: userId, ...profile }),
  );
  if (!account.birthDate)
    await must(
      db
        .from("rider_private")
        .insert({ user_id: userId, birth_date: birthDate }),
    );
  await savePreferences(userId, preferences);
}
/** For a sign-in that may not create a profile. The answer is the same in every case. */
export const requestProfileReview = (explanation: string) =>
  must(requireBackend().rpc("request_profile_review", { explanation }));
export const savePreferences = (userId: string, patch: Partial<Preferences>) =>
  must(
    requireBackend()
      .from("user_preferences")
      .upsert({ user_id: userId, ...patch }, { onConflict: "user_id" }),
  );
export const setDiscovery = (userId: string, discovery_enabled: boolean) =>
  must(
    requireBackend()
      .from("profiles")
      .update({ discovery_enabled })
      .eq("id", userId),
  );
export async function saveDating(
  userId: string,
  existing: boolean,
  value: Dating,
) {
  const table = requireBackend().from("dating_profiles");
  await must(
    existing
      ? table.update(value).eq("user_id", userId)
      : table.insert({
          user_id: userId,
          ...value,
          consent_version: CONSENT_VERSION,
        }),
  );
}
export const deleteDating = (userId: string) =>
  must(requireBackend().from("dating_profiles").delete().eq("user_id", userId));
export const loadDeck = (wanted: Purpose) =>
  must<Card[]>(requireBackend().rpc("discovery_deck", { wanted }));
export const swipe = (target: string, like: boolean, wanted: Purpose) =>
  must<string | null>(
    requireBackend().rpc("record_swipe", {
      target,
      decision: like ? "like" : "pass",
      wanted,
    }),
  );
export const undoSwipe = () =>
  must<string | null>(requireBackend().rpc("undo_last_swipe"));
export const loadMatches = () =>
  must<MatchRow[]>(requireBackend().rpc("my_matches"));
export const setFirstSpeaker = (target_match: string, speaker: string | null) =>
  must(requireBackend().rpc("set_first_speaker", { target_match, speaker }));
export const clearHistory = () =>
  must(requireBackend().rpc("clear_recommendation_history"));
export const loadMessages = async (conversation: string) =>
  (
    await must<Message[]>(
      requireBackend()
        .from("messages")
        .select("id,conversation_id,sender_id,body,created_at")
        .eq("conversation_id", conversation)
        .order("created_at", { ascending: false })
        .limit(200),
    )
  ).reverse();
export const sendMessage = (
  conversation_id: string,
  sender_id: string,
  body: string,
) =>
  must(
    requireBackend()
      .from("messages")
      .insert({ conversation_id, sender_id, body }),
  );
export const blockRider = (blocker_id: string, blocked_id: string) =>
  must(requireBackend().from("blocks").insert({ blocker_id, blocked_id }));
export const reportRider = (
  reporter_id: string,
  target_id: string,
  reason: string,
) =>
  must(
    requireBackend().from("reports").insert({ reporter_id, target_id, reason }),
  );
export async function photoUrl(path: string): Promise<string> {
  const data = await must<{ signedUrl: string } | null>(
    requireBackend().storage.from("rider-photos").createSignedUrl(path, 3600),
  );
  if (!data) throw new Error("Photo unavailable");
  return data.signedUrl;
}
/** Drawing the picture again drops its metadata, including any GPS position. */
export async function replacePhoto(profile: Profile, uri: string) {
  const picture = await ImageManipulator.ImageManipulator.manipulate(uri)
    .resize({ width: 1080 })
    .renderAsync();
  const file = await picture.saveAsync({
    format: ImageManipulator.SaveFormat.JPEG,
    compress: 0.8,
  });
  const bytes = await (await fetch(file.uri)).arrayBuffer();
  const db = requireBackend(),
    path = `${profile.id}/${Date.now()}.jpg`;
  await must(
    db.storage
      .from("rider-photos")
      .upload(path, bytes, { contentType: "image/jpeg" }),
  );
  await must(
    db.from("profiles").update({ photo_path: path }).eq("id", profile.id),
  );
  if (profile.photo_path)
    await must(db.storage.from("rider-photos").remove([profile.photo_path]));
}
