import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanImage } from "./images.ts";
import { classify } from "./pipeline.ts";
import { localClassifiers } from "./rules.ts";
import type { Classifier } from "./types.ts";
interface Job {
  id: string;
  lease: string;
  kind: "post" | "comment";
  subject_id: string;
  author_id: string | null;
  body: string | null;
  media: { id: string; path: string; alt: string }[];
}
async function must<T>(
  request: PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T> {
  const { data, error } = await request;
  if (error) throw new Error(error.message);
  return data as T;
}
async function check(db: SupabaseClient, job: Job, classifiers: Classifier[]) {
  const media: { id: string; path: string; width: number; height: number }[] =
      [],
    images: Uint8Array[] = [];
  try {
    for (const item of job.media) {
      const file = await must<Blob>(
        db.storage.from("post-uploads").download(item.path),
      );
      const clean = await cleanImage(new Uint8Array(await file.arrayBuffer()));
      // A new name: the clean copy cannot be guessed from the post or the upload.
      const path = `${job.author_id}/${randomUUID()}.jpg`;
      await must(
        db.storage
          .from("post-media")
          .upload(path, clean.bytes, { contentType: "image/jpeg" }),
      );
      images.push(clean.bytes);
      media.push({
        id: item.id,
        path,
        width: clean.width,
        height: clean.height,
      });
    }
    const text = [job.body ?? "", ...job.media.map((m) => m.alt)].join("\n");
    const findings = await classify(
      { kind: job.kind, text, images },
      classifiers,
    );
    return { findings, media };
  } catch (error) {
    // Any failure goes to a person. The message has no content in it.
    console.error(`check failed: ${(error as Error).message}`);
    return {
      findings: [
        { category: "check_failed", action: "review", rule: "failure" },
      ],
      media,
    };
  }
}
export async function runChecks(
  db: SupabaseClient,
  classifiers = localClassifiers,
) {
  const jobs = await must<Job[]>(db.rpc("claim_checks", { batch: 5 }));
  await Promise.all(
    jobs.map(async (job) => {
      const result = await check(db, job, classifiers);
      const outcome = await must<string>(
        db.rpc("finish_check", {
          target: job.id,
          held_lease: job.lease,
          result,
        }),
      );
      // Too late, or deleted meanwhile: the copies made here belong to nothing.
      if (result.media.length && (outcome === "stale" || outcome === "gone"))
        await must(
          db.storage.from("post-media").remove(result.media.map((m) => m.path)),
        );
    }),
  );
  return jobs.length;
}
export async function runCleanup(db: SupabaseClient) {
  const files = await must<{ bucket: string; path: string }[]>(
    db.rpc("claim_file_cleanup"),
  );
  for (const bucket of new Set(files.map((f) => f.bucket))) {
    const paths = files.filter((f) => f.bucket === bucket).map((f) => f.path);
    await must(db.storage.from(bucket).remove(paths));
    await must(
      db.rpc("finish_file_cleanup", { done_bucket: bucket, done_paths: paths }),
    );
  }
  return files.length;
}
const BUCKETS = ["rider-photos", "post-uploads", "post-media"];
export async function listFiles(
  db: SupabaseClient,
  bucket: string,
  folder: string,
): Promise<string[]> {
  const found: string[] = [];
  for (let offset = 0; ; offset += 100) {
    const page = await must<{ name: string; id: string | null }[]>(
      db.storage.from(bucket).list(folder, { limit: 100, offset }),
    );
    for (const entry of page) {
      const path = `${folder}/${entry.name}`;
      if (entry.id) found.push(path);
      else found.push(...(await listFiles(db, bucket, path)));
    }
    if (page.length < 100) return found;
  }
}
async function removeFolder(db: SupabaseClient, userId: string) {
  for (const bucket of BUCKETS) {
    const paths = await listFiles(db, bucket, userId);
    for (let i = 0; i < paths.length; i += 100) {
      const part = paths.slice(i, i + 100),
        // An open case still needs these. They are cleared with the case.
        held = new Set(
          await must<string[]>(db.rpc("held_files", { paths: part })),
        ),
        free = part.filter((path) => !held.has(path));
      if (free.length) await must(db.storage.from(bucket).remove(free));
    }
  }
}
let nextPurge = 0;
/** Clears kept content and email records after their period. Once an hour is enough. */
export async function runPurge(db: SupabaseClient) {
  if (Date.now() < nextPurge) return 0;
  const cleared = await must<number>(db.rpc("purge_expired"));
  nextPurge = Date.now() + 3_600_000;
  return cleared;
}
/** Files, sign-in, then files again for an upload that was still running. */
export async function runDeletions(db: SupabaseClient) {
  const pending = await must<{ user_id: string }[]>(
    db.rpc("pending_account_deletions"),
  );
  for (const { user_id } of pending) {
    await removeFolder(db, user_id);
    const { error } = await db.auth.admin.deleteUser(user_id);
    if (error && error.status !== 404) throw error;
    await removeFolder(db, user_id);
    await must(db.rpc("finish_account_deletion", { target: user_id }));
  }
  return pending.length;
}
