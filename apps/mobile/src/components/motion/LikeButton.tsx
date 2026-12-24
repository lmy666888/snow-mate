import React, { useState } from "react";
import { Pressable } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Heart, Snowflake } from "lucide-react-native";
import { tr } from "../../i18n";
import { swipeHaptic } from "../../services/haptics";
import { colors as c } from "../../theme/tokens";
import { AppText } from "../ui";
const flakes = Array.from({ length: 6 }, (_, i) => {
  const angle = (i / 6) * Math.PI * 2 - Math.PI / 2;
  return { x: Math.cos(angle) * 24, y: Math.sin(angle) * 22 };
});
function Flake({ t, x, y }: { t: SharedValue<number>; x: number; y: number }) {
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(
      t.get(),
      [0, 0.2, 0.7, 1],
      [0, 1, 0.8, 0],
      Extrapolation.CLAMP,
    ),
    transform: [{ translateX: x * t.get() }, { translateY: y * t.get() }],
  }));
  return (
    <Animated.View
      style={[
        { position: "absolute", left: 7, top: 17, pointerEvents: "none" },
        style,
      ]}
    >
      <Snowflake size={10} color={c.accent} />
    </Animated.View>
  );
}
/** The heart fills at once; the 0.5 s animation runs beside it and never delays a tap. */
export function LikeButton({
  liked,
  count,
  onChange,
}: {
  liked: boolean;
  count: number;
  onChange: (liked: boolean) => void;
}) {
  const reduced = useReducedMotion(),
    t = useSharedValue(0),
    [played, setPlayed] = useState(false);
  const heart = useAnimatedStyle(() => ({
    transform: [
      { scale: interpolate(t.get(), [0, 0.25, 0.55, 1], [1, 1.4, 0.92, 1]) },
    ],
  }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr(liked ? "Unlike post" : "Like post")}
      accessibilityValue={{ text: String(count) }}
      onPress={() => {
        if (!liked) {
          swipeHaptic();
          if (!reduced) {
            setPlayed(true);
            t.set(0);
            t.set(withTiming(1, { duration: 500 }));
          }
        }
        onChange(!liked);
      }}
      style={{
        minHeight: 44,
        minWidth: 44,
        flexDirection: "row",
        alignItems: "center",
        gap: 7,
      }}
    >
      {played && flakes.map((f, i) => <Flake key={i} t={t} {...f} />)}
      <Animated.View style={heart}>
        <Heart
          size={23}
          color={liked ? c.coral : c.text}
          fill={liked ? c.coral : "transparent"}
        />
      </Animated.View>
      <AppText variant="label" localize={false}>
        {count}
      </AppText>
    </Pressable>
  );
}
