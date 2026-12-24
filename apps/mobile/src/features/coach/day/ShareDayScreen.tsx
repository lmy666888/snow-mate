import React, { useRef, useState } from "react";
import { Platform, View } from "react-native";
import { useTranslation } from "react-i18next";
import { mapForPicture } from "@snowmate/ride-track";
import { colors as c } from "../../../theme/tokens";
import {
  AppButton,
  AppText,
  Badge,
  PageHeader,
  Row,
  ScreenContainer,
} from "../../../components/ui";
import { savePicture } from "../../../services/picture";
import { Toggle } from "../../community/parts";
import { Problem, useProblem } from "../../matching/parts";
import { Fact } from "./DayOverview";
import { PictureMap } from "./RideMap";
import { clock, demoDay, km, metres, runsOf } from "./model";
export function ShareDayScreen() {
  const card = useRef<React.ComponentRef<typeof View>>(null),
    [withMap, setWithMap] = useState(false),
    { error, busy, run } = useProblem(),
    { i18n } = useTranslation(),
    day = demoDay;
  return (
    <ScreenContainer>
      <PageHeader back title="A picture of your day." />
      <View
        ref={card}
        collapsable={false}
        testID="day-picture"
        style={{
          padding: 26,
          gap: 18,
          borderRadius: 26,
          backgroundColor: c.background,
          borderWidth: 1,
          borderColor: c.border,
        }}
      >
        <Row style={{ justifyContent: "space-between" }}>
          <AppText
            localize={false}
            style={{
              fontFamily: "SnowmateScript",
              fontSize: 36,
              lineHeight: 44,
              color: c.accent,
            }}
          >
            Snowmate
          </AppText>
          <Badge tone="gold">SIMULATED</Badge>
        </Row>
        {withMap && <PictureMap runs={mapForPicture(day).runs} />}
        <Row
          style={{
            justifyContent: "space-between",
            flexWrap: "wrap",
            rowGap: 14,
          }}
        >
          <Fact value={km(day.distanceM, i18n.language)} label="Riding" />
          <Fact value={metres(day.dropM, i18n.language)} label="Descent" />
          <Fact value={String(runsOf(day).length)} label="Runs" />
          <Fact value={clock(day.movingS)} label="Time moving" />
        </Row>
      </View>
      <Toggle
        label="Show the shape of the runs"
        value={withMap}
        onChange={setWithMap}
      />
      <AppText style={{ color: c.muted }}>
        No date, time of day or place name is added. With the shape on,
        everything within 300 m of where the day started and ended is left out.
        Someone who knows the mountain may still recognize it.
      </AppText>
      <AppButton
        label={Platform.OS === "web" ? "Save picture" : "Share picture"}
        disabled={busy}
        onPress={() => void run(() => savePicture(card))}
      />
      {!!error && <Problem error={error} />}
    </ScreenContainer>
  );
}
