import * as ImageManipulator from "expo-image-manipulator";
import { requireBackend } from "../../backend/client";
import { must } from "../matching/api";
import { inOrder } from "./inOrder";
import type { Comment, Feed, Notice, Post, RideCard } from "./model";
export const PAGE = 20;
type Source = Feed | "circle" | "saved" | "mine" | "post";
export const loadFeed = (
  feed: Source,
  options: {
    latest?: boolean;
    circle?: string;
    post?: string;
    skip?: number;
  } = {},
) =>
  must<Post[]>(
    requireBackend().rpc("community_feed", {
      feed,
      latest: options.latest ?? false,
      only_circle: options.circle ?? null,
      only_post: options.post ?? null,
      skip: options.skip ?? 0,
      batch: PAGE,
    }),
  );
export const loadComments = (target: string) =>
  must<Comment[]>(requireBackend().rpc("post_comments", { target }));
export const loadResorts = () =>
  must<{ id: string; name: string; country_code: string }[]>(
    requireBackend()
      .from("resorts")
      .select("id,name,country_code")
      .not("region_code", "is", null)
      .order("country_code")
      .order("name"),
  );
export interface Draft {
  body: string;
  resort_id: string | null;
  circle: string | null;
  tags: string[];
  ride_card: RideCard | null;
}
export const loadDraft = (id: string) =>
  must<Draft & { state: string; post_media: { position: number }[] }>(
    requireBackend()
      .from("posts")
      .select("body,resort_id,circle,tags,ride_card,state,post_media(position)")
      .eq("id", id)
      .single(),
  );
export async function saveDraft(userId: string, id: string | null, d: Draft) {
  const table = requireBackend().from("posts");
  const row = await must<{ id: string }>(
    id
      ? table.update(d).eq("id", id).select("id").single()
      : table
          .insert({ author_id: userId, ...d })
          .select("id")
          .single(),
  );
  return row.id;
}
/** The phone already drops metadata here; the server does it again and does not trust this step. */
export async function attachPhoto(
  userId: string,
  post: string,
  position: number,
  photo: { uri: string; alt: string },
) {
  const picture = await ImageManipulator.ImageManipulator.manipulate(photo.uri)
    .resize({ width: 1600 })
    .renderAsync();
  const file = await picture.saveAsync({
    format: ImageManipulator.SaveFormat.JPEG,
    compress: 0.85,
  });
  const bytes = await (await fetch(file.uri)).arrayBuffer(),
    db = requireBackend(),
    path = `${userId}/${post}/${position}.jpg`;
  await must(
    db.storage
      .from("post-uploads")
      .upload(path, bytes, { contentType: "image/jpeg" }),
  );
  await must(
    db.from("post_media").insert({
      post_id: post,
      position,
      alt: photo.alt.trim(),
      upload_path: path,
    }),
  );
}
export const submitPost = (target: string) =>
  must(requireBackend().rpc("submit_post", { target }));
export const deletePost = (id: string) =>
  must(requireBackend().from("posts").delete().eq("id", id));
export const addComment = (post_id: string, author_id: string, body: string) =>
  must(requireBackend().from("comments").insert({ post_id, author_id, body }));
export const deleteComment = (id: string) =>
  must(requireBackend().from("comments").delete().eq("id", id));
/** Quick taps reach the server one after another, and setting a mark twice is not an error. */
const mark =
  (table: "post_likes" | "post_saves" | "hidden_posts") =>
  (post_id: string, user_id: string, on: boolean) =>
    inOrder(`${table}:${post_id}`, () =>
      must(
        on
          ? requireBackend()
              .from(table)
              .upsert({ post_id, user_id }, { ignoreDuplicates: true })
          : requireBackend().from(table).delete().match({ post_id, user_id }),
      ),
    );
export const setLiked = mark("post_likes");
export const setSaved = mark("post_saves");
export const setHidden = mark("hidden_posts");
export const setFollowing = (
  follower_id: string,
  followee_id: string,
  on: boolean,
) =>
  inOrder(`follows:${followee_id}`, () =>
    must(
      on
        ? requireBackend()
            .from("follows")
            .upsert({ follower_id, followee_id }, { ignoreDuplicates: true })
        : requireBackend()
            .from("follows")
            .delete()
            .match({ follower_id, followee_id }),
    ),
  );
export const loadCircles = async () =>
  (
    await must<{ circle: string }[]>(
      requireBackend().from("circle_members").select("circle"),
    )
  ).map((row) => row.circle);
export const setMember = (user_id: string, circle: string, on: boolean) =>
  must(
    on
      ? requireBackend().from("circle_members").insert({ user_id, circle })
      : requireBackend()
          .from("circle_members")
          .delete()
          .match({ user_id, circle }),
  );
export const fileReport = (
  subject_kind: "post" | "comment",
  subject: string,
  reason_category: string,
  note: string,
) =>
  must(
    requireBackend().rpc("file_report", {
      subject_kind,
      subject,
      reason_category,
      note,
    }),
  );
export const loadNotices = () =>
  must<Notice[]>(
    requireBackend()
      .from("notices")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100),
  );
export const loadAppeals = () =>
  must<{ case_id: string; result: string | null }[]>(
    requireBackend().from("appeals").select("case_id,result"),
  );
export const markRead = (userId: string) =>
  must(
    requireBackend()
      .from("notices")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", userId)
      .is("read_at", null),
  );
export const appeal = (target_case: string, explanation: string) =>
  must(requireBackend().rpc("appeal_decision", { target_case, explanation }));
export async function mediaUrl(path: string) {
  const data = await must<{ signedUrl: string }>(
    requireBackend().storage.from("post-media").createSignedUrl(path, 3600),
  );
  return data.signedUrl;
}
interface ExportFile {
  posts: { media: { bucket: string; path: string }[] }[];
  profile: { photo_path: string | null } | null;
  [key: string]: unknown;
}
/** Everything the server holds about this account. Picture links work for one day. */
export async function exportData() {
  const db = requireBackend(),
    data = await must<ExportFile>(db.rpc("export_my_data"));
  const files = data.posts.flatMap((p) => p.media);
  if (data.profile?.photo_path)
    files.push({ bucket: "rider-photos", path: data.profile.photo_path });
  const pictures = await Promise.all(
    files.map(async ({ bucket, path }) => ({
      bucket,
      path,
      link: (await db.storage.from(bucket).createSignedUrl(path, 86_400)).data
        ?.signedUrl,
    })),
  );
  return JSON.stringify({ ...data, pictures }, null, 2);
}
export const deleteAccount = () =>
  must(requireBackend().rpc("delete_my_account", { confirmation: "DELETE" }));
