import React from "react";
import { useLocalSearchParams } from "expo-router";
import { ride } from "../../../theme/tokens";
import { AppText, PageHeader, ScreenContainer } from "../../../components/ui";
import { demoDay, runsOf } from "../day/model";
import { RecordedReplayScreen } from "../../recording/RecordedReplay";
import { Replay } from "./Replay";
/** The demo day holds no real time, so its light is a choice. */
const DEMO_LIGHT = { look: "sunset", time: null } as const;
export function ReplayScreen() {
  const { run: wanted, recording } = useLocalSearchParams<{
    run?: string;
    recording?: string;
  }>();
  if (recording)
    return <RecordedReplayScreen id={recording} run={wanted ?? ""} />;
  const run = runsOf(demoDay).find((r) => String(r.number) === wanted);
  return (
    <ScreenContainer background={ride.page}>
      <PageHeader back badge="SIMULATED" title="Ride it again." />
      {run ? (
        <Replay day={demoDay} run={run} id={null} auto={DEMO_LIGHT} />
      ) : (
        <AppText>This run was not found.</AppText>
      )}
    </ScreenContainer>
  );
}
