import React, { useState } from "react";
import {
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  View,
} from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Bell, Plus, RefreshCw, UserRound } from "lucide-react-native";
import {
  AppButton,
  AppCard,
  AppText,
  Chip,
  EmptyState,
  IconButton,
  PageHeader,
  Row,
  ScreenContainer,
  go,
} from "../../components/ui";
import { Enter, Skeleton } from "../../components/motion/Enter";
import { SnowRefresh } from "../../components/motion/SnowRefresh";
import { tr } from "../../i18n";
import { colors as c } from "../../theme/tokens";
import {
  ACCOUNT_BADGE,
  AccountGate,
  Problem,
  useProblem,
} from "../matching/parts";
import { setMember } from "./api";
import { useCircles, useFeed, useNotices, useRefreshCommunity } from "./hooks";
import { CIRCLES, FEEDS, STATE_HELP, type Feed, type Post } from "./model";
import { PostCard } from "./parts";
function PostList({
  query,
  header,
  empty,
  showState,
}: {
  query: ReturnType<typeof useFeed>;
  header: React.ReactElement;
  empty: React.ReactElement;
  showState?: boolean;
}) {
  // Background refetches are silent; the snow belongs to a refresh the rider asked for.
  const [asked, setAsked] = useState(false),
    { refetch } = query;
  const refresh = () => {
    setAsked(true);
    // Long enough to be seen; the list stays usable meanwhile.
    void Promise.all([
      refetch(),
      new Promise((resolve) => setTimeout(resolve, 700)),
    ]).finally(() => setAsked(false));
  };
  return (
    <ScreenContainer scroll={false} style={{ paddingBottom: 0, gap: 0 }}>
      <SnowRefresh refreshing={asked} onRefresh={refresh}>
        <Row style={{ justifyContent: "space-between", minHeight: 44 }}>
          <AppText variant="caption" style={{ color: c.muted }}>
            Pull here for fresh snow
          </AppText>
          <IconButton
            icon={RefreshCw}
            label="Refresh posts"
            onPress={refresh}
          />
        </Row>
      </SnowRefresh>
      <FlatList<Post>
        testID="post-list"
        data={query.posts}
        keyExtractor={(post) => post.id}
        renderItem={({ item, index }) => (
          <Enter index={index}>
            <View style={{ paddingBottom: 18, gap: 8 }}>
              <PostCard post={item} />
              {showState && item.state !== "published" && (
                <AppText variant="label" style={{ color: c.muted }}>
                  {STATE_HELP[item.state]}
                </AppText>
              )}
              {showState && item.state === "draft" && (
                <AppButton
                  label="Continue draft"
                  variant="secondary"
                  onPress={() => go(`/community/create?id=${item.id}`)}
                />
              )}
            </View>
          </Enter>
        )}
        ListHeaderComponent={
          <View style={{ gap: 18, paddingBottom: 18 }}>
            {header}
            {!!query.error && (
              <Problem error={query.error} onRetry={() => void refetch()} />
            )}
          </View>
        }
        ListEmptyComponent={
          query.isPending ? (
            <Skeleton heights={[230, 300]} />
          ) : query.error ? undefined : (
            empty
          )
        }
        ListFooterComponent={
          query.isFetchingNextPage ? <Skeleton heights={[120]} /> : undefined
        }
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage)
            void query.fetchNextPage();
        }}
        onEndReachedThreshold={0.6}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={
          Platform.OS === "web" ? undefined : (
            <RefreshControl
              refreshing={asked}
              onRefresh={refresh}
              tintColor="transparent"
              colors={[c.accent]}
            />
          )
        }
      />
    </ScreenContainer>
  );
}
export function AccountCommunityScreen() {
  return (
    <AccountGate title="Community" needMember>
      {() => <FeedPage />}
    </AccountGate>
  );
}
function FeedPage() {
  const [feed, setFeed] = useState<Feed>("recommended"),
    [latest, setLatest] = useState(false),
    query = useFeed(feed, latest),
    unread = (useNotices().data ?? []).filter((n) => !n.read_at).length;
  return (
    <PostList
      query={query}
      header={
        <>
          <PageHeader
            title="Community"
            subtitle="Good turns, honest questions."
            right={
              <Row>
                <View>
                  <IconButton
                    icon={Bell}
                    label={unread ? "Notices, new" : "Notices"}
                    onPress={() => go("/community/notices")}
                  />
                  {unread > 0 && (
                    <View
                      style={{
                        position: "absolute",
                        right: 1,
                        top: 1,
                        width: 12,
                        height: 12,
                        borderRadius: 6,
                        backgroundColor: c.coral,
                      }}
                    />
                  )}
                </View>
                <IconButton
                  icon={UserRound}
                  label="My posts"
                  onPress={() => go("/community/mine")}
                />
                <IconButton
                  icon={Plus}
                  accent
                  label="Write a post"
                  onPress={() => go("/community/create")}
                />
              </Row>
            }
          />
          <Circles />
          <Row style={{ flexWrap: "wrap" }}>
            {Object.entries(FEEDS).map(([key, label]) => (
              <Chip
                key={key}
                label={label}
                selected={feed === key}
                onPress={() => setFeed(key as Feed)}
              />
            ))}
          </Row>
          <SortSwitch latest={latest} onChange={setLatest} />
        </>
      }
      empty={
        <EmptyState
          title="Fresh snow, no tracks yet."
          message={
            feed === "following"
              ? "Follow a rider to see their posts here."
              : "Nothing here yet. The first post could be yours."
          }
          action="Write a post"
          onPress={() => go("/community/create")}
        />
      }
    />
  );
}
function SortSwitch({
  latest,
  onChange,
}: {
  latest: boolean;
  onChange: (latest: boolean) => void;
}) {
  return (
    <Row>
      <AppText variant="label" style={{ color: c.muted }}>
        Order
      </AppText>
      <Chip
        label="Suggested"
        selected={!latest}
        onPress={() => onChange(false)}
      />
      <Chip label="Newest" selected={latest} onPress={() => onChange(true)} />
    </Row>
  );
}
function Circles() {
  const mine = useCircles().data ?? [];
  return (
    <View style={{ gap: 10 }}>
      <AppText variant="label" style={{ color: c.muted }}>
        Circles
      </AppText>
      <Row style={{ flexWrap: "wrap" }}>
        {Object.entries(CIRCLES).map(([slug, circle]) => (
          <Pressable
            key={slug}
            accessibilityRole="link"
            accessibilityLabel={`${tr(circle.name)}. ${tr(circle.about)}`}
            onPress={() => go(`/community/circle?slug=${slug}`)}
            style={{
              minHeight: 44,
              justifyContent: "center",
              paddingHorizontal: 16,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: mine.includes(slug) ? c.accent : c.border,
              backgroundColor: c.raised,
            }}
          >
            <AppText variant="label" style={{ fontWeight: "600" }}>
              {circle.name}
            </AppText>
          </Pressable>
        ))}
      </Row>
    </View>
  );
}
export function CircleScreen() {
  const { slug = "" } = useLocalSearchParams<{ slug: string }>();
  return (
    <AccountGate title="Circle" needMember>
      {(_, userId) => <CirclePage slug={slug} userId={userId} />}
    </AccountGate>
  );
}
function CirclePage({ slug, userId }: { slug: string; userId: string }) {
  const circle = CIRCLES[slug],
    [latest, setLatest] = useState(false),
    query = useFeed("circle", latest, slug),
    circles = useCircles(),
    member = circles.data?.includes(slug) ?? false,
    refresh = useRefreshCommunity(),
    { error, busy, run } = useProblem();
  if (!circle)
    return (
      <ScreenContainer>
        <PageHeader back badge={ACCOUNT_BADGE} title="Circle" />
        <EmptyState
          title="This circle does not exist."
          message="Go back and choose another one."
        />
      </ScreenContainer>
    );
  return (
    <PostList
      query={query}
      header={
        <>
          <PageHeader
            back
            badge={ACCOUNT_BADGE}
            title={circle.name}
            subtitle={circle.about}
          />
          <Row style={{ flexWrap: "wrap" }}>
            <AppButton
              label={member ? "Leave circle" : "Join circle"}
              variant={member ? "secondary" : "primary"}
              disabled={busy || circles.isPending}
              onPress={() =>
                void run(async () => {
                  await setMember(userId, slug, !member);
                  await refresh();
                })
              }
            />
            <AppButton
              label="Write a post"
              variant="secondary"
              onPress={() => go(`/community/create?circle=${slug}`)}
            />
          </Row>
          {!!error && <Problem error={error} />}
          <SortSwitch latest={latest} onChange={setLatest} />
        </>
      }
      empty={
        <EmptyState
          title="Fresh snow, no tracks yet."
          message="Nothing here yet. The first post could be yours."
        />
      }
    />
  );
}
export function MyPostsScreen() {
  return <AccountGate title="My posts">{() => <MyPosts />}</AccountGate>;
}
function MyPosts() {
  const [saved, setSaved] = useState(false),
    query = useFeed(saved ? "saved" : "mine"),
    { t } = useTranslation();
  return (
    <PostList
      query={query}
      showState={!saved}
      header={
        <>
          <PageHeader
            back
            badge={ACCOUNT_BADGE}
            title={saved ? "Saved posts" : "My posts"}
          />
          <Row>
            <Chip
              label="My posts"
              selected={!saved}
              onPress={() => setSaved(false)}
            />
            <Chip
              label="Saved"
              selected={saved}
              onPress={() => setSaved(true)}
            />
          </Row>
        </>
      }
      empty={
        <AppCard>
          <AppText localize={false} style={{ color: c.muted }}>
            {t(
              saved ? "Nothing saved yet." : "You have not written a post yet.",
            )}
          </AppText>
        </AppCard>
      }
    />
  );
}
