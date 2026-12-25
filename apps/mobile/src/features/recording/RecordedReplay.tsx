import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { Summary } from "@snowmate/ride-recording";
import type { RunSegment } from "@snowmate/ride-track";
import { ride } from "../../theme/tokens";
import { AppText } from "../../components/ui";
import { runsOf } from "../coach/day/model";
import { Replay } from "../coach/replay/Replay";
import { lightOf } from "./light";
import { RecorderPage, Waiting } from "./parts";
import { useSummary } from "./summary";
/** One real run on a mountain made from the runs of its own day. */
export function RecordedReplayScreen({ id, run }: { id: string; run: string }) {
  const loading = useSummary(id),
    found =
      loading.state === "done"
        ? runsOf(loading.summary.day).find((r) => String(r.number) === run)
        : null;
  return (
    <RecorderPage title="Ride it again." background={ride.page}>
      {loading.state !== "done" ? (
        <Waiting loading={loading} />
      ) : found ? (
        <Recorded id={id} run={found} summary={loading.summary} />
      ) : (
        <AppText>This run was not found.</AppText>
      )}
    </RecorderPage>
  );
}
function Recorded({
  id,
  run,
  summary,
}: {
  id: string;
  run: RunSegment;
  summary: Summary;
}) {
  const { i18n } = useTranslation(),
    auto = useMemo(
      () => lightOf(id, run, summary.check.startedAtMs, i18n.language),
      [id, run, summary, i18n.language],
    );
  return <Replay day={summary.day} run={run} id={id} auto={auto} />;
}
