import React, { useState } from "react";
import { Image, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AppButton,
  AppCard,
  AppText,
  Chip,
  EmptyState,
  PageHeader,
  Row,
  ScreenContainer,
  go,
} from "../../components/ui";
import { Skeleton } from "../../components/motion/Enter";
import { backend } from "../../backend/client";
import { colors as c } from "../../theme/tokens";
import { useSession } from "../../stores/mode";
import { initials } from "../social/demoRepository";
import { photoUrl, type Account } from "./api";
import { useSuspension } from "../community/hooks";
import { live, useAccount, useUserId } from "./hooks";
import { isOffline, type Purpose } from "./model";
export const ACCOUNT_BADGE = "ACCOUNT · LOCAL TEST SERVER";
/** Problems stay on screen in account mode. Demo riders never replace missing data. */
export function Problem({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const offline = isOffline(error);
  return (
    <AppCard style={{ borderColor: c.coral }}>
      <AppText accessibilityRole="alert" style={{ fontWeight: "600" }}>
        {offline ? "Can't reach the server." : "That did not work."}
      </AppText>
      <AppText style={{ color: c.muted }}>
        {offline
          ? "You are still in account mode. Nothing was replaced with demo content."
          : "Nothing was changed. Please try again."}
      </AppText>
      {onRetry && (
        <AppButton label="Try again" variant="secondary" onPress={onRetry} />
      )}
    </AppCard>
  );
}
export function useProblem() {
  const [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (e) {
      setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, run };
}
/** Server, session and complete profile, in that order. */
export function AccountGate({
  title,
  children,
  needProfile = true,
  needMember = false,
}: {
  title: string;
  needProfile?: boolean;
  /** Pages that a suspended rider cannot use. Own posts, notices and settings stay open. */
  needMember?: boolean;
  children: (account: Account, userId: string) => React.ReactNode;
}) {
  const userId = useUserId(),
    loading = useSession((s) => s.userId) === undefined,
    account = useAccount(),
    suspension = useSuspension(needMember);
  const page = (body: React.ReactNode) => (
    <ScreenContainer>
      <PageHeader title={title} />
      {body}
    </ScreenContainer>
  );
  if (!backend)
    return page(
      <EmptyState
        title="No local server."
        message="Account mode needs the local test server. Start it, then restart the app."
        action="Account options"
        onPress={() => go("/account/sign-in")}
      />,
    );
  if (loading) return page(<Skeleton />);
  if (!userId)
    return page(
      <EmptyState
        title="You are signed out."
        message="Sign in to see your riders and messages."
        action="Sign in"
        onPress={() => go("/account/sign-in")}
      />,
    );
  if (account.data) {
    if (
      needProfile &&
      !(account.data.birthDate && account.data.profile?.home_region)
    )
      return page(
        <EmptyState
          title="Complete your riding identity."
          message="A few riding facts are needed before you can meet others. Riders must be 18 or older."
          action="Set up my profile"
          onPress={() => go("/account/setup")}
        />,
      );
    if (suspension)
      return page(
        <EmptyState
          title="Your account is suspended."
          message="You cannot meet riders, chat or post for now. Your notices show the reason and let you appeal."
          action="See my notices"
          onPress={() => go("/community/notices")}
        />,
      );
    return <>{children(account.data, userId)}</>;
  }
  return page(
    account.error ? (
      <Problem error={account.error} onRetry={() => void account.refetch()} />
    ) : (
      <Skeleton />
    ),
  );
}
export function usePhoto(path: string | null | undefined) {
  return useQuery({
    ...live,
    queryKey: ["photo", path],
    queryFn: () => photoUrl(path!),
    enabled: !!path,
    staleTime: 50 * 60_000,
  }).data;
}
const tints = ["#E9CBD8", "#D9D8EC", "#CFE2DA", "#EFD9C3", "#D6E1EF"];
export function PersonAvatar({
  name,
  photo,
  size = 64,
}: {
  name: string;
  photo?: string | null;
  size?: number;
}) {
  const uri = usePhoto(photo);
  const shape = {
    width: size,
    height: size,
    borderRadius: size / 2,
    borderWidth: 2,
    borderColor: c.surface,
  };
  return uri ? (
    <Image source={{ uri }} accessibilityLabel={name} style={shape} />
  ) : (
    <View
      accessibilityLabel={name}
      style={[
        shape,
        {
          backgroundColor:
            tints[
              [...name].reduce((sum, ch) => sum + ch.codePointAt(0)!, 0) %
                tints.length
            ],
          alignItems: "center",
          justifyContent: "center",
        },
      ]}
    >
      <AppText
        localize={false}
        style={{ fontSize: size * 0.34, lineHeight: size * 0.46 }}
      >
        {initials(name)}
      </AppText>
    </View>
  );
}
/** Several choices at once. Options map stored values to labels. */
export function MultiChoice({
  label,
  options,
  value,
  onChange,
  max = 99,
}: {
  label: string;
  options: Record<string, string>;
  value: string[];
  onChange: (value: string[]) => void;
  max?: number;
}) {
  useTranslation();
  return (
    <View style={{ gap: 10 }}>
      <AppText variant="label" style={{ color: c.muted }}>
        {label}
      </AppText>
      <Row style={{ flexWrap: "wrap" }}>
        {Object.entries(options).map(([key, text]) => {
          const selected = value.includes(key);
          return (
            <Chip
              key={key}
              label={text}
              selected={selected}
              onPress={() => {
                if (selected) onChange(value.filter((v) => v !== key));
                else if (value.length < max) onChange([...value, key]);
              }}
            />
          );
        })}
      </Row>
    </View>
  );
}
export const purposeLabel: Record<Purpose, string> = {
  buddy: "Riding buddies",
  dating: "Dating",
};
