import React, { useCallback, useEffect, useState } from "react";
import { useIsFocused } from "expo-router";
import { ImageBackground, Pressable, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Heart,
  MessageCircle,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react-native";
import {
  AppButton,
  AppCard,
  AppText,
  Badge,
  EmptyState,
  IconButton,
  PageHeader,
  Row,
  ScreenContainer,
  go,
} from "../../components/ui";
import { Enter, Skeleton } from "../../components/motion/Enter";
import { SwipeDeck, type DeckItem } from "../../components/motion/SwipeDeck";
import { colors as c } from "../../theme/tokens";
import { images } from "../social/data";
import { loadDeck, swipe, undoSwipe, type Account } from "./api";
import { live, useLiveUpdates, useMatches } from "./hooks";
import { REGIONS, reasonText, type Card, type Purpose } from "./model";
import {
  ACCOUNT_BADGE,
  AccountGate,
  Problem,
  purposeLabel,
  usePhoto,
  useProblem,
} from "./parts";
export function AccountDiscoverScreen() {
  return (
    <AccountGate title="Find your people." needMember>
      {(account, userId) => <Discover account={account} userId={userId} />}
    </AccountGate>
  );
}
function PurposeTabs({
  value,
  onChange,
}: {
  value: Purpose;
  onChange: (value: Purpose) => void;
}) {
  return (
    <Row
      style={{
        backgroundColor: c.raised,
        borderRadius: 999,
        padding: 4,
        gap: 4,
      }}
    >
      {(["buddy", "dating"] as const).map((purpose) => (
        <Pressable
          key={purpose}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === purpose }}
          aria-selected={value === purpose}
          onPress={() => onChange(purpose)}
          style={{
            flex: 1,
            minHeight: 44,
            borderRadius: 999,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: value === purpose ? c.surface : "transparent",
          }}
        >
          <AppText
            style={{
              fontWeight: "600",
              color: value === purpose ? c.accent : c.muted,
            }}
          >
            {purposeLabel[purpose]}
          </AppText>
        </Pressable>
      ))}
    </Row>
  );
}
type Item = DeckItem & { card: Card };
const DECK_REFRESH_MS = 10_000;
function Discover({ account, userId }: { account: Account; userId: string }) {
  useLiveUpdates();
  const [purpose, setPurpose] = useState<Purpose>("buddy"),
    // Riders judged on this screen, so the next card shows before the server answers.
    [judged, setJudged] = useState<string[]>([]),
    { error, run } = useProblem(),
    client = useQueryClient(),
    focused = useIsFocused(),
    matches = useMatches();
  const profile = account.profile!,
    preferences = account.preferences,
    open =
      profile.discovery_enabled &&
      (purpose === "dating"
        ? !!account.dating
        : preferences?.buddy_enabled !== false);
  const deckKey = ["deck", userId, purpose];
  const deck = useQuery({
    ...live,
    queryKey: deckKey,
    queryFn: () => loadDeck(purpose),
    enabled: open,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  // An empty list fills by itself when someone joins, but only while a rider looks at it:
  // the server counts each card that it gives out.
  const { refetch } = deck,
    empty =
      open &&
      !!deck.data &&
      deck.data.every((card) => judged.includes(card.rider_id));
  useEffect(() => {
    if (!focused || !empty) return;
    void refetch();
    const timer = setInterval(() => void refetch(), DECK_REFRESH_MS);
    return () => clearInterval(timer);
  }, [focused, empty, refetch]);
  const items: Item[] = (deck.data ?? [])
    .filter((card) => !judged.includes(card.rider_id))
    .map((card) => ({ id: card.rider_id, name: card.display_name, card }));
  const reload = () => {
    setJudged([]);
    void client.resetQueries({ queryKey: ["deck", userId] });
  };
  const decide = useCallback(
    (item: Item, like: boolean) => {
      setJudged((all) => [...all, item.id]);
      void run(async () => {
        try {
          const match = await swipe(item.id, like, purpose);
          if (match) {
            await client.invalidateQueries({ queryKey: ["matches"] });
            go(`/discover/match?id=${match}`);
          }
        } catch (e) {
          // Not saved: the card comes back.
          setJudged((all) => all.filter((id) => id !== item.id));
          throw e;
        }
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run is recreated on each render but only sets state
    [client, purpose],
  );
  const undo = () =>
    void run(async () => {
      const id = await undoSwipe();
      if (id) {
        setJudged((all) => all.filter((v) => v !== id));
        if (!deck.data?.some((card) => card.rider_id === id)) reload();
      }
    });
  const fresh = (matches.data ?? []).filter((m) => !m.last_at),
    waiting = (matches.data ?? []).filter(
      (m) => m.reminder === "reply" || m.reminder === "start",
    );
  return (
    <ScreenContainer>
      <PageHeader
        title="Find your people."
        subtitle="Good turns. Even better company."
        right={
          <IconButton
            icon={MessageCircle}
            label="Matches and messages"
            onPress={() => go("/discover/matches")}
          />
        }
      />
      <Row style={{ justifyContent: "space-between" }}>
        <Badge tone="green">{ACCOUNT_BADGE}</Badge>
        <IconButton
          icon={SlidersHorizontal}
          label="Recommendation settings"
          onPress={() => go("/account/recommendations")}
        />
      </Row>
      <PurposeTabs value={purpose} onChange={setPurpose} />
      {(waiting.length > 0 || fresh.length > 0) && (
        <Enter>
          <Pressable
            accessibilityRole="button"
            onPress={() => go("/discover/matches")}
          >
            <AppCard>
              <Row>
                <Heart size={18} color={c.coral} fill={c.coral} />
                <AppText style={{ flex: 1 }}>
                  {waiting.length
                    ? "Someone has been waiting for you for over 24 hours."
                    : "You have a new match."}
                </AppText>
              </Row>
            </AppCard>
          </Pressable>
        </Enter>
      )}
      {!!error && <Problem error={error} />}
      {!profile.discovery_enabled ? (
        <EmptyState
          title="Discovery is paused."
          message="You are hidden and see no riders. Your matches still work."
          action="Recommendation settings"
          onPress={() => go("/account/recommendations")}
        />
      ) : !open ? (
        <EmptyState
          title={
            purpose === "dating" ? "Dating is off." : "Riding buddies is off."
          }
          message={
            purpose === "dating"
              ? "It stays off unless you turn it on. Your choices are private."
              : "Turn it on to meet people to ride with."
          }
          action={
            purpose === "dating"
              ? "Look at dating settings"
              : "Recommendation settings"
          }
          onPress={() =>
            go(
              purpose === "dating"
                ? "/account/dating"
                : "/account/recommendations",
            )
          }
        />
      ) : deck.error ? (
        <Problem error={deck.error} onRetry={() => void deck.refetch()} />
      ) : !deck.data ? (
        <Skeleton heights={[420]} />
      ) : items.length ? (
        <SwipeDeck
          items={items}
          onDecide={decide}
          onUndo={undo}
          undoDisabled={!judged.length}
          render={(item) => <RiderCard card={item.card} />}
        />
      ) : (
        <>
          <EmptyState
            title="You have seen everyone for now."
            message="New riders appear here by themselves. You can also widen your regions and level range."
            action="Look again"
            onPress={reload}
          />
          {!!judged.length && (
            <AppButton label="Undo last swipe" variant="ghost" onPress={undo} />
          )}
        </>
      )}
    </ScreenContainer>
  );
}
function RiderCard({ card }: { card: Card }) {
  const { t } = useTranslation(),
    photo = usePhoto(card.photo_path);
  return (
    <ImageBackground
      source={photo ? { uri: photo } : images.mountain}
      imageStyle={{ width: "100%", height: "100%", borderRadius: 24 }}
      style={{
        minHeight: 430,
        borderRadius: 24,
        overflow: "hidden",
        justifyContent: "flex-end",
        backgroundColor: c.raised,
      }}
    >
      <View style={{ padding: 20, gap: 10, backgroundColor: c.overlay }}>
        <AppText variant="title" localize={false}>
          {card.display_name}, {card.age}
        </AppText>
        <Row style={{ flexWrap: "wrap" }}>
          <Badge>{card.level}</Badge>
          <Badge>{card.stance}</Badge>
          {card.styles.map((style) => (
            <Badge key={style}>{style}</Badge>
          ))}
        </Row>
        <AppText variant="label">{REGIONS[card.region]}</AppText>
        {!!card.bio && <AppText localize={false}>{card.bio}</AppText>}
        <View style={{ gap: 6 }}>
          <AppText variant="caption" style={{ color: c.muted }}>
            Why you see this rider
          </AppText>
          {card.reasons.slice(0, 3).map((reason, i) => (
            <Row key={i} style={{ gap: 8 }}>
              <Sparkles size={14} color={c.accent} />
              <AppText variant="label" localize={false} style={{ flex: 1 }}>
                {reasonText(reason, (key, values = {}) => t(key, values))}
              </AppText>
            </Row>
          ))}
        </View>
        <AppText variant="caption" style={{ color: c.muted }}>
          Age is self-declared, not verified.
        </AppText>
      </View>
    </ImageBackground>
  );
}
