import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import { live, useUserId } from "../matching/hooks";
import {
  PAGE,
  loadAppeals,
  loadCircles,
  loadComments,
  loadFeed,
  loadNotices,
  mediaUrl,
} from "./api";
import { openSuspension, type Post } from "./model";
const waiting = (state?: string) => state === "checking";
export function useFeed(
  feed: Parameters<typeof loadFeed>[0],
  latest = false,
  circle?: string,
) {
  const userId = useUserId();
  const query = useInfiniteQuery({
    ...live,
    queryKey: ["posts", userId, feed, latest, circle ?? null],
    queryFn: ({ pageParam }) =>
      loadFeed(feed, { latest, circle, skip: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      last.length < PAGE ? undefined : pages.length * PAGE,
    enabled: !!userId,
    // Own posts move from "being checked" to a result without a tap.
    refetchInterval: (q) =>
      feed === "mine" &&
      q.state.data?.pages.flat().some((p) => waiting(p.state))
        ? 2000
        : false,
  });
  // A post that arrives between two pages shifts the next page by one.
  const seen = new Set<string>();
  const posts = (query.data?.pages.flat() ?? []).filter(
    (p) => !seen.has(p.id) && seen.add(p.id),
  );
  return { ...query, posts };
}
export function usePost(id: string) {
  const userId = useUserId();
  return useQuery({
    ...live,
    queryKey: ["post", userId, id],
    queryFn: async () => (await loadFeed("post", { post: id }))[0] ?? null,
    enabled: !!userId && !!id,
    refetchInterval: (q) => (waiting(q.state.data?.state) ? 2000 : false),
  });
}
export function useComments(id: string) {
  const userId = useUserId();
  return useQuery({
    ...live,
    queryKey: ["comments", userId, id],
    queryFn: () => loadComments(id),
    enabled: !!userId && !!id,
    refetchInterval: (q) =>
      q.state.data?.some((k) => waiting(k.state)) ? 2000 : 20_000,
  });
}
export function useCircles() {
  const userId = useUserId();
  return useQuery({
    ...live,
    queryKey: ["circles", userId],
    queryFn: loadCircles,
    enabled: !!userId,
  });
}
export function useNotices() {
  const userId = useUserId();
  return useQuery({
    ...live,
    queryKey: ["notices", userId],
    queryFn: loadNotices,
    enabled: !!userId,
    refetchInterval: 15_000,
  });
}
export function useSuspension(enabled: boolean) {
  const userId = useUserId();
  const { data } = useQuery({
    ...live,
    queryKey: ["notices", userId],
    queryFn: loadNotices,
    enabled: enabled && !!userId,
    refetchInterval: 30_000,
  });
  return enabled && data ? openSuspension(data) : null;
}
export function useAppeals() {
  const userId = useUserId();
  return useQuery({
    ...live,
    queryKey: ["appeals", userId],
    queryFn: loadAppeals,
    enabled: !!userId,
  });
}
export const useMedia = (path: string) =>
  useQuery({
    ...live,
    queryKey: ["media", path],
    queryFn: () => mediaUrl(path),
    staleTime: 50 * 60_000,
  });
/** Changes a post in every list that is already on screen. */
export function patchPosts(
  client: QueryClient,
  match: (post: Post) => boolean,
  change: (post: Post) => Post | null,
) {
  const apply = (post: Post) => (match(post) ? change(post) : post);
  client.setQueriesData<InfiniteData<Post[], number>>(
    { queryKey: ["posts"] },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) =>
          page.map(apply).filter((p): p is Post => p !== null),
        ),
      },
  );
  client.setQueriesData<Post | null>({ queryKey: ["post"] }, (post) =>
    post ? apply(post) : post,
  );
}
export function useRefreshCommunity() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      ["posts", "post", "comments", "circles", "notices"].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
}
