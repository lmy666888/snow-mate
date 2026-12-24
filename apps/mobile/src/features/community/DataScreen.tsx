import React, { useState } from "react";
import { Platform } from "react-native";
import { router } from "expo-router";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useQueryClient } from "@tanstack/react-query";
import {
  AppButton,
  AppCard,
  AppText,
  Field,
  PageHeader,
  ScreenContainer,
} from "../../components/ui";
import { requireBackend } from "../../backend/client";
import { colors as c } from "../../theme/tokens";
import {
  ACCOUNT_BADGE,
  AccountGate,
  Problem,
  useProblem,
} from "../matching/parts";
import { deleteAccount, exportData } from "./api";
async function saveJson(text: string) {
  if (Platform.OS === "web") {
    const url = URL.createObjectURL(
        new Blob([text], { type: "application/json" }),
      ),
      link = document.createElement("a");
    link.href = url;
    link.download = "snowmate-my-data.json";
    link.click();
    URL.revokeObjectURL(url);
    return;
  }
  const file = new File(Paths.cache, "snowmate-my-data.json");
  file.create({ overwrite: true });
  file.write(text);
  try {
    await Sharing.shareAsync(file.uri, { mimeType: "application/json" });
  } finally {
    // A copy with private facts must not stay in the cache.
    file.delete();
  }
}
/** Works without a complete profile and while suspended. */
export function DataScreen() {
  return (
    <AccountGate title="Your data" needProfile={false}>
      {() => <DataPage />}
    </AccountGate>
  );
}
function DataPage() {
  const client = useQueryClient(),
    download = useProblem(),
    removal = useProblem(),
    [word, setWord] = useState("");
  return (
    <ScreenContainer>
      <PageHeader back badge={ACCOUNT_BADGE} title="Your data" />
      <AppCard>
        <AppText variant="title">Download a copy</AppText>
        <AppText style={{ color: c.muted }}>
          One file with everything the server holds about you. It includes
          private facts such as your birth date and dating choices, so keep it
          safe. Links to your pictures work for one day.
        </AppText>
        <AppButton
          label="Download my data"
          variant="secondary"
          disabled={download.busy}
          onPress={() =>
            void download.run(async () => saveJson(await exportData()))
          }
        />
        {!!download.error && <Problem error={download.error} />}
      </AppCard>
      <AppCard style={{ borderColor: c.coral }}>
        <AppText variant="title">Delete my account</AppText>
        <AppText>
          Your profile, matches, chats, posts, comments, pictures and choices
          are deleted at once, also for the people you wrote with. The picture
          files and your sign-in follow within minutes. This cannot be undone.
        </AppText>
        <AppText style={{ color: c.muted }}>
          What stays: decisions in the review log under a random number, and the
          text of reports you sent, without your name.
        </AppText>
        <Field
          label="Type DELETE to confirm"
          value={word}
          onChangeText={setWord}
        />
        <AppButton
          label="Delete my account forever"
          disabled={removal.busy || word !== "DELETE"}
          onPress={() =>
            void removal.run(async () => {
              await deleteAccount();
              await requireBackend().auth.signOut({ scope: "local" });
              client.clear();
              router.dismissTo("/(tabs)/discover");
            })
          }
        />
        {!!removal.error && <Problem error={removal.error} />}
      </AppCard>
    </ScreenContainer>
  );
}
