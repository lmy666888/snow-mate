import React from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Settings } from "lucide-react-native";
import {
  AppButton,
  AppCard,
  AppText,
  Badge,
  IconButton,
  InfoRow,
  PageHeader,
  Row,
  ScreenContainer,
  SectionHeader,
  go,
} from "../../components/ui";
import { colors as c } from "../../theme/tokens";
import type { Account } from "./api";
import { REGIONS } from "./model";
import { ACCOUNT_BADGE, AccountGate, PersonAvatar } from "./parts";
/** The signed-in rider. No demo identity is ever shown in account mode. */
export function AccountProfileScreen() {
  return (
    <AccountGate title="Made for the mountain.">
      {(account) => <AccountProfile account={account} />}
    </AccountGate>
  );
}
function AccountProfile({ account }: { account: Account }) {
  const { t } = useTranslation(),
    profile = account.profile!,
    prefs = account.preferences;
  return (
    <ScreenContainer>
      <PageHeader
        title="Made for the mountain."
        right={
          <IconButton
            icon={Settings}
            label="Settings"
            onPress={() => go("/profile/settings")}
          />
        }
      />
      <Badge>{ACCOUNT_BADGE}</Badge>
      <AppCard>
        <Row>
          <PersonAvatar
            name={profile.display_name}
            photo={profile.photo_path}
            size={84}
          />
          <View style={{ flex: 1, gap: 4 }}>
            <AppText localize={false} variant="title">
              {profile.display_name}
            </AppText>
            <AppText style={{ color: c.muted }}>
              {REGIONS[profile.home_region!] ?? profile.home_region!}
            </AppText>
          </View>
        </Row>
        <Row style={{ flexWrap: "wrap" }}>
          <Badge>{profile.level}</Badge>
          <Badge>{profile.stance}</Badge>
          {prefs?.riding_styles.map((style) => (
            <Badge key={style}>{style}</Badge>
          ))}
        </Row>
        {!!profile.bio && <AppText localize={false}>{profile.bio}</AppText>}
        {!!prefs?.favorite_resorts.length && (
          <InfoRow
            label="Resorts you ride"
            localizeValue={false}
            value={prefs.favorite_resorts.map((v) => t(v)).join(" · ")}
          />
        )}
        <AppButton
          label="Edit your profile"
          variant="secondary"
          onPress={() => go("/account/setup")}
        />
      </AppCard>
      <SectionHeader title="Your account" />
      <AppCard>
        <InfoRow label="My posts" onPress={() => go("/community/mine")} />
        <InfoRow label="Notices" onPress={() => go("/community/notices")} />
        <InfoRow
          label="Recommendation settings"
          onPress={() => go("/account/recommendations")}
        />
        <InfoRow label="Your safety" onPress={() => go("/account/safety")} />
        <InfoRow
          label="Download or delete my data"
          onPress={() => go("/account/data")}
        />
        <InfoRow
          label="Demo or account"
          onPress={() => go("/account/sign-in")}
        />
      </AppCard>
      <SectionHeader title="Your mountain life" />
      <AppCard>
        <InfoRow
          label="Riding history"
          value="Sample sessions"
          onPress={() => go("/profile/history")}
        />
        <InfoRow
          label="Training sessions"
          value="Synthetic only"
          onPress={() => go("/coach/history")}
        />
      </AppCard>
    </ScreenContainer>
  );
}
