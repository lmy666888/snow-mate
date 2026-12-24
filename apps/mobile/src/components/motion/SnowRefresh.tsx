import React, { useEffect } from "react";
import { View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Snowflake } from "lucide-react-native";
import { tr } from "../../i18n";
import { colors as c } from "../../theme/tokens";
import { AppText } from "../ui";
const PULL = 70,
  FALL = 78;
const flakes = Array.from({ length: 12 }, (_, i) => ({
  left: `${4 + ((i * 29) % 92)}%` as const,
  size: 9 + ((i * 7) % 8),
  offset: ((i * 5) % 12) / 12,
}));
function Flake({
  t,
  pull,
  flake,
}: {
  t: SharedValue<number>;
  pull: SharedValue<number>;
  flake: (typeof flakes)[number];
}) {
  const style = useAnimatedStyle(() => {
    const p = (t.get() + pull.get() * 0.5 + flake.offset) % 1;
    return {
      opacity: Math.min(1, p * 5, (1 - p) * 5),
      transform: [
        { translateY: p * FALL },
        { translateX: Math.sin((p + flake.offset) * 6) * 7 },
        { rotate: `${p * 180}deg` },
      ],
    };
  });
  return (
    <Animated.View
      style={[{ position: "absolute", top: -4, left: flake.left }, style]}
    >
      <Snowflake size={flake.size} color={c.accent} strokeWidth={1.7} />
    </Animated.View>
  );
}
/** Pull the page head down for new posts. Snow falls until they arrive; the list stays usable. */
export function SnowRefresh({
  refreshing,
  onRefresh,
  children,
}: React.PropsWithChildren<{ refreshing: boolean; onRefresh: () => void }>) {
  const reduced = useReducedMotion(),
    t = useSharedValue(0),
    pull = useSharedValue(0),
    open = useSharedValue(0);
  useEffect(() => {
    if (!refreshing) {
      open.set(reduced ? 0 : withTiming(0, { duration: 220 }));
      cancelAnimation(t);
      return;
    }
    open.set(reduced ? 1 : withTiming(1, { duration: 160 }));
    if (!reduced) {
      t.set(0);
      t.set(
        withRepeat(
          withTiming(1, { duration: 1300, easing: Easing.linear }),
          -1,
        ),
      );
    }
    return () => cancelAnimation(t);
  }, [refreshing, reduced, t, open]);
  const pan = usePanGesture({
    activeOffsetY: 10,
    failOffsetX: [-18, 18],
    onUpdate: (event) => {
      "worklet";
      pull.set(Math.min(1.2, Math.max(0, event.translationY / PULL)));
    },
    onDeactivate: (event) => {
      "worklet";
      if (!event.canceled && event.translationY > PULL) scheduleOnRN(onRefresh);
      pull.set(reduced ? 0 : withTiming(0, { duration: 180 }));
    },
  });
  // A transform and an opacity only: no layout work while moving.
  const head = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.max(pull.get() * 34, open.get() * 34) }],
  }));
  const snow = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(pull.get(), open.get())),
  }));
  return (
    <GestureDetector gesture={pan} touchAction="none">
      <View>
        <Animated.View
          aria-hidden
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={[
            {
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: FALL,
              pointerEvents: "none",
            },
            snow,
          ]}
        >
          {!reduced &&
            flakes.map((flake, i) => (
              <Flake key={i} t={t} pull={pull} flake={flake} />
            ))}
        </Animated.View>
        <Animated.View style={head}>{children}</Animated.View>
        {refreshing && (
          <AppText
            accessibilityLiveRegion="polite"
            variant="caption"
            style={{ position: "absolute", top: 0, right: 0, color: c.muted }}
          >
            {tr("Looking for new posts…")}
          </AppText>
        )}
      </View>
    </GestureDetector>
  );
}
