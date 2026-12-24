import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, router } from "expo-router";
import { useTranslation } from "react-i18next";
import { ChevronRight, Share, Trash2 } from "lucide-react-native";
import type { Recording } from "@snowmate/ride-recording";
import { tr } from "../../i18n";
import { colors as c } from "../../theme/tokens";
import { AppButton, AppCard, AppText, Row, go } from "../../components/ui";
import { exportRecording, readRecording } from "./files";
import { megabytes, startOf } from "./model";
import { recorder, type RecordingFile } from "./native";
import { RecorderPage, SelfCheck } from "./parts";
const when = (id: string, language: string) =>
  startOf(id)?.toLocaleString(language, {
    dateStyle: "medium",
    timeStyle: "short",
  }) ?? id;
function useRecordings() {
  const [files, setFiles] = useState<RecordingFile[] | null>(null),
    [active, setActive] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      let wanted = true;
      void Promise.all([recorder?.list(), recorder?.status()]).then(
        ([list, status]) => {
          if (!wanted) return;
          setActive(status?.recording ? status.id : null);
          setFiles((list ?? []).sort((a, b) => b.id.localeCompare(a.id)));
        },
        () => wanted && setFiles([]),
      );
      return () => {
        wanted = false;
      };
    }, []),
  );
  return { files, active };
}
export function RecordingsScreen() {
  const { files, active } = useRecordings(),
    { i18n } = useTranslation();
  return (
    <RecorderPage title="My recordings.">
      {files?.length === 0 && (
        <AppText>Nothing recorded on this phone yet.</AppText>
      )}
      {files?.map((f) => (
        <Pressable
          key={f.id}
          accessibilityRole="button"
          onPress={() =>
            go(
              f.id === active ? "/coach/record" : `/coach/recording?id=${f.id}`,
            )
          }
        >
          <AppCard>
            <Row style={{ justifyContent: "space-between" }}>
              <View style={{ flex: 1 }}>
                <AppText localize={false} style={{ fontWeight: "600" }}>
                  {when(f.id, i18n.language)}
                </AppText>
                <AppText
                  localize={false}
                  variant="label"
                  style={{ color: c.muted }}
                >
                  {megabytes(f.bytes, i18n.language)}
                  {f.id === active ? ` · ${tr("RECORDING")}` : ""}
                </AppText>
              </View>
              <ChevronRight size={20} color={c.muted} />
            </Row>
          </AppCard>
        </Pressable>
      ))}
    </RecorderPage>
  );
}
export function RecordingScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>(),
    { files } = useRecordings(),
    file = files?.find((f) => f.id === id);
  return (
    <RecorderPage title="Your recording.">
      {file ? (
        <Details key={file.id} file={file} />
      ) : (
        files && <AppText>This recording was not found.</AppText>
      )}
    </RecorderPage>
  );
}
function Details({ file }: { file: RecordingFile }) {
  const { t, i18n } = useTranslation(),
    [progress, setProgress] = useState(0),
    [recording, setRecording] = useState<Recording | null | undefined>(),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let wanted = true;
    readRecording(file, setProgress, () => wanted).then(
      (r) => wanted && setRecording(r),
      () => wanted && setRecording(null),
    );
    return () => {
      wanted = false;
    };
  }, [file]);
  const attempt = (work: () => Promise<void>) => {
    setFailed(false);
    void work().catch(() => setFailed(true));
  };
  return (
    <>
      <AppText localize={false} variant="title">
        {when(file.id, i18n.language)}
      </AppText>
      <AppText localize={false} style={{ color: c.muted }}>
        {megabytes(file.bytes, i18n.language)}
      </AppText>
      {recording === undefined && (
        <Row>
          <ActivityIndicator color={c.accent} />
          <AppText localize={false}>
            {t("Reading the recording… {{value}}%", {
              value: Math.round(progress * 100),
            })}
          </AppText>
        </Row>
      )}
      {recording === null && (
        <AppText style={{ color: c.coral }}>
          Nothing in this file can be read. You can still export it.
        </AppText>
      )}
      {recording && <SelfCheck recording={recording} />}
      <AppButton
        label="Export this recording"
        icon={Share}
        onPress={() => attempt(() => exportRecording(file))}
      />
      <AppText variant="label" style={{ color: c.muted }}>
        The file holds your exact track and times. Send it only to yourself or
        someone you trust.
      </AppText>
      <AppButton
        label="Delete this recording"
        icon={Trash2}
        variant="secondary"
        onPress={() =>
          Alert.alert(
            tr("Delete this recording?"),
            tr("It is only on this phone and cannot be brought back."),
            [
              { text: tr("Keep it"), style: "cancel" },
              {
                text: tr("Delete"),
                style: "destructive",
                onPress: () =>
                  attempt(async () => {
                    await recorder!.remove(file.id);
                    router.back();
                  }),
              },
            ],
          )
        }
      />
      {failed && (
        <AppText style={{ color: c.coral }}>
          That did not work. Please try again.
        </AppText>
      )}
    </>
  );
}
