import React, { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Heart, RotateCcw, X } from "lucide-react-native";
import i18n, { tr } from "../../i18n";
import { swipeHaptic } from "../../services/haptics";
import { colors as c } from "../../theme/tokens";
import { AppText, IconButton, Row } from "../ui";
const THRESHOLD = 100;
export interface DeckItem {
  id: string;
  name: string;
}
interface Leaving<T> {
  key: number;
  item: T;
  like: boolean;
  x: number;
}
function useTilt(x: SharedValue<number>, reduced: boolean) {
  return useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() },
      {
        rotate: reduced
          ? "0deg"
          : `${interpolate(x.get(), [-250, 250], [-11, 11], Extrapolation.CLAMP)}deg`,
      },
    ],
  }));
}
/** A tint and a word grow with the drag, so the outcome is visible before letting go. */
function Hint({ x, like }: { x: SharedValue<number>; like: boolean }) {
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(
      like ? x.get() : -x.get(),
      [15, THRESHOLD],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));
  const color = like ? c.green : c.coral,
    Icon = like ? Heart : X;
  return (
    <Animated.View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[
        {
          position: "absolute",
          inset: 0,
          borderRadius: 24,
          borderWidth: 3,
          borderColor: color,
          backgroundColor: color + "26",
          padding: 20,
          alignItems: like ? "flex-start" : "flex-end",
          pointerEvents: "none",
        },
        style,
      ]}
    >
      <Row
        style={{
          marginTop: 90,
          paddingHorizontal: 16,
          paddingVertical: 10,
          borderRadius: 999,
          backgroundColor: c.surface,
        }}
      >
        <Icon size={20} color={color} fill={like ? color : "transparent"} />
        <AppText style={{ color, fontWeight: "700" }}>
          {like ? "Ride together" : "Not this time"}
        </AppText>
      </Row>
    </Animated.View>
  );
}
function TopCard({
  children,
  label,
  onRelease,
}: React.PropsWithChildren<{
  label: string;
  onRelease: (like: boolean, x: number) => void;
}>) {
  const x = useSharedValue(0),
    reduced = useReducedMotion(),
    tilt = useTilt(x, reduced);
  const pan = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-14, 14],
    onUpdate: (event) => {
      "worklet";
      x.set(event.translationX);
    },
    onDeactivate: (event) => {
      "worklet";
      if (!event.canceled && Math.abs(event.translationX) > THRESHOLD)
        scheduleOnRN(onRelease, event.translationX > 0, event.translationX);
      else x.set(reduced ? 0 : withSpring(0, { damping: 18 }));
    },
  });
  return (
    <GestureDetector gesture={pan} touchAction="pan-y">
      <Animated.View
        style={tilt}
        accessibilityLabel={label}
        accessibilityActions={[
          { name: "like", label: tr("Like rider") },
          { name: "pass", label: tr("Pass rider") },
        ]}
        onAccessibilityAction={(e) =>
          onRelease(e.nativeEvent.actionName === "like", 0)
        }
      >
        {children}
        <Hint x={x} like />
        <Hint x={x} like={false} />
      </Animated.View>
    </GestureDetector>
  );
}
function LeavingCard({
  like,
  from,
  onGone,
  children,
}: React.PropsWithChildren<{
  like: boolean;
  from: number;
  onGone: () => void;
}>) {
  const { width } = useWindowDimensions(),
    x = useSharedValue(from),
    tilt = useTilt(x, false);
  useEffect(() => {
    x.set(
      withTiming((like ? 1 : -1) * (width + 80), { duration: 240 }, () =>
        scheduleOnRN(onGone),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per leaving card
  }, []);
  return (
    <Animated.View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[
        {
          position: "absolute",
          left: 0,
          right: 0,
          top: 0,
          pointerEvents: "none",
        },
        tilt,
      ]}
    >
      {children}
      <Hint x={x} like={like} />
    </Animated.View>
  );
}
/**
 * The decision counts at once: the next card is usable while the old one still flies away.
 * Buttons and screen reader actions do the same as a swipe.
 */
export function SwipeDeck<T extends DeckItem>({
  items,
  render,
  onDecide,
  onUndo,
  undoDisabled,
}: {
  items: T[];
  render: (item: T) => React.ReactNode;
  onDecide: (item: T, like: boolean) => void;
  onUndo: () => void;
  undoDisabled?: boolean;
}) {
  const reduced = useReducedMotion(),
    [leaving, setLeaving] = useState<Leaving<T>[]>([]),
    next = useRef(0),
    decided = useRef<string | null>(null),
    top = items[0];
  useEffect(() => {
    decided.current = null;
  }, [top?.id]);
  const decide = useCallback(
    (like: boolean, x: number) => {
      // A second tap before the next card arrives must not judge the same rider twice.
      if (!top || decided.current === top.id) return;
      decided.current = top.id;
      if (!reduced)
        setLeaving((all) => [
          ...all.slice(-2),
          { key: next.current++, item: top, like, x },
        ]);
      swipeHaptic();
      AccessibilityInfo.announceForAccessibility(
        i18n.t(like ? "Liked {{name}}" : "Passed {{name}}", { name: top.name }),
      );
      onDecide(top, like);
    },
    [top, reduced, onDecide],
  );
  if (!top) return null;
  return (
    <>
      <View>
        <View
          aria-hidden
          style={{
            position: "absolute",
            left: 14,
            right: 14,
            top: 14,
            bottom: -10,
            borderRadius: 24,
            backgroundColor: c.raised,
            borderWidth: 1,
            borderColor: c.border,
          }}
        />
        <TopCard key={top.id} label={top.name} onRelease={decide}>
          {render(top)}
        </TopCard>
        {leaving.map((card) => (
          <LeavingCard
            key={card.key}
            like={card.like}
            from={card.x}
            onGone={() =>
              setLeaving((all) => all.filter((v) => v.key !== card.key))
            }
          >
            {render(card.item)}
          </LeavingCard>
        ))}
      </View>
      <Row style={{ justifyContent: "center", gap: 28, marginTop: 10 }}>
        <IconButton
          icon={X}
          label="Pass rider"
          size={60}
          onPress={() => decide(false, 0)}
        />
        <View style={{ opacity: undoDisabled ? 0.4 : 1 }}>
          <IconButton
            icon={RotateCcw}
            label="Undo last swipe"
            onPress={onUndo}
          />
        </View>
        <IconButton
          icon={Heart}
          label="Like rider"
          size={60}
          accent
          onPress={() => decide(true, 0)}
        />
      </Row>
    </>
  );
}
