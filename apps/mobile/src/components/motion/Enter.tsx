import React from "react";
import { View, type DimensionValue } from "react-native";
import Animated, {
  FadeInDown,
  ReduceMotion,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { tr } from "../../i18n";
import { colors as c } from "../../theme/tokens";
/** Items of a list appear one after another. Later items do not wait longer than 0.3 s. */
export function Enter({
  index = 0,
  children,
}: React.PropsWithChildren<{ index?: number }>) {
  return (
    <Animated.View
      entering={FadeInDown.duration(240)
        .delay(Math.min(index, 6) * 50)
        .reduceMotion(ReduceMotion.System)}
    >
      {children}
    </Animated.View>
  );
}
export function Skeleton({ heights = [360] }: { heights?: DimensionValue[] }) {
  const reduced = useReducedMotion(),
    glow = useSharedValue(1);
  React.useEffect(() => {
    if (!reduced)
      glow.set(withRepeat(withTiming(0.45, { duration: 700 }), -1, true));
    return () => cancelAnimation(glow);
  }, [glow, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: glow.get() }));
  return (
    <View
      accessible
      accessibilityLabel={tr("Loading")}
      accessibilityState={{ busy: true }}
      style={{ gap: 14 }}
    >
      {heights.map((height, i) => (
        <Animated.View
          key={i}
          style={[
            { height, borderRadius: 24, backgroundColor: c.raised },
            style,
          ]}
        />
      ))}
    </View>
  );
}
