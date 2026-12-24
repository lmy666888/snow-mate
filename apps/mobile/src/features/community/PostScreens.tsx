import React, { useEffect, useRef, useState } from "react";
import { Image, Platform, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Ellipsis, ImagePlus, X } from "lucide-react-native";
import {
  AppButton,
  AppCard,
  AppText,
  Badge,
  BottomSheet,
  Chip,
  EmptyState,
  Field,
  IconButton,
  InfoRow,
  PageHeader,
  Row,
  ScreenContainer,
  go,
} from "../../components/ui";
import { Enter, Skeleton } from "../../components/motion/Enter";
import { colors as c } from "../../theme/tokens";
import { live } from "../matching/hooks";
import {
  ACCOUNT_BADGE,
  AccountGate,
  MultiChoice,
  PersonAvatar,
  Problem,
  useProblem,
} from "../matching/parts";
import {
  addComment,
  appeal,
  attachPhoto,
  loadDraft,
  loadResorts,
  markRead,
  saveDraft,
  submitPost,
  type Draft,
} from "./api";
import {
  useAppeals,
  useComments,
  useMedia,
  useNotices,
  usePost,
  useRefreshCommunity,
} from "./hooks";
import {
  CIRCLES,
  SAMPLE_RIDE,
  STATE_HELP,
  STATE_LABEL,
  TAGS,
  ago,
  canAppeal,
  noticeText,
  shareText,
  type Comment,
  type Notice,
  type Post,
} from "./model";
import { ContentMenu, HelpCard, PostCard, RideCardView, Toggle } from "./parts";
const EMPTY: Draft = {
  body: "",
  resort_id: null,
  circle: null,
  tags: [],
  ride_card: null,
};
interface Picked {
  uri: string;
  alt: string;
  /** Set once uploaded, so that a retry does not upload twice. */
  position?: number;
}
export function AccountComposeScreen() {
  const { id, circle } = useLocalSearchParams<{
    id?: string;
    circle?: string;
  }>();
  return (
    <AccountGate title="Write a post">
      {(_, userId) =>
        id ? (
          <SavedDraft id={id} userId={userId} />
        ) : (
          <Compose
            userId={userId}
            start={{
              ...EMPTY,
              circle: circle && circle in CIRCLES ? circle : null,
            }}
          />
        )
      }
    </AccountGate>
  );
}
function SavedDraft({ id, userId }: { id: string; userId: string }) {
  const draft = useQuery({
    ...live,
    queryKey: ["draft", id],
    queryFn: () => loadDraft(id),
    gcTime: 0,
  });
  if (draft.data?.state === "draft") {
    const { body, resort_id, circle, tags, ride_card, post_media } = draft.data;
    return (
      <Compose
        id={id}
        userId={userId}
        used={post_media.map((m) => m.position)}
        start={{ body, resort_id, circle, tags, ride_card }}
      />
    );
  }
  return (
    <ScreenContainer>
      <PageHeader back badge={ACCOUNT_BADGE} title="Write a post" />
      {draft.isPending ? (
        <Skeleton />
      ) : draft.error ? (
        <Problem error={draft.error} onRetry={() => void draft.refetch()} />
      ) : (
        <EmptyState
          title="Already sent."
          message="A post cannot be edited after it was sent for its check."
        />
      )}
    </ScreenContainer>
  );
}
function Compose({
  id: known,
  userId,
  start,
  used = [],
}: {
  id?: string;
  userId: string;
  start: Draft;
  used?: number[];
}) {
  const id = useRef<string | null>(known ?? null),
    [draft, setDraft] = useState(start),
    [photos, setPhotos] = useState<Picked[]>([]),
    { error, busy, run } = useProblem(),
    refresh = useRefreshCommunity(),
    { t } = useTranslation(),
    resorts = useQuery({
      ...live,
      queryKey: ["resorts"],
      queryFn: loadResorts,
    });
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const room = 4 - used.length - photos.length,
    empty =
      !draft.body.trim() && !draft.ride_card && !photos.length && !used.length;
  const save = async () => {
    id.current = await saveDraft(userId, id.current, draft);
    const taken = new Set([
      ...used,
      ...photos.flatMap((p) => p.position ?? []),
    ]);
    for (const photo of photos) {
      if (photo.position !== undefined) continue;
      const position = [0, 1, 2, 3].find((n) => !taken.has(n))!;
      await attachPhoto(userId, id.current, position, photo);
      taken.add(position);
      setPhotos((all) =>
        all.map((p) => (p.uri === photo.uri ? { ...p, position } : p)),
      );
    }
    return id.current;
  };
  const leave = async () => {
    await refresh();
    router.dismissTo("/(tabs)/community");
    go("/community/mine");
  };
  return (
    <ScreenContainer>
      <PageHeader back badge={ACCOUNT_BADGE} title="Write a post" />
      <Field
        label="What happened on the mountain?"
        value={draft.body}
        onChangeText={(body) => set({ body })}
        multiline
      />
      {draft.body.length > 2000 && (
        <AppText accessibilityRole="alert" style={{ color: c.coral }}>
          Up to 2,000 characters.
        </AppText>
      )}
      <AppCard>
        <Row style={{ justifyContent: "space-between" }}>
          <AppText style={{ flex: 1 }}>Pictures</AppText>
          <AppText variant="label" localize={false}>
            {4 - room} / 4
          </AppText>
        </Row>
        {photos.map((photo, i) => (
          <Row key={photo.uri} style={{ alignItems: "flex-start" }}>
            <Image
              source={{ uri: photo.uri }}
              accessibilityLabel={photo.alt}
              style={{ width: 72, height: 72, borderRadius: 12 }}
            />
            <View style={{ flex: 1 }}>
              {photo.position === undefined ? (
                <Field
                  label="Describe the picture for people who cannot see it"
                  value={photo.alt}
                  onChangeText={(alt) =>
                    setPhotos((all) =>
                      all.map((p, n) =>
                        n === i ? { ...p, alt: alt.slice(0, 200) } : p,
                      ),
                    )
                  }
                />
              ) : (
                <AppText style={{ color: c.muted }}>Uploaded</AppText>
              )}
            </View>
            {photo.position === undefined && (
              <IconButton
                icon={X}
                label="Remove picture"
                onPress={() =>
                  setPhotos((all) => all.filter((_, n) => n !== i))
                }
              />
            )}
          </Row>
        ))}
        <AppButton
          label="Add pictures"
          icon={ImagePlus}
          variant="secondary"
          disabled={busy || room <= 0}
          onPress={() =>
            void run(async () => {
              const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ["images"],
                allowsMultipleSelection: true,
                selectionLimit: room,
                exif: false,
              });
              if (!result.canceled)
                setPhotos((all) => [
                  ...all,
                  ...result.assets
                    .slice(0, room)
                    .map(({ uri }) => ({ uri, alt: "" })),
                ]);
            })
          }
        />
        <AppText variant="label" style={{ color: c.muted }}>
          Location and camera data are removed. A person looks at every picture
          before others can see it. Only post people who agreed.
        </AppText>
      </AppCard>
      <AppCard>
        <Toggle
          label="Attach a ride result"
          value={!!draft.ride_card}
          onChange={(on) => set({ ride_card: on ? SAMPLE_RIDE : null })}
        />
        {draft.ride_card && <RideCardView ride={draft.ride_card} />}
        <AppText variant="label" style={{ color: c.muted }}>
          Example numbers from a simulated ride. No real ride has been recorded
          yet.
        </AppText>
      </AppCard>
      <AppCard>
        <MultiChoice
          label="Circle (optional)"
          options={Object.fromEntries(
            Object.entries(CIRCLES).map(([slug, v]) => [slug, v.name]),
          )}
          value={draft.circle ? [draft.circle] : []}
          onChange={(v) => set({ circle: v.at(-1) ?? null })}
        />
        <MultiChoice
          label="Moves (up to 5)"
          options={TAGS}
          value={draft.tags}
          max={5}
          onChange={(tags) => set({ tags })}
        />
        <View style={{ gap: 10 }}>
          <AppText variant="label" style={{ color: c.muted }}>
            Resort (optional, visible to others)
          </AppText>
          <Row style={{ flexWrap: "wrap" }}>
            {resorts.data?.map((r) => (
              <Chip
                key={r.id}
                label={r.name}
                selected={draft.resort_id === r.id}
                onPress={() =>
                  set({ resort_id: draft.resort_id === r.id ? null : r.id })
                }
              />
            ))}
          </Row>
        </View>
      </AppCard>
      <InfoRow
        label="Community guidelines"
        onPress={() => go("/community/guidelines")}
      />
      {!!error && <Problem error={error} />}
      <AppButton
        label={busy ? t("Sending…") : "Send for its check"}
        disabled={busy || empty || draft.body.length > 2000}
        onPress={() =>
          void run(async () => {
            await submitPost(await save());
            await leave();
          })
        }
      />
      <AppButton
        label="Save draft"
        variant="secondary"
        disabled={busy || empty || draft.body.length > 2000}
        onPress={() =>
          void run(async () => {
            await save();
            await leave();
          })
        }
      />
    </ScreenContainer>
  );
}
export function AccountPostScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  return (
    <AccountGate title="Post">
      {(_, userId) => <PostPage id={id} userId={userId} />}
    </AccountGate>
  );
}
function PostPage({ id, userId }: { id: string; userId: string }) {
  const post = usePost(id),
    comments = useComments(id),
    refresh = useRefreshCommunity(),
    { error, busy, run } = useProblem(),
    [text, setText] = useState("");
  const open =
    post.data?.state === "published" || post.data?.state === "limited";
  return (
    <ScreenContainer>
      <PageHeader back badge={ACCOUNT_BADGE} title="Post" />
      {post.isPending ? (
        <Skeleton />
      ) : post.error ? (
        <Problem error={post.error} onRetry={() => void post.refetch()} />
      ) : !post.data ? (
        <EmptyState
          title="This post is not available."
          message="It may have been removed, or it is not visible to you."
        />
      ) : (
        <>
          <PostCard post={post.data} detail />
          <AppText accessibilityRole="header" variant="title">
            Comments
          </AppText>
          {comments.data?.map((comment, i) => (
            <Enter key={comment.id} index={i}>
              <CommentRow
                comment={comment}
                own={comment.author_id === userId}
              />
            </Enter>
          ))}
          {comments.data?.length === 0 && (
            <AppText style={{ color: c.muted }}>
              No comments yet. A kind one goes a long way.
            </AppText>
          )}
          {!!comments.error && <Problem error={comments.error} />}
          {open && (
            <>
              <Field
                label="Add a comment"
                value={text}
                onChangeText={setText}
                multiline
              />
              <AppButton
                label="Send comment"
                disabled={busy || !text.trim() || text.length > 1000}
                onPress={() =>
                  void run(async () => {
                    await addComment(id, userId, text.trim());
                    setText("");
                    await refresh();
                  })
                }
              />
            </>
          )}
          {!!error && <Problem error={error} />}
        </>
      )}
    </ScreenContainer>
  );
}
function CommentRow({ comment, own }: { comment: Comment; own: boolean }) {
  const [menu, setMenu] = useState(false),
    [shown, setShown] = useState(false),
    { i18n } = useTranslation(),
    covered = comment.state === "limited" && !own && !shown;
  return (
    <Row style={{ alignItems: "flex-start" }}>
      <PersonAvatar name={comment.author_name} size={36} />
      <View style={{ flex: 1, gap: 6 }}>
        <Row>
          <AppText localize={false} style={{ fontWeight: "600" }}>
            {comment.author_name}
          </AppText>
          <AppText localize={false} variant="label" style={{ color: c.muted }}>
            {ago(comment.created_at, i18n.language)}
          </AppText>
        </Row>
        {comment.state !== "published" && (own || covered) && (
          <Badge tone="gold">{STATE_LABEL[comment.state]}</Badge>
        )}
        {comment.show_help && <HelpCard />}
        {covered ? (
          <AppButton
            label="Show anyway"
            variant="secondary"
            onPress={() => setShown(true)}
          />
        ) : (
          <AppText localize={false}>{comment.body}</AppText>
        )}
        {own && comment.state !== "published" && (
          <AppText variant="label" style={{ color: c.muted }}>
            {STATE_HELP[comment.state]}
          </AppText>
        )}
      </View>
      <IconButton
        icon={Ellipsis}
        label="More about this comment"
        onPress={() => setMenu(true)}
      />
      <ContentMenu
        kind="comment"
        subject={comment}
        visible={menu}
        onClose={() => setMenu(false)}
      />
    </Row>
  );
}
export function NoticesScreen() {
  return (
    <AccountGate title="Notices" needProfile={false}>
      {(_, userId) => <Notices userId={userId} />}
    </AccountGate>
  );
}
function Notices({ userId }: { userId: string }) {
  const notices = useNotices(),
    appeals = useAppeals(),
    { t, i18n } = useTranslation(),
    [about, setAbout] = useState<Notice | null>(null),
    [text, setText] = useState(""),
    { error, busy, run } = useProblem(),
    first = notices.data?.some((n) => !n.read_at);
  useEffect(() => {
    // Marking as read may fail without harm; the dot then stays.
    if (first) void markRead(userId).catch(() => {});
  }, [first, userId]);
  return (
    <ScreenContainer>
      <PageHeader back badge={ACCOUNT_BADGE} title="Notices" />
      {notices.isPending && <Skeleton heights={[110, 110]} />}
      {!!notices.error && (
        <Problem error={notices.error} onRetry={() => void notices.refetch()} />
      )}
      {notices.data?.length === 0 && (
        <AppText style={{ color: c.muted }}>
          Decisions about your posts and reports appear here.
        </AppText>
      )}
      {notices.data?.map((n, i) => {
        const appealed = appeals.data?.some((a) => a.case_id === n.case_id);
        return (
          <Enter key={n.id} index={i}>
            {n.type === "help" ? (
              <HelpCard />
            ) : (
              <AppCard>
                <AppText localize={false}>
                  {noticeText(n, (key, values) => t(key, values ?? {}))}
                </AppText>
                <AppText
                  localize={false}
                  variant="label"
                  style={{ color: c.muted }}
                >
                  {ago(n.created_at, i18n.language)}
                </AppText>
                {n.category === "self_harm" && <HelpCard />}
                {canAppeal(n) &&
                  (appealed ? (
                    <AppText variant="label">Appeal sent</AppText>
                  ) : (
                    <AppButton
                      label="Appeal"
                      variant="secondary"
                      onPress={() => {
                        setAbout(n);
                        setText("");
                      }}
                    />
                  ))}
              </AppCard>
            )}
          </Enter>
        );
      })}
      <InfoRow
        label="Community guidelines"
        onPress={() => go("/community/guidelines")}
      />
      <BottomSheet
        visible={!!about}
        title="Appeal"
        onClose={() => setAbout(null)}
      >
        <AppText style={{ color: c.muted }}>
          Another person than the one who decided reads this. One appeal per
          decision.
        </AppText>
        <Field
          label="Why should the decision change?"
          value={text}
          onChangeText={setText}
          multiline
        />
        <AppButton
          label="Send appeal"
          disabled={busy || !text.trim() || text.length > 1000}
          onPress={() =>
            void run(async () => {
              await appeal(about!.case_id!, text.trim());
              await appeals.refetch();
              setAbout(null);
            })
          }
        />
        {!!error && <Problem error={error} />}
      </BottomSheet>
    </ScreenContainer>
  );
}
export function GuidelinesScreen() {
  return (
    <ScreenContainer>
      <PageHeader
        back
        badge={ACCOUNT_BADGE}
        title="Community guidelines"
        subtitle="Draft. A lawyer has not reviewed it yet."
      />
      {[
        "Be kind. Criticize a turn, never a person.",
        "No sexual content, hate, threats, harassment or scams.",
        "Never post private images of someone without their consent.",
        "Anything that sexualizes or endangers minors is removed and can be reported to the authorities.",
        "Do not post phone numbers, addresses or other contact details.",
        "Do not encourage riding in closed terrain, ducking ropes or riding out of control.",
        "Nobody is rated here: no scores for people or looks.",
      ].map((rule) => (
        <AppCard key={rule}>
          <AppText>{rule}</AppText>
        </AppCard>
      ))}
      <AppText style={{ color: c.muted }}>
        Simple local rules check every text. A person looks at pictures, reports
        and appeals. Rules make mistakes, so you can appeal a decision once.
      </AppText>
    </ScreenContainer>
  );
}
export function ShareScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  return (
    <AccountGate title="Share picture">
      {(_, userId) => <SharePage id={id} userId={userId} />}
    </AccountGate>
  );
}
function SharePage({ id, userId }: { id: string; userId: string }) {
  const post = usePost(id);
  return (
    <ScreenContainer>
      <PageHeader back badge={ACCOUNT_BADGE} title="Share picture" />
      {post.isPending ? (
        <Skeleton />
      ) : post.data?.author_id === userId ? (
        <ShareCard post={post.data} />
      ) : (
        <EmptyState
          title="This post is not available."
          message="You can only make a picture of your own posts."
        />
      )}
    </ScreenContainer>
  );
}
function ShareCard({ post }: { post: Post }) {
  const card = useRef<React.ComponentRef<typeof View>>(null),
    [withPhoto, setWithPhoto] = useState(false),
    { error, busy, run } = useProblem(),
    { body, ride } = shareText(post);
  return (
    <>
      <View
        ref={card}
        collapsable={false}
        testID="share-card"
        style={{
          padding: 26,
          gap: 18,
          borderRadius: 26,
          backgroundColor: c.background,
          borderWidth: 1,
          borderColor: c.border,
        }}
      >
        <AppText
          style={{
            fontFamily: "SnowmateScript",
            fontSize: 36,
            lineHeight: 44,
            color: c.accent,
          }}
        >
          Snowmate
        </AppText>
        {withPhoto && post.media[0] && <SharePhoto path={post.media[0].path} />}
        {!!body && (
          <AppText localize={false} style={{ fontSize: 19, lineHeight: 29 }}>
            {body}
          </AppText>
        )}
        {ride && <RideCardView ride={ride} />}
      </View>
      {post.media.length > 0 && (
        <Toggle
          label="Include the first picture"
          value={withPhoto}
          onChange={setWithPhoto}
        />
      )}
      <AppText style={{ color: c.muted }}>
        No resort, region, date, map or name is added. Check that your own words
        and picture do not give a place away.
      </AppText>
      <AppButton
        label={Platform.OS === "web" ? "Save picture" : "Share picture"}
        disabled={busy}
        onPress={() =>
          void run(async () => {
            if (Platform.OS === "web") {
              const link = document.createElement("a");
              link.href = await captureRef(card, {
                format: "png",
                result: "data-uri",
              });
              link.download = "snowmate.png";
              link.click();
            } else
              await Sharing.shareAsync(
                await captureRef(card, { format: "png", result: "tmpfile" }),
                { mimeType: "image/png" },
              );
          })
        }
      />
      {!!error && <Problem error={error} />}
    </>
  );
}
function SharePhoto({ path }: { path: string }) {
  const uri = useMedia(path).data;
  return uri ? (
    <Image
      source={{ uri }}
      style={{ width: "100%", height: 240, borderRadius: 18 }}
    />
  ) : (
    <Skeleton heights={[240]} />
  );
}
