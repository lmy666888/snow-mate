import React, { useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import {
  Award,
  Circle,
  Image as Picture,
  Mountain,
  Users,
} from "lucide-react-native";
import type { TracePoint } from "@snowmate/ride-recording";
import type { RideDay, RunSegment } from "@snowmate/ride-track";
import { TrackView } from "../../recording/TrackView";
import { colors, ride } from "../../../theme/tokens";
import {
  AppButton,
  AppCard,
  AppText,
  Badge,
  Chip,
  PrototypeNote,
  Row,
  SectionHeader,
  go,
} from "../../../components/ui";
import {
  ACTIONS,
  achievements,
  bestRun,
  clock,
  demoDay,
  km,
  kmh,
  metres,
  runsOf,
  skills,
} from "./model";
import { MapLegend, RideMap } from "./RideMap";
import { ScoreCurve } from "./ScoreCurve";
export function Fact({
  value,
  label,
  wide,
  color,
  muted = colors.muted,
}: {
  value: string;
  label: string;
  /** Three to a row. */
  wide?: boolean;
  color?: string;
  muted?: string;
}) {
  return (
    <View style={{ minWidth: wide ? "30%" : 0, gap: 2 }}>
      <AppText
        localize={false}
        style={[
          { fontSize: 20, lineHeight: 26, fontWeight: "600" },
          !!color && { color },
        ]}
      >
        {value}
      </AppText>
      <AppText variant="caption" style={{ color: muted }}>
        {label}
      </AppText>
    </View>
  );
}
/** A dark panel: maps and curves shine on it. */
const Panel = ({ children }: React.PropsWithChildren) => (
  <AppCard style={{ backgroundColor: ride.dusk, borderColor: ride.duskLine }}>
    {children}
  </AppCard>
);
const Tinted = ({
  tint,
  children,
}: React.PropsWithChildren<{ tint: "rose" | "lilac" | "peach" | "sky" }>) => (
  <AppCard style={{ backgroundColor: ride[tint], borderColor: ride.line }}>
    {children}
  </AppCard>
);
const onDusk = { color: ride.light, muted: ride.lightMuted };
/** Without a day it shows the generated one. */
export function DayOverview({
  day = demoDay,
  recording,
}: {
  day?: RideDay;
  recording?: { id: string; trace: TracePoint[][] };
}) {
  const { t, i18n } = useTranslation(),
    [selected, setSelected] = useState<number | null>(null);
  const runs = runsOf(day),
    origin = <Origin real={!!recording} />,
    run = runs.find((r) => r.number === selected) ?? null,
    best = bestRun(day),
    toggle = (n: number) => setSelected((s) => (s === n ? null : n));
  const way = recording && recording.trace.length > 0 && (
    <>
      <SectionHeader title="The whole way" />
      <Panel>
        <TrackView
          pieces={recording.trace}
          at={null}
          label={t("Everything recorded, also lifts and walks")}
        />
        <AppText variant="label" style={{ color: ride.lightMuted }}>
          Everything recorded, also lifts and walks. Breaks mean the signal was
          lost. There is no map of this place in the app.
        </AppText>
      </Panel>
    </>
  );
  if (recording && !runs.length)
    return (
      <>
        <Tinted tint="lilac">
          <Row style={{ justifyContent: "space-between" }}>
            <AppText variant="title">Your day</AppText>
            {origin}
          </Row>
          <AppText>
            No runs were found. That is normal for a test without snow.
          </AppText>
        </Tinted>
        {way}
      </>
    );
  return (
    <>
      <Panel>
        <Row style={{ justifyContent: "space-between" }}>
          <AppText variant="title" style={{ color: ride.light }}>
            Your day
          </AppText>
          {origin}
        </Row>
        <Row style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <Fact
            {...onDusk}
            value={km(day.distanceM, i18n.language)}
            label="Riding"
          />
          <Fact
            {...onDusk}
            value={metres(day.dropM, i18n.language)}
            label="Descent"
          />
          <Fact {...onDusk} value={String(runs.length)} label="Runs" />
          <Fact {...onDusk} value={clock(day.movingS)} label="Time moving" />
        </Row>
        <AppText variant="label" style={{ color: ride.lightMuted }}>
          {recording
            ? "Worked out on this phone from your recording. The rules were only tried on generated data, so numbers can be wrong. Lifts are not counted."
            : "A generated day on an invented mountain. Lifts are not counted."}
        </AppText>
        <RideMap
          day={day}
          selected={selected}
          onSelect={toggle}
          label={t(
            recording
              ? "Track of {{runs}} recorded runs. Best run: {{best}}."
              : "Map of {{runs}} simulated runs. Best run: {{best}}.",
            {
              runs: runs.length,
              best: best?.number ?? "–",
            },
          )}
        />
        <MapLegend gaps={runs.some((r) => r.gaps.length > 0)} />
        <Row style={{ flexWrap: "wrap" }}>
          {runs.map((r) => (
            <Chip
              key={r.number}
              label={`${t("Run {{number}}", { number: r.number })}${r === best ? " ★" : ""}${r.possibleFalls.length ? " !" : ""}`}
              selected={r.number === selected}
              onPress={() => toggle(r.number)}
            />
          ))}
        </Row>
      </Panel>
      {run ? (
        <RunDetail run={run} best={run === best} recordingId={recording?.id} />
      ) : (
        <AppText style={{ color: ride.muted }}>
          Tap a line or a number to look at one run.
        </AppText>
      )}
      {way}
      <SectionHeader title="Score of each run" />
      <Panel>
        <Badge tone="gold">DEMO SCORE</Badge>
        <ScoreCurve
          runs={runs}
          selected={selected}
          onSelect={toggle}
          label={`${t("Demo score of each run")}: ${runs.map((r) => `${r.number}: ${r.score.value ?? "–"}`).join(", ")}`}
        />
        <AppText variant="label" style={{ color: ride.lightMuted }}>
          Simple placeholder rules about rhythm, not a judgement of your
          technique. Speed never adds points.
        </AppText>
      </Panel>
      <SectionHeader title="Practice so far" />
      <Tinted tint="lilac">
        <Badge tone="gold">DEMO SCORE</Badge>
        {skills(day).map((s) => (
          <View
            key={s.key}
            accessible
            accessibilityLabel={`${t(s.label)}: ${s.value} / 100`}
            style={{ gap: 6 }}
          >
            <Row style={{ justifyContent: "space-between" }}>
              <AppText style={{ fontWeight: "600" }}>{s.label}</AppText>
              <AppText localize={false}>{s.value}</AppText>
            </Row>
            <View
              style={{
                height: 8,
                borderRadius: 4,
                backgroundColor: ride.light,
              }}
            >
              <View
                style={{
                  width: `${s.value}%`,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: ride.turns,
                }}
              />
            </View>
            <AppText variant="label" style={{ color: ride.muted }}>
              {s.about}
            </AppText>
          </View>
        ))}
      </Tinted>
      <SectionHeader title="Little wins" />
      <Tinted tint="peach">
        {achievements(day).map((a) => (
          <Row
            key={a.id}
            style={{ alignItems: "flex-start", opacity: a.earned ? 1 : 0.6 }}
          >
            {a.earned ? (
              <Award size={22} color={ride.turns} />
            ) : (
              <Circle size={22} color={ride.muted} />
            )}
            <View style={{ flex: 1 }}>
              <AppText style={{ fontWeight: "600" }}>{a.title}</AppText>
              <AppText variant="label" style={{ color: ride.muted }}>
                {a.about}
              </AppText>
              {!a.earned && (
                <AppText variant="label" style={{ color: ride.muted }}>
                  Not yet. There is no hurry.
                </AppText>
              )}
            </View>
          </Row>
        ))}
        <AppText variant="label" style={{ color: ride.muted }}>
          Nothing here is for going faster, farther or longer. Stop when you are
          tired.
        </AppText>
      </Tinted>
      {!recording && (
        <>
          <AppButton
            label="Make a community ride card"
            icon={Users}
            onPress={() => go("/community/create?ride=day")}
          />
          <AppButton
            label="Make a picture of the day"
            icon={Picture}
            variant="secondary"
            onPress={() => go("/coach/share")}
          />
        </>
      )}
      <PrototypeNote>
        Possible falls are guesses from motion and can be wrong or missing.
        Snowmate does not call for help. Tracks stay on this device.
      </PrototypeNote>
    </>
  );
}
const Origin = ({ real }: { real: boolean }) =>
  real ? (
    <Badge tone="green">MY RECORDING</Badge>
  ) : (
    <Badge tone="gold">SIMULATED</Badge>
  );
function RunDetail({
  run,
  best,
  recordingId,
}: {
  run: RunSegment;
  best: boolean;
  recordingId?: string;
}) {
  const { t, i18n } = useTranslation(),
    total = run.endUs - run.startUs;
  return (
    <View testID="run-detail">
      <Tinted tint="sky">
        <Row style={{ justifyContent: "space-between" }}>
          <AppText localize={false} variant="title">
            {t("Run {{number}}", { number: run.number })}
            {best ? " ★" : ""}
          </AppText>
          <Origin real={!!recordingId} />
        </Row>
        <Row
          style={{
            flexWrap: "wrap",
            columnGap: 8,
            rowGap: 14,
          }}
        >
          <Fact
            muted={ride.muted}
            wide
            value={km(run.distanceM, i18n.language)}
            label="Riding"
          />
          <Fact
            muted={ride.muted}
            wide
            value={metres(run.dropM, i18n.language)}
            label="Descent"
          />
          <Fact
            muted={ride.muted}
            wide
            value={clock(run.durationS)}
            label="Duration"
          />
          <Fact
            muted={ride.muted}
            wide
            value={kmh(run.averageMps)}
            label="Average speed"
          />
          <Fact
            muted={ride.muted}
            wide
            value={kmh(run.topMps)}
            label="Top speed"
          />
          <Fact
            muted={ride.muted}
            wide
            value={String(run.score.value ?? "–")}
            label="DEMO SCORE"
          />
          <Fact
            muted={ride.muted}
            wide
            value={`${Math.round(run.confidence * 100)}%`}
            label="Data quality"
          />
        </Row>
        <View
          accessible
          accessibilityLabel={`${t("Moves")}: ${run.actions.map((a) => t(ACTIONS[a.action])).join(", ")}`}
          style={{
            height: 14,
            borderRadius: 7,
            overflow: "hidden",
            backgroundColor: ride.light,
          }}
        >
          {run.actions.map((a, i) => (
            <View
              key={i}
              style={{
                position: "absolute",
                left: `${(100 * (a.startUs - run.startUs)) / total}%`,
                width: `${Math.max(0.8, (100 * (a.endUs - a.startUs)) / total)}%`,
                height: 14,
                backgroundColor: MOVE_COLOR[a.action],
              }}
            />
          ))}
        </View>
        <Row style={{ flexWrap: "wrap", rowGap: 6 }}>
          {(Object.keys(ACTIONS) as (keyof typeof ACTIONS)[]).map((key) => {
            const all = run.actions.filter((a) => a.action === key);
            if (!all.length) return null;
            const seconds = all.reduce(
              (s, a) => s + (a.endUs - a.startUs) / 1e6,
              0,
            );
            return (
              <Row key={key} style={{ gap: 6 }}>
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 3,
                    backgroundColor: MOVE_COLOR[key],
                  }}
                />
                <AppText localize={false} variant="label">
                  {t(ACTIONS[key])} {clock(seconds)}
                </AppText>
              </Row>
            );
          })}
        </Row>
        {run.possibleFalls.map((f) => (
          <AppText key={f.timestampUs} style={{ color: ride.warn }}>
            {t(
              "Possible fall after {{time}}. How sure this guess is: {{value}}%.",
              {
                time: clock((f.timestampUs - run.startUs) / 1e6),
                value: Math.round(f.confidence * 100),
              },
            )}
          </AppText>
        ))}
        {run.gaps.map((g) => (
          <AppText key={g.startUs} style={{ color: ride.muted }}>
            {t(
              "The signal was lost for {{seconds}} s. That part is not counted or drawn.",
              { seconds: Math.round((g.endUs - g.startUs) / 1e6) },
            )}
          </AppText>
        ))}
        <AppText variant="label" style={{ color: ride.muted }}>
          Speed is only shown. It never adds points.
        </AppText>
        <AppButton
          label={recordingId ? "Replay this run" : "Fly in: replay in 3D"}
          icon={Mountain}
          onPress={() =>
            go(
              recordingId
                ? `/coach/replay?recording=${recordingId}&run=${run.number}`
                : `/coach/replay?run=${run.number}`,
            )
          }
        />
      </Tinted>
    </View>
  );
}
const MOVE_COLOR = {
  linked_turns: ride.turns,
  straight_glide: ride.glide,
  air: ride.air,
  stationary: ride.standing,
} as const;
