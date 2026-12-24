import React, { useState } from "react";
import { Switch, View } from "react-native";
import { router } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AppButton,
  AppCard,
  AppText,
  ChoiceGroup,
  Field,
  InfoRow,
  PageHeader,
  Row,
  ScreenContainer,
  go,
} from "../../components/ui";
import { backend, requireBackend } from "../../backend/client";
import { colors as c } from "../../theme/tokens";
import { useMode } from "../../stores/mode";
import {
  clearHistory,
  deleteDating,
  replacePhoto,
  requestProfileReview,
  saveAccount,
  saveDating,
  savePreferences,
  setDiscovery,
  type Account,
} from "./api";
import { useUserId } from "./hooks";
import {
  GENDERS,
  LANGUAGES,
  LEVELS,
  REGIONS,
  RESORTS,
  STYLES,
  TIMES,
  nextDays,
  profileProblems,
  readBirthDate,
} from "./model";
import { SafetyTips } from "./MatchScreens";
import {
  ACCOUNT_BADGE,
  AccountGate,
  MultiChoice,
  PersonAvatar,
  Problem,
  useProblem,
} from "./parts";
const same = (values: string[]) =>
  Object.fromEntries(values.map((v) => [v, v]));
function Toggle({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Row style={{ minHeight: 44 }}>
      <AppText style={{ flex: 1 }}>{label}</AppText>
      <Switch
        accessibilityLabel={t(label)}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        trackColor={{ true: c.accent, false: c.border }}
      />
    </Row>
  );
}
export function AccountSignInScreen() {
  const mode = useMode((s) => s.mode),
    setMode = useMode((s) => s.setMode),
    userId = useUserId(),
    client = useQueryClient(),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [refused, setRefused] = useState(false),
    { error, busy, run } = useProblem();
  const enter = (create: boolean) =>
    void run(async () => {
      setRefused(false);
      const auth = requireBackend().auth,
        credentials = { email: email.trim(), password };
      const result = create
        ? await auth.signUp(credentials)
        : await auth.signInWithPassword(credentials);
      if (result.error) {
        // A status means that the server answered and said no.
        if (!result.error.status) throw result.error;
        setRefused(true);
        return;
      }
      setPassword("");
      setMode("account");
      if (create) go("/account/setup");
      else router.dismissTo("/(tabs)/discover");
    });
  return (
    <ScreenContainer>
      <PageHeader back badge={ACCOUNT_BADGE} title="Demo or account?" />
      <AppCard>
        <AppText variant="title">
          {mode === "account" ? "Account mode is on." : "Demo mode is on."}
        </AppText>
        <AppText style={{ color: c.muted }}>
          Demo mode shows fictional riders stored on this device. Account mode
          shows people on a test server on this computer. The app never switches
          by itself.
        </AppText>
        {mode === "account" ? (
          <AppButton
            label="Switch to demo mode"
            variant="secondary"
            onPress={() => {
              setMode("demo");
              router.dismissTo("/(tabs)/discover");
            }}
          />
        ) : (
          !!userId && (
            <AppButton
              label="Switch to account mode"
              variant="secondary"
              onPress={() => {
                setMode("account");
                router.dismissTo("/(tabs)/discover");
              }}
            />
          )
        )}
      </AppCard>
      {!backend ? (
        <AppCard>
          <AppText variant="title">No local server.</AppText>
          <AppText>
            Account mode needs the local test server. Start it, then restart the
            app.
          </AppText>
        </AppCard>
      ) : userId ? (
        <AppCard>
          <AppText variant="title">You are signed in.</AppText>
          <InfoRow label="My profile" onPress={() => go("/account/setup")} />
          <InfoRow
            label="Recommendation settings"
            onPress={() => go("/account/recommendations")}
          />
          <InfoRow label="Dating" onPress={() => go("/account/dating")} />
          <InfoRow label="Your safety" onPress={() => go("/account/safety")} />
          <InfoRow label="Notices" onPress={() => go("/community/notices")} />
          <InfoRow
            label="Download or delete my data"
            onPress={() => go("/account/data")}
          />
          <AppButton
            label="Sign out"
            variant="secondary"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                const { error: failed } = await requireBackend().auth.signOut({
                  scope: "local",
                });
                if (failed) throw failed;
                // The next person on this device must not see cached riders or chats.
                client.clear();
              })
            }
          />
        </AppCard>
      ) : (
        <AppCard>
          <AppText variant="title">Sign in</AppText>
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />
          <AppText variant="caption" style={{ color: c.muted }}>
            Test server only: do not reuse a real password. At least 8
            characters.
          </AppText>
          {refused && (
            <AppText accessibilityRole="alert">
              The server did not accept this. Check the email and password.
            </AppText>
          )}
          <AppButton
            label="Sign in"
            disabled={busy || !email.trim() || password.length < 8}
            onPress={() => enter(false)}
          />
          <AppButton
            label="Create test account"
            variant="secondary"
            disabled={busy || !email.trim() || password.length < 8}
            onPress={() => enter(true)}
          />
        </AppCard>
      )}
      {!!error && <Problem error={error} />}
    </ScreenContainer>
  );
}
export function AccountSetupScreen() {
  return (
    <AccountGate title="About you and your riding." needProfile={false}>
      {(account, userId) => <Setup account={account} userId={userId} />}
    </AccountGate>
  );
}
const countries: Record<string, string> = {
  US: "United States",
  CA: "Canada",
  CN: "China",
};
/** Says how to ask for a review, and gives no reason. */
function ProfileRefused() {
  const { error, busy, run } = useProblem(),
    [words, setWords] = useState(""),
    [sent, setSent] = useState(false);
  return (
    <AppCard style={{ borderColor: c.coral }}>
      <AppText variant="title" accessibilityRole="alert">
        We cannot create a profile for this sign-in.
      </AppText>
      <AppText>
        If you think this is a mistake, ask a person to look at it. If they
        agree, you can save your profile here with the same email. Each decision
        is reviewed once.
      </AppText>
      {sent ? (
        <AppText accessibilityRole="alert">
          Request sent. Try to save your profile again in a few days.
        </AppText>
      ) : (
        <>
          <Field
            label="Why should we look again?"
            value={words}
            onChangeText={setWords}
            multiline
          />
          <AppButton
            label="Ask for a review"
            variant="secondary"
            disabled={busy || !words.trim() || words.length > 1000}
            onPress={() =>
              void run(() => requestProfileReview(words.trim())).then(setSent)
            }
          />
        </>
      )}
      {!!error && <Problem error={error} />}
    </AppCard>
  );
}
function Setup({ account, userId }: { account: Account; userId: string }) {
  const { t, i18n } = useTranslation(),
    client = useQueryClient(),
    { error, busy, run } = useProblem(),
    old = account.profile,
    prefs = account.preferences;
  const [name, setName] = useState(old?.display_name ?? ""),
    [birth, setBirth] = useState(account.birthDate ?? ""),
    [bio, setBio] = useState(old?.bio ?? ""),
    [region, setRegion] = useState(old?.home_region ?? "US-VT"),
    [level, setLevel] = useState<string>(old?.level ?? "Beginner"),
    [stance, setStance] = useState<string>(old?.stance ?? "Regular"),
    [styles, setStyles] = useState(prefs?.riding_styles ?? []),
    [resorts, setResorts] = useState(prefs?.favorite_resorts ?? []),
    [languages, setLanguages] = useState(prefs?.languages ?? [i18n.language]),
    [times, setTimes] = useState(prefs?.active_times ?? []);
  const days = nextDays(14),
    [free, setFree] = useState(
      (prefs?.available_days ?? []).filter((d) => days.includes(d)),
    );
  const country = region.slice(0, 2),
    day = readBirthDate(birth),
    problems = profileProblems({ name, bio, birth });
  const inCountry = (code: string) =>
    Object.fromEntries(
      Object.entries(REGIONS).filter(([key]) => key.startsWith(code)),
    );
  const save = () =>
    void run(async () => {
      await saveAccount(
        userId,
        account,
        {
          display_name: name.trim(),
          bio: bio.trim(),
          home_region: region,
          level: level as (typeof LEVELS)[number],
          stance: stance as "Regular" | "Goofy",
        },
        {
          riding_styles: styles,
          favorite_resorts: resorts,
          languages,
          active_times: times,
          available_days: free,
        },
        day,
      );
      await client.invalidateQueries({ queryKey: ["account"] });
      await client.resetQueries({ queryKey: ["deck"] });
      router.dismissTo("/(tabs)/discover");
    });
  const pickPhoto = () =>
    void run(async () => {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        exif: false,
      });
      if (picked.canceled || !old) return;
      await replacePhoto(old, picked.assets[0].uri);
      await client.invalidateQueries({ queryKey: ["account"] });
    });
  return (
    <ScreenContainer>
      <PageHeader
        back
        badge={ACCOUNT_BADGE}
        title="About you and your riding."
        subtitle="Shown only to riders you are recommended to or matched with."
      />
      <AppCard>
        <Field label="Display name" value={name} onChangeText={setName} />
        {account.birthDate ? (
          <InfoRow
            label="Birth date"
            value={account.birthDate}
            localizeValue={false}
          />
        ) : (
          <Field
            label="Birth date (YYYY-MM-DD)"
            value={birth}
            onChangeText={setBirth}
            placeholder="1998-01-31"
          />
        )}
        {!account.birthDate && day !== birth.trim() && (
          <AppText localize={false}>
            {t("Read as {{date}}", { date: day })}
          </AppText>
        )}
        <AppText variant="caption" style={{ color: c.muted }}>
          Your age is self-declared, not verified. Others see only your age,
          never the date. It cannot be changed later.
        </AppText>
        <Field label="Bio" value={bio} onChangeText={setBio} multiline />
      </AppCard>
      <AppCard>
        <ChoiceGroup
          label="Country"
          options={Object.values(countries)}
          value={countries[country]}
          onChange={(label) => {
            const code = Object.keys(countries).find(
              (k) => countries[k] === label,
            )!;
            setRegion(Object.keys(inCountry(code))[0]);
            setResorts([]);
          }}
        />
        <ChoiceGroup
          label="State or province"
          options={Object.values(inCountry(country))}
          value={REGIONS[region]}
          onChange={(label) =>
            setRegion(Object.keys(REGIONS).find((k) => REGIONS[k] === label)!)
          }
        />
        <AppText variant="caption" style={{ color: c.muted }}>
          This is the only location Snowmate keeps. No GPS, city or distance.
        </AppText>
      </AppCard>
      <AppCard>
        <ChoiceGroup
          label="Skill level"
          options={LEVELS}
          value={level}
          onChange={setLevel}
        />
        <ChoiceGroup
          label="Stance"
          options={["Regular", "Goofy"]}
          value={stance}
          onChange={setStance}
        />
        <MultiChoice
          label="Riding style"
          options={same(STYLES)}
          value={styles}
          onChange={setStyles}
        />
        <MultiChoice
          label="Resorts you ride"
          options={same(RESORTS[country])}
          value={resorts}
          onChange={setResorts}
        />
        <MultiChoice
          label="Days you are free"
          options={Object.fromEntries(
            days.map((d) => [
              d,
              new Date(`${d}T12:00:00`).toLocaleDateString(i18n.language, {
                month: "short",
                day: "numeric",
                weekday: "short",
              }),
            ]),
          )}
          value={free}
          onChange={setFree}
        />
        <MultiChoice
          label="When you like to ride"
          options={TIMES}
          value={times}
          onChange={setTimes}
        />
        <MultiChoice
          label="Languages you speak"
          options={LANGUAGES}
          value={languages}
          onChange={setLanguages}
        />
      </AppCard>
      {(error as Error | null)?.message === "profile_refused" ? (
        <ProfileRefused />
      ) : (
        !!error && <Problem error={error} />
      )}
      {problems.length > 0 && (
        <AppCard>
          <AppText style={{ fontWeight: "600" }}>To save your profile:</AppText>
          {problems.map((problem) => (
            <AppText key={problem} accessibilityRole="alert">
              {problem}
            </AppText>
          ))}
        </AppCard>
      )}
      <AppButton
        label="Save profile"
        disabled={busy || problems.length > 0}
        onPress={save}
      />
      {old && (
        <AppCard>
          <Row>
            <PersonAvatar name={old.display_name} photo={old.photo_path} />
            <View style={{ flex: 1, gap: 8 }}>
              <AppButton
                label={old.photo_path ? "Change photo" : "Add a photo"}
                variant="secondary"
                disabled={busy}
                onPress={pickPhoto}
              />
              <AppText variant="caption" style={{ color: c.muted }}>
                Optional. The place and time saved inside the photo are removed
                before upload.
              </AppText>
            </View>
          </Row>
        </AppCard>
      )}
    </ScreenContainer>
  );
}
export function DatingScreen() {
  return (
    <AccountGate title="Dating">
      {(account, userId) => (
        <DatingSettings
          key={account.dating ? "on" : "off"}
          account={account}
          userId={userId}
        />
      )}
    </AccountGate>
  );
}
function DatingSettings({
  account,
  userId,
}: {
  account: Account;
  userId: string;
}) {
  const old = account.dating,
    client = useQueryClient(),
    { error, busy, run } = useProblem(),
    [agreed, setAgreed] = useState(!!old),
    [gender, setGender] = useState(old?.gender ?? ""),
    [seeking, setSeeking] = useState(old?.seeking ?? []),
    [low, setLow] = useState(String(old?.age_min ?? 18)),
    [high, setHigh] = useState(String(old?.age_max ?? 60));
  const age = [Number(low), Number(high)],
    valid =
      agreed &&
      !!gender &&
      seeking.length > 0 &&
      age.every(Number.isInteger) &&
      age[0] >= 18 &&
      age[1] <= 100 &&
      age[0] <= age[1];
  const refresh = () =>
    Promise.all(
      ["account", "deck", "matches"].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
  return (
    <ScreenContainer>
      <PageHeader
        back
        badge={ACCOUNT_BADGE}
        title="Dating"
        subtitle={old ? "On" : "Off unless you turn it on"}
      />
      <AppCard>
        <AppText variant="title">This is sensitive information.</AppText>
        <AppText>
          Your gender and who you want to meet are used only to find riders who
          also turned dating on and fit both sides. They are never shown on your
          profile.
        </AppText>
        <AppText>
          Riders you are shown to here can tell that you use dating. Nobody else
          is told.
        </AppText>
        <Toggle
          label="I agree to this use"
          value={agreed}
          disabled={!!old}
          onChange={setAgreed}
        />
      </AppCard>
      {agreed && (
        <AppCard>
          <ChoiceGroup
            label="I am"
            options={Object.values(GENDERS)}
            value={GENDERS[gender] ?? ""}
            onChange={(label) =>
              setGender(Object.keys(GENDERS).find((k) => GENDERS[k] === label)!)
            }
          />
          <MultiChoice
            label="I want to meet"
            options={{
              woman: "Women",
              man: "Men",
              nonbinary: "Non-binary people",
            }}
            value={seeking}
            onChange={setSeeking}
          />
          <Row>
            <View style={{ flex: 1 }}>
              <Field
                label="Youngest age"
                value={low}
                onChangeText={setLow}
                keyboardType="number-pad"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Field
                label="Oldest age"
                value={high}
                onChangeText={setHigh}
                keyboardType="number-pad"
              />
            </View>
          </Row>
          <AppButton
            label={old ? "Save changes" : "Turn dating on"}
            disabled={busy || !valid}
            onPress={() =>
              void run(async () => {
                await saveDating(userId, !!old, {
                  gender,
                  seeking,
                  age_min: age[0],
                  age_max: age[1],
                });
                await refresh();
                router.back();
              })
            }
          />
        </AppCard>
      )}
      {!!error && <Problem error={error} />}
      {old && (
        <AppCard>
          <AppText>
            Turning dating off deletes these answers, your dating likes, and
            your dating matches with their chats, for both riders. This cannot
            be undone.
          </AppText>
          <AppButton
            label="Turn off and delete"
            variant="secondary"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                await deleteDating(userId);
                await refresh();
              })
            }
          />
        </AppCard>
      )}
    </ScreenContainer>
  );
}
export function RecommendationScreen() {
  return (
    <AccountGate title="Your recommendations">
      {(account, userId) => (
        <RecommendationSettings account={account} userId={userId} />
      )}
    </AccountGate>
  );
}
const gaps = [
  "Same level only",
  "One level apart",
  "Two levels apart",
  "Any level",
];
function RecommendationSettings({
  account,
  userId,
}: {
  account: Account;
  userId: string;
}) {
  const client = useQueryClient(),
    { error, busy, run } = useProblem(),
    [cleared, setCleared] = useState(false),
    prefs = account.preferences,
    regions = prefs?.search_regions ?? [];
  const change = (action: () => Promise<unknown>) =>
    run(async () => {
      await action();
      await client.invalidateQueries({ queryKey: ["account"] });
      await client.resetQueries({ queryKey: ["deck"] });
    });
  const save = (patch: Parameters<typeof savePreferences>[1]) =>
    void change(() => savePreferences(userId, patch));
  return (
    <ScreenContainer>
      <PageHeader back badge={ACCOUNT_BADGE} title="Your recommendations" />
      {!!error && <Problem error={error} />}
      <AppCard>
        <Toggle
          label="Let riders find me"
          value={account.profile!.discovery_enabled}
          disabled={busy}
          onChange={(v) => void change(() => setDiscovery(userId, v))}
        />
        <Toggle
          label="Look for riding buddies"
          value={prefs?.buddy_enabled !== false}
          disabled={busy}
          onChange={(buddy_enabled) => save({ buddy_enabled })}
        />
        <InfoRow
          label="Dating"
          value={account.dating ? "On" : "Off"}
          onPress={() => go("/account/dating")}
        />
      </AppCard>
      <AppCard>
        <ChoiceGroup
          label="Level range"
          options={gaps}
          value={gaps[prefs?.max_level_gap ?? 3]}
          onChange={(label) => save({ max_level_gap: gaps.indexOf(label) })}
        />
        <MultiChoice
          label="Regions to search (none chosen: your whole country)"
          options={REGIONS}
          value={regions}
          onChange={(search_regions) => save({ search_regions })}
        />
      </AppCard>
      <AppCard>
        <Toggle
          label="Personalized order"
          value={prefs?.personalization !== false}
          disabled={busy}
          onChange={(personalization) => save({ personalization })}
        />
        <AppText style={{ color: c.muted }}>
          Uses level, stance, style, resorts, free days, languages, riding times
          and your past likes. Never race, religion, health or looks. Off means
          a random order.
        </AppText>
        <AppText style={{ color: c.muted }}>
          Clearing history removes your likes, passes and seen riders. Matches
          stay. Likes without an answer are withdrawn.
        </AppText>
        <AppButton
          label={cleared ? "History cleared" : "Clear history"}
          variant="secondary"
          disabled={busy || cleared}
          onPress={() => void change(clearHistory).then(setCleared)}
        />
      </AppCard>
      <InfoRow label="My profile" onPress={() => go("/account/setup")} />
      <InfoRow label="Your safety" onPress={() => go("/account/safety")} />
    </ScreenContainer>
  );
}
export function SafetyScreen() {
  return (
    <ScreenContainer>
      <PageHeader back title="Your safety" badge={ACCOUNT_BADGE} />
      <AppCard>
        <SafetyTips />
      </AppCard>
    </ScreenContainer>
  );
}
