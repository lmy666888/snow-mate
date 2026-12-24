import React, { useRef, useState } from "react";
import { Image, Linking, Pressable, Switch, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Bookmark,
  CircleAlert,
  Ellipsis,
  HeartHandshake,
  MapPin,
  MessageCircle,
  Share as ShareIcon,
} from "lucide-react-native";
import {
  AppButton,
  AppCard,
  AppText,
  Badge,
  BottomSheet,
  ChoiceGroup,
  Field,
  IconButton,
  Row,
  go,
} from "../../components/ui";
import { LikeButton } from "../../components/motion/LikeButton";
import {
  PhotoViewer,
  type OpenPhoto,
} from "../../components/motion/PhotoViewer";
import { tr } from "../../i18n";
import { colors as c } from "../../theme/tokens";
import { blockRider } from "../matching/api";
import { useAccount, useUserId } from "../matching/hooks";
import { REGIONS } from "../matching/model";
import { PersonAvatar, Problem, useProblem } from "../matching/parts";
import {
  deleteComment,
  deletePost,
  fileReport,
  setFollowing,
  setHidden,
  setLiked,
  setSaved,
} from "./api";
import { patchPosts, useMedia, useRefreshCommunity } from "./hooks";
import {
  CIRCLES,
  REPORT_CATEGORIES,
  STATE_LABEL,
  TAGS,
  ago,
  helpLine,
  postReason,
  type Comment,
  type Post,
  type PostMedia,
  type RideCard,
} from "./model";
/** Shown to the writer and to readers. It stands in front of any decision about the content. */
export function HelpCard() {
  const region = useAccount().data?.profile?.home_region,
    line = helpLine(region);
  return (
    <AppCard style={{ borderColor: c.accent }}>
      <Row style={{ alignItems: "flex-start" }}>
        <HeartHandshake color={c.accent} size={24} />
        <View style={{ flex: 1, gap: 8 }}>
          <AppText variant="title" style={{ fontSize: 19 }}>
            You do not have to carry this alone.
          </AppText>
          {line ? (
            <AppText>{line.about}</AppText>
          ) : (
            <AppText>Find a line in your country at findahelpline.com.</AppText>
          )}
          <AppText style={{ color: c.muted }}>
            In immediate danger, call the local emergency number. Telling one
            person you trust also helps.
          </AppText>
        </View>
      </Row>
      {line ? (
        <Row style={{ flexWrap: "wrap" }}>
          <AppButton
            label={`${tr("Call")} ${line.number}`}
            onPress={() => void Linking.openURL(`tel:${line.number}`)}
          />
          {line.text && (
            <AppButton
              label={`${tr("Text")} ${line.number}`}
              variant="secondary"
              onPress={() => void Linking.openURL(`sms:${line.number}`)}
            />
          )}
        </Row>
      ) : (
        <AppButton
          label="Find a help line"
          onPress={() => void Linking.openURL("https://findahelpline.com")}
        />
      )}
    </AppCard>
  );
}
export function RideCardView({ ride }: { ride: RideCard }) {
  const { t } = useTranslation();
  const facts: [string, string][] = [
    [String(ride.runs), t("runs")],
    [`${ride.vertical_m.toLocaleString()} m`, t("vertical")],
    [`${ride.top_speed_kmh} km/h`, t("top speed")],
    [
      `${Math.floor(ride.minutes / 60)}:${String(ride.minutes % 60).padStart(2, "0")}`,
      t("time"),
    ],
  ];
  return (
    <View
      accessible
      accessibilityLabel={`${t("Ride result")}. ${t("SIMULATED")}. ${facts.map((f) => f.join(" ")).join(", ")}`}
      style={{
        borderRadius: 18,
        padding: 16,
        gap: 12,
        backgroundColor: c.raised,
      }}
    >
      <Row style={{ justifyContent: "space-between" }}>
        <AppText variant="label" style={{ fontWeight: "700" }}>
          Ride result
        </AppText>
        <Badge tone="gold">SIMULATED</Badge>
      </Row>
      <Row style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        {facts.map(([value, label]) => (
          <View key={label}>
            <AppText
              localize={false}
              style={{ fontSize: 19, fontWeight: "600" }}
            >
              {value}
            </AppText>
            <AppText
              localize={false}
              variant="caption"
              style={{ color: c.muted }}
            >
              {label}
            </AppText>
          </View>
        ))}
      </Row>
    </View>
  );
}
function Photo({
  media,
  onOpen,
}: {
  media: PostMedia;
  onOpen: (photo: OpenPhoto) => void;
}) {
  const uri = useMedia(media.path).data,
    box = useRef<React.ComponentRef<typeof View>>(null),
    ratio = media.width / media.height;
  return (
    <Pressable
      ref={box}
      accessibilityRole="button"
      accessibilityLabel={`${tr("Open picture")}: ${media.alt || tr("no description")}`}
      disabled={!uri}
      onPress={() =>
        box.current?.measureInWindow((x, y, width, height) =>
          onOpen({
            uri: uri!,
            alt: media.alt,
            ratio,
            from: { x, y, width, height },
          }),
        )
      }
      style={{
        flexGrow: 1,
        flexBasis: "46%",
        aspectRatio: Math.min(1.8, Math.max(0.8, ratio)),
        borderRadius: 18,
        overflow: "hidden",
        backgroundColor: c.raised,
      }}
    >
      {uri && (
        <Image source={{ uri }} style={{ width: "100%", height: "100%" }} />
      )}
    </Pressable>
  );
}
export function Photos({ media }: { media: PostMedia[] }) {
  const [open, setOpen] = useState<OpenPhoto | null>(null);
  if (!media.length) return null;
  return (
    <Row style={{ flexWrap: "wrap" }}>
      {media.map((m) => (
        <Photo key={m.path} media={m} onOpen={setOpen} />
      ))}
      {open && <PhotoViewer photo={open} onClosed={() => setOpen(null)} />}
    </Row>
  );
}
/** Limited content stays readable, but only after a tap. */
function Cover({ help, children }: React.PropsWithChildren<{ help: boolean }>) {
  const [shown, setShown] = useState(false);
  if (shown)
    return (
      <>
        {help && <HelpCard />}
        {children}
      </>
    );
  return (
    <View style={{ gap: 12 }}>
      {help && <HelpCard />}
      <Row style={{ alignItems: "flex-start" }}>
        <CircleAlert color={c.gold} size={20} />
        <AppText style={{ flex: 1, color: c.muted }}>
          This is shown with limits. It may include contact details or something
          upsetting.
        </AppText>
      </Row>
      <AppButton
        label="Show anyway"
        variant="secondary"
        onPress={() => setShown(true)}
      />
    </View>
  );
}
export function PostCard({ post, detail }: { post: Post; detail?: boolean }) {
  const { t, i18n } = useTranslation(),
    userId = useUserId(),
    client = useQueryClient(),
    { error, run } = useProblem(),
    [menu, setMenu] = useState(false),
    own = post.author_id === userId,
    open = post.state === "published" || post.state === "limited";
  // The change shows at once and is taken back if the server refuses.
  const change = (patch: Partial<Post>, action: () => Promise<unknown>) => {
    const same = (p: Post) => p.id === post.id;
    patchPosts(client, same, (p) => ({ ...p, ...patch }));
    void run(action).then((ok) => {
      if (!ok)
        patchPosts(client, same, (p) => ({ ...p, ...pick(post, patch) }));
    });
  };
  const content = (
    <>
      {!!post.body && (
        <AppText localize={false} selectable={detail}>
          {post.body}
        </AppText>
      )}
      <Photos media={post.media} />
      {post.ride_card && <RideCardView ride={post.ride_card} />}
    </>
  );
  return (
    <AppCard style={{ gap: 14 }}>
      <Row>
        <PersonAvatar name={post.author_name} size={42} />
        <View style={{ flex: 1 }}>
          <AppText localize={false} style={{ fontWeight: "600" }}>
            {post.author_name}
          </AppText>
          <AppText localize={false} variant="label" style={{ color: c.muted }}>
            {t(post.author_level)} ·{" "}
            {ago(post.published_at ?? post.created_at, i18n.language)}
          </AppText>
        </View>
        {!own && (
          <AppButton
            label={post.following ? "Following" : "Follow"}
            variant="secondary"
            style={{ minHeight: 44, paddingVertical: 8 }}
            onPress={() => {
              const on = !post.following,
                byAuthor = (p: Post) => p.author_id === post.author_id;
              patchPosts(client, byAuthor, (p) => ({ ...p, following: on }));
              void run(() => setFollowing(userId, post.author_id, on)).then(
                (ok) => {
                  if (!ok)
                    patchPosts(client, byAuthor, (p) => ({
                      ...p,
                      following: !on,
                    }));
                },
              );
            }}
          />
        )}
        <IconButton
          icon={Ellipsis}
          label="More about this post"
          onPress={() => setMenu(true)}
        />
      </Row>
      {own && post.state !== "published" && (
        <Badge tone="gold">{STATE_LABEL[post.state]}</Badge>
      )}
      {(post.circle || post.resort || post.tags.length > 0) && (
        <Row style={{ flexWrap: "wrap" }}>
          {post.circle && (
            <Badge>{CIRCLES[post.circle]?.name ?? post.circle}</Badge>
          )}
          {post.resort && (
            <Row style={{ gap: 4 }}>
              <MapPin size={13} color={c.muted} />
              <AppText variant="label" style={{ color: c.muted }}>
                {`${t(post.resort)}${post.region_code ? ` · ${t(REGIONS[post.region_code] ?? post.region_code)}` : ""}`}
              </AppText>
            </Row>
          )}
          {post.tags.map((tag) => (
            <Badge key={tag} tone="muted">
              {TAGS[tag] ?? tag}
            </Badge>
          ))}
        </Row>
      )}
      {post.state === "limited" && !own ? (
        <Cover help={post.show_help}>{content}</Cover>
      ) : (
        <>
          {post.show_help && <HelpCard />}
          {content}
        </>
      )}
      {open && (
        <Row style={{ justifyContent: "space-between" }}>
          <Row style={{ gap: 18 }}>
            <LikeButton
              liked={post.liked}
              count={post.likes}
              onChange={(liked) =>
                change({ liked, likes: post.likes + (liked ? 1 : -1) }, () =>
                  setLiked(post.id, userId, liked),
                )
              }
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr("Open comments")}
              accessibilityValue={{ text: String(post.comments) }}
              disabled={detail}
              onPress={() => go(`/community/post?id=${post.id}`)}
              style={{
                minHeight: 44,
                minWidth: 44,
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
              }}
            >
              <MessageCircle size={22} color={c.text} />
              <AppText variant="label" localize={false}>
                {post.comments}
              </AppText>
            </Pressable>
          </Row>
          <Row>
            {own && (
              <IconButton
                icon={ShareIcon}
                label="Make a share picture"
                onPress={() => go(`/community/share?id=${post.id}`)}
              />
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr(
                post.saved ? "Remove from saved" : "Save post",
              )}
              onPress={() =>
                change({ saved: !post.saved }, () =>
                  setSaved(post.id, userId, !post.saved),
                )
              }
              style={{
                width: 44,
                height: 44,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Bookmark
                size={22}
                color={post.saved ? c.accent : c.text}
                fill={post.saved ? c.accent : "transparent"}
              />
            </Pressable>
          </Row>
        </Row>
      )}
      {post.reasons.length > 0 && !own && (
        <AppText localize={false} variant="label" style={{ color: c.muted }}>
          {post.reasons
            .slice(0, 2)
            .map((r) => postReason(r, (key, values) => t(key, values ?? {})))
            .join(" · ")}
        </AppText>
      )}
      {!!error && <Problem error={error} />}
      <ContentMenu
        kind="post"
        subject={post}
        visible={menu}
        onClose={() => setMenu(false)}
      />
    </AppCard>
  );
}
const pick = (post: Post, patch: Partial<Post>) =>
  Object.fromEntries(
    Object.keys(patch).map((key) => [key, post[key as keyof Post]]),
  );
/** Report, hide, block; or delete for the author. */
export function ContentMenu({
  kind,
  subject,
  visible,
  onClose,
}: {
  kind: "post" | "comment";
  subject: Post | Comment;
  visible: boolean;
  onClose: () => void;
}) {
  const userId = useUserId(),
    refresh = useRefreshCommunity(),
    { error, busy, run } = useProblem(),
    [category, setCategory] = useState("harassment"),
    [note, setNote] = useState(""),
    [sent, setSent] = useState(false),
    [sure, setSure] = useState(false);
  const labels = Object.values(REPORT_CATEGORIES);
  const act = (action: () => Promise<unknown>) =>
    void run(async () => {
      await action();
      onClose();
      await refresh();
    });
  if (subject.author_id === userId)
    return (
      <BottomSheet
        visible={visible}
        title={kind === "post" ? "Your post" : "Your comment"}
        onClose={onClose}
      >
        <AppText style={{ color: c.muted }}>
          Deleting removes it and its pictures for everyone. This cannot be
          undone.
        </AppText>
        <AppText style={{ color: c.muted }}>
          If it is under review, reviewers can still see it until they have
          decided. Nobody else can.
        </AppText>
        <AppButton
          label={sure ? "Yes, delete it" : "Delete"}
          variant={sure ? "primary" : "secondary"}
          disabled={busy}
          onPress={() =>
            sure
              ? act(() =>
                  kind === "post"
                    ? deletePost(subject.id)
                    : deleteComment(subject.id),
                )
              : setSure(true)
          }
        />
        {!!error && <Problem error={error} />}
      </BottomSheet>
    );
  return (
    <BottomSheet visible={visible} title="Report or hide" onClose={onClose}>
      <ChoiceGroup
        label="What is wrong?"
        options={labels}
        value={REPORT_CATEGORIES[category]}
        onChange={(label) => {
          setCategory(
            Object.keys(REPORT_CATEGORIES)[labels.indexOf(label)] ?? "other",
          );
          setSent(false);
        }}
      />
      {category === "self_harm" && <HelpCard />}
      <Field
        label="Details (optional)"
        value={note}
        onChangeText={setNote}
        multiline
      />
      <AppText style={{ color: c.muted }}>
        The other person is never told who reported. You get a notice with the
        result.
      </AppText>
      <AppButton
        label={sent ? "Report sent" : "Send report"}
        disabled={busy || sent || note.length > 1000}
        onPress={() =>
          void run(async () => {
            await fileReport(kind, subject.id, category, note);
            await refresh();
          }).then(setSent)
        }
      />
      {kind === "post" && (
        <AppButton
          label="Hide this post"
          variant="secondary"
          disabled={busy}
          onPress={() => act(() => setHidden(subject.id, userId, true))}
        />
      )}
      <AppButton
        label={sure ? "Yes, block this rider" : "Block this rider"}
        variant="secondary"
        disabled={busy}
        onPress={() =>
          sure
            ? act(() => blockRider(userId, subject.author_id))
            : setSure(true)
        }
      />
      {!!error && <Problem error={error} />}
    </BottomSheet>
  );
}
export function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Row style={{ justifyContent: "space-between", minHeight: 44 }}>
      <AppText style={{ flex: 1 }}>{label}</AppText>
      <Switch
        accessibilityLabel={tr(label)}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: c.accent, false: c.border }}
      />
    </Row>
  );
}
