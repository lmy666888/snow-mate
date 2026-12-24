import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Clock, MessageCircle, ShieldCheck } from "lucide-react-native";
import {
  AppButton,
  AppCard,
  AppText,
  Badge,
  BottomSheet,
  ChoiceGroup,
  EmptyState,
  Field,
  PageHeader,
  Row,
  ScreenContainer,
  go,
} from "../../components/ui";
import { Enter, Skeleton } from "../../components/motion/Enter";
import { MatchMoment } from "../../components/motion/MatchMoment";
import { colors as c } from "../../theme/tokens";
import {
  blockRider,
  loadMessages,
  reportRider,
  sendMessage,
  setFirstSpeaker,
  type Account,
} from "./api";
import { live, useLiveUpdates, useMatches } from "./hooks";
import { MESSAGE_MAX, REGIONS, type MatchRow } from "./model";
import {
  ACCOUNT_BADGE,
  AccountGate,
  PersonAvatar,
  Problem,
  purposeLabel,
  useProblem,
} from "./parts";
const reminders: Record<string, string> = {
  start: "Matched over 24 hours ago. Say hello?",
  reply: "Waiting for your reply for over 24 hours.",
  waiting: "No reply yet. They may be on the mountain.",
};
function NoMatch() {
  return (
    <EmptyState
      title="Conversation unavailable."
      message="Chats open after both riders like each other. This one is not available to you."
      action="Matches and messages"
      onPress={() => router.replace("/discover/matches")}
    />
  );
}
export function AccountMatchScreen() {
  return (
    <AccountGate title="Same mountain." needMember>
      {(account) => <MatchFound account={account} />}
    </AccountGate>
  );
}
function MatchFound({ account }: { account: Account }) {
  const { id } = useLocalSearchParams<{ id: string }>(),
    matches = useMatches(),
    match = matches.data?.find((m) => m.match_id === id),
    me = account.profile!;
  return (
    <ScreenContainer style={{ paddingTop: 32, gap: 24 }}>
      {matches.error && !match ? (
        <Problem error={matches.error} onRetry={() => void matches.refetch()} />
      ) : !matches.data ? (
        <Skeleton heights={[230, 60]} />
      ) : !match ? (
        <NoMatch />
      ) : (
        <>
          <Badge tone="green">{purposeLabel[match.purpose]}</Badge>
          <AppText variant="display">You both said yes.</AppText>
          <MatchMoment
            left={
              <PersonAvatar
                name={me.display_name}
                photo={me.photo_path}
                size={120}
              />
            }
            right={
              <PersonAvatar
                name={match.display_name}
                photo={match.photo_path}
                size={120}
              />
            }
          />
          <AppText
            localize={false}
            variant="title"
            style={{ textAlign: "center" }}
          >
            {me.display_name} & {match.display_name}
          </AppText>
          <AppButton
            label="Say hello"
            icon={MessageCircle}
            onPress={() => router.replace(`/discover/chat?id=${id}`)}
          />
          <AppButton
            label="Keep exploring"
            variant="secondary"
            onPress={() => router.dismissTo("/(tabs)/discover")}
          />
        </>
      )}
    </ScreenContainer>
  );
}
export function AccountMatchesScreen() {
  return (
    <AccountGate title="Your mountain crew." needMember>
      {(_account, userId) => <Matches userId={userId} />}
    </AccountGate>
  );
}
function Matches({ userId }: { userId: string }) {
  useLiveUpdates();
  const matches = useMatches();
  return (
    <ScreenContainer>
      <PageHeader back badge={ACCOUNT_BADGE} title="Your mountain crew." />
      {matches.error ? (
        <Problem error={matches.error} onRetry={() => void matches.refetch()} />
      ) : !matches.data ? (
        <Skeleton heights={[96, 96, 96]} />
      ) : !matches.data.length ? (
        <EmptyState
          title="A connection starts with two likes."
          message="When you and another rider like each other, you can chat here."
          action="Discover riders"
          onPress={() => go("/(tabs)/discover")}
        />
      ) : (
        matches.data.map((m, i) => (
          <Enter key={m.match_id} index={i}>
            <Pressable
              accessibilityRole="button"
              onPress={() => go(`/discover/chat?id=${m.match_id}`)}
            >
              <AppCard>
                <Row>
                  <PersonAvatar
                    name={m.display_name}
                    photo={m.photo_path}
                    size={54}
                  />
                  <View style={{ flex: 1, gap: 4 }}>
                    <AppText
                      variant="title"
                      localize={false}
                      style={{ fontSize: 20 }}
                    >
                      {m.display_name}
                    </AppText>
                    <AppText
                      variant="label"
                      localize={false}
                      numberOfLines={1}
                      style={{ color: c.muted }}
                    >
                      {m.last_body
                        ? (m.last_sender_id === userId ? "→ " : "") +
                          m.last_body
                        : null}
                    </AppText>
                    <Badge>{purposeLabel[m.purpose]}</Badge>
                  </View>
                </Row>
                {m.reminder && <Reminder kind={m.reminder} />}
              </AppCard>
            </Pressable>
          </Enter>
        ))
      )}
    </ScreenContainer>
  );
}
function Reminder({ kind }: { kind: string }) {
  return (
    <Row style={{ gap: 8 }}>
      <Clock size={15} color={kind === "waiting" ? c.muted : c.coral} />
      <AppText variant="label" style={{ flex: 1 }}>
        {reminders[kind]}
      </AppText>
    </Row>
  );
}
export function AccountChatScreen() {
  return (
    <AccountGate title="Conversation" needMember>
      {(_account, userId) => <ChatLoader userId={userId} />}
    </AccountGate>
  );
}
function ChatLoader({ userId }: { userId: string }) {
  useLiveUpdates();
  const { id } = useLocalSearchParams<{ id: string }>(),
    matches = useMatches(),
    match = matches.data?.find((m) => m.match_id === id);
  if (match && !matches.error) return <Chat match={match} userId={userId} />;
  return (
    <ScreenContainer>
      <PageHeader back badge={ACCOUNT_BADGE} title="Conversation" />
      {matches.error ? (
        <Problem error={matches.error} onRetry={() => void matches.refetch()} />
      ) : matches.data ? (
        <NoMatch />
      ) : (
        <Skeleton heights={[80, 80]} />
      )}
    </ScreenContainer>
  );
}
function Chat({ match, userId }: { match: MatchRow; userId: string }) {
  const { t } = useTranslation(),
    client = useQueryClient(),
    [draft, setDraft] = useState(""),
    [safety, setSafety] = useState(false),
    [reason, setReason] = useState("Made me uncomfortable"),
    [reported, setReported] = useState(false),
    { error, busy, run } = useProblem();
  const messages = useQuery({
    ...live,
    queryKey: ["messages", match.conversation_id],
    queryFn: () => loadMessages(match.conversation_id),
  });
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["messages"] }),
      client.invalidateQueries({ queryKey: ["matches"] }),
    ]);
  const started = !!messages.data?.length,
    myTurn =
      started || !match.first_speaker_id || match.first_speaker_id === userId;
  const speakers: [string, string | null][] = [
    ["Either of us", null],
    ["Me first", userId],
    [match.display_name, match.rider_id],
  ];
  return (
    <ScreenContainer>
      <PageHeader back badge={ACCOUNT_BADGE} title={match.display_name} />
      <Row>
        <PersonAvatar
          name={match.display_name}
          photo={match.photo_path}
          size={50}
        />
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="label">
            {match.region ? REGIONS[match.region] : ""}
          </AppText>
          <Badge>{purposeLabel[match.purpose]}</Badge>
        </View>
        <AppButton
          label="Safety"
          icon={ShieldCheck}
          variant="secondary"
          onPress={() => setSafety(true)}
        />
      </Row>
      <AppCard style={{ backgroundColor: c.raised }}>
        <AppText variant="label">
          First time meeting? Choose a busy public place and tell a friend where
          you will be.
        </AppText>
      </AppCard>
      {messages.error ? (
        <Problem
          error={messages.error}
          onRetry={() => void messages.refetch()}
        />
      ) : !messages.data ? (
        <Skeleton heights={[60, 60]} />
      ) : (
        messages.data.map((m) => (
          <AppCard
            key={m.id}
            style={{
              alignSelf: m.sender_id === userId ? "flex-end" : "flex-start",
              maxWidth: "85%",
              backgroundColor: m.sender_id === userId ? c.raised : c.surface,
            }}
          >
            <AppText localize={false}>{m.body}</AppText>
          </AppCard>
        ))
      )}
      {match.reminder && <Reminder kind={match.reminder} />}
      {messages.data && !started && (
        <ChoiceGroup
          label="Who says hello first?"
          options={speakers.map(([label]) => label)}
          value={
            speakers.find(([, id]) => id === match.first_speaker_id)?.[0] ??
            "Either of us"
          }
          onChange={(label) =>
            void run(async () => {
              await setFirstSpeaker(
                match.match_id,
                speakers.find(([v]) => v === label)?.[1] ?? null,
              );
              await refresh();
            })
          }
        />
      )}
      {!myTurn && (
        <AppText localize={false} style={{ color: c.muted }}>
          {t("{{name}} says hello first. You can write after that.", {
            name: match.display_name,
          })}
        </AppText>
      )}
      {!!error && <Problem error={error} />}
      <Field
        label="Message"
        value={draft}
        onChangeText={setDraft}
        placeholder="Say hello…"
      />
      {draft.trim().length > MESSAGE_MAX && (
        <AppText accessibilityRole="alert" style={{ color: c.coral }}>
          Up to 2,000 characters.
        </AppText>
      )}
      <AppButton
        label="Send"
        disabled={
          busy || !myTurn || !draft.trim() || draft.trim().length > MESSAGE_MAX
        }
        onPress={() =>
          void run(async () => {
            await sendMessage(match.conversation_id, userId, draft.trim());
            // Kept on failure, so nothing typed is lost.
            setDraft("");
            await refresh();
          })
        }
      />
      <BottomSheet
        visible={safety}
        title="Your safety"
        onClose={() => setSafety(false)}
      >
        <SafetyTips />
        <ChoiceGroup
          label="Report a problem"
          options={[
            "Made me uncomfortable",
            "Looks fake",
            "May be under 18",
            "Unsafe on the mountain",
          ]}
          value={reason}
          onChange={setReason}
        />
        <AppButton
          label={reported ? "Report saved" : "Send report"}
          variant="secondary"
          disabled={busy || reported}
          onPress={() =>
            void run(() => reportRider(userId, match.rider_id, reason)).then(
              setReported,
            )
          }
        />
        <AppText style={{ color: c.muted }}>
          Blocking hides you from each other at once. The other rider is not
          told.
        </AppText>
        <AppButton
          label="Block this rider"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              await blockRider(userId, match.rider_id);
              setSafety(false);
              client.removeQueries({ queryKey: ["messages"] });
              await client.invalidateQueries({ queryKey: ["matches"] });
              router.replace("/discover/matches");
            })
          }
        />
        {!!error && <Problem error={error} />}
      </BottomSheet>
    </ScreenContainer>
  );
}
export function SafetyTips() {
  return (
    <View style={{ gap: 12 }}>
      {[
        "Meet in a busy public place first, such as a lift station or lodge.",
        "Tell a friend who you are meeting, where, and when you will be back.",
        "Arrange your own way there and home.",
        "Ages are self-declared. Snowmate has not verified anyone.",
        "Keep your home address and money matters out of the chat.",
      ].map((tip) => (
        <Row key={tip} style={{ alignItems: "flex-start" }}>
          <ShieldCheck size={18} color={c.green} />
          <AppText style={{ flex: 1 }}>{tip}</AppText>
        </Row>
      ))}
    </View>
  );
}
