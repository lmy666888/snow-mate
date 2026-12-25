import React, { useCallback, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, router } from "expo-router";
import { useTranslation } from "react-i18next";
import { ChevronRight, Share, Trash2 } from "lucide-react-native";
import { tr } from "../../i18n";
import { colors as c, ride } from "../../theme/tokens";
import { AppButton, AppCard, AppText, Row, go } from "../../components/ui";
import { DayOverview } from "../coach/day/DayOverview";
import { CurvesCard } from "./CurvesCard";
import { exportRecording } from "./files";
import { megabytes, startOf } from "./model";
import { recorder, type RecordingFile } from "./native";
import { RecorderPage, SelfCheck, Waiting } from "./parts";
import { forget, useSummary } from "./summary";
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
    loading = useSummary(id),
    { files } = useRecordings(),
    // A file that cannot be read can still be exported or deleted.
    file = files?.find((f) => f.id === id);
  return (
    <RecorderPage title="Your recording." background={ride.page}>
      {file && <Name file={file} />}
      {loading.state === "done" ? (
        <>
          <SelfCheck check={loading.summary.check} />
          <CurvesCard
            key={loading.file.id}
            curves={loading.summary.curves}
            seconds={loading.summary.check.durationUs / 1e6}
          />
          <DayOverview
            day={loading.summary.day}
            recording={{ id: loading.file.id, trace: loading.summary.trace }}
          />
        </>
      ) : (
        <Waiting loading={loading} />
      )}
      {file && <Actions file={file} />}
    </RecorderPage>
  );
}
function Name({ file }: { file: RecordingFile }) {
  const { i18n } = useTranslation();
  return (
    <View>
      <AppText localize={false} variant="title">
        {when(file.id, i18n.language)}
      </AppText>
      <AppText localize={false} style={{ color: c.muted }}>
        {megabytes(file.bytes, i18n.language)}
      </AppText>
    </View>
  );
}
function Actions({ file }: { file: RecordingFile }) {
  const [failed, setFailed] = useState(false);
  const attempt = (work: () => Promise<unknown>) => {
    setFailed(false);
    void work().catch(() => setFailed(true));
  };
  const remove = () =>
    attempt(async () => {
      await recorder!.remove(file.id);
      forget();
      router.back();
    });
  return (
    <>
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
                onPress: remove,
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
