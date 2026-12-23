import React, { useEffect } from "react";
import { Pressable, View } from "react-native";
import Animated, {
  Easing,
  Extrapolation,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Heart, Snowflake } from "lucide-react-native";
import { tr } from "../../i18n";
import { matchHaptic } from "../../services/haptics";
import { colors as c } from "../../theme/tokens";
/** The owner's limit is 2 seconds. */
export const MATCH_MOMENT_MS = 1800;
const CLAMP = Extrapolation.CLAMP;
const flakes = Array.from({ length: 16 }, (_, i) => {
  const angle = (i / 16) * Math.PI * 2 + (i % 3) * 0.2,
    reach = 95 + ((i * 37) % 60);
  return {
    x: Math.cos(angle) * reach * 1.15,
    y: Math.sin(angle) * reach * 0.75,
    size: 10 + ((i * 5) % 9),
    start: 0.28 + ((i * 7) % 10) / 100,
  };
});
function Flake({
  t,
  flake,
}: {
  t: SharedValue<number>;
  flake: (typeof flakes)[number];
}) {
  const style = useAnimatedStyle(() => {
    const p = interpolate(t.get(), [flake.start, 1], [0, 1], CLAMP);
    return {
      opacity: interpolate(p, [0, 0.15, 0.65, 1], [0, 1, 0.9, 0], CLAMP),
      transform: [
        { translateX: flake.x * p },
        { translateY: flake.y * p + 45 * p * p },
        { rotate: `${p * 160}deg` },
      ],
    };
  });
  return (
    <Animated.View style={[{ position: "absolute" }, style]}>
      <Snowflake size={flake.size} color={c.accent} strokeWidth={1.8} />
    </Animated.View>
  );
}
/** Reads t directly in the animated style: a value hidden in a helper function is not tracked. */
function useMeeting(t: SharedValue<number>, side: number) {
  return useAnimatedStyle(() => {
    const p = interpolate(t.get(), [0, 0.28], [0, 1], CLAMP);
    return {
      opacity: interpolate(p, [0, 0.4], [0, 1], CLAMP),
      transform: [{ translateX: side * 120 * (1 - p) ** 3 }],
    };
  });
}
/** Decoration only: text and buttons around it work from the first frame. Tap to skip. */
export function MatchMoment({
  left,
  right,
}: {
  left: React.ReactNode;
  right: React.ReactNode;
}) {
  const reduced = useReducedMotion(),
    t = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    matchHaptic();
    if (!reduced)
      t.set(
        withTiming(1, {
          duration: MATCH_MOMENT_MS,
          easing: Easing.linear,
        }),
      );
    return () => cancelAnimation(t);
  }, [reduced, t]);
  const leftStyle = useMeeting(t, -1),
    rightStyle = useMeeting(t, 1),
    heart = useAnimatedStyle(() => ({
      transform: [
        {
          scale: interpolate(
            t.get(),
            [0.22, 0.34, 0.42, 0.52, 0.6, 0.7, 0.8],
            [0, 1.35, 0.95, 1.25, 1, 1.12, 1],
            CLAMP,
          ),
        },
      ],
    }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr("Skip animation")}
      onPress={() => {
        cancelAnimation(t);
        t.set(1);
      }}
      style={{ height: 230, alignItems: "center", justifyContent: "center" }}
    >
      {!reduced &&
        flakes.map((flake, i) => <Flake key={i} t={t} flake={flake} />)}
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Animated.View style={[{ marginRight: -14 }, leftStyle]}>
          {left}
        </Animated.View>
        <Animated.View style={[{ marginLeft: -14 }, rightStyle]}>
          {right}
        </Animated.View>
      </View>
      <Animated.View
        style={[
          {
            position: "absolute",
            // On the lower edge, so it does not cover faces or initials.
            top: 146,
            width: 54,
            height: 54,
            borderRadius: 27,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: c.surface,
            borderWidth: 1,
            borderColor: c.border,
          },
          heart,
        ]}
      >
        <Heart size={26} color={c.coral} fill={c.coral} />
      </Animated.View>
    </Pressable>
  );
}
