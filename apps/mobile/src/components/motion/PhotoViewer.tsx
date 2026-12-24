import React, { useEffect, useState } from "react";
import {
  Image,
  Modal,
  Pressable,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { X } from "lucide-react-native";
import { AppText, IconButton } from "../ui";
export interface OpenPhoto {
  uri: string;
  alt: string;
  ratio: number;
  from: { x: number; y: number; width: number; height: number };
}
/** A tapped picture grows from its place in the list to the full screen, and returns there. */
export function PhotoViewer({
  photo,
  onClosed,
}: {
  photo: OpenPhoto;
  onClosed: () => void;
}) {
  const { width, height } = useWindowDimensions(),
    reduced = useReducedMotion(),
    p = useSharedValue(reduced ? 1 : 0),
    [closing, setClosing] = useState(false);
  const w = Math.min(width, (height - 160) * photo.ratio),
    h = w / photo.ratio,
    left = (width - w) / 2,
    top = (height - h) / 2;
  const { from } = photo;
  const scale = from.width / w,
    dx = from.x + from.width / 2 - (left + w / 2),
    dy = from.y + from.height / 2 - (top + h / 2);
  useEffect(() => {
    if (!reduced)
      p.set(withTiming(1, { duration: 280, easing: Easing.out(Easing.cubic) }));
  }, [p, reduced]);
  const close = () => {
    if (closing) return;
    setClosing(true);
    if (reduced) return onClosed();
    p.set(
      withTiming(0, { duration: 220 }, () => {
        "worklet";
        scheduleOnRN(onClosed);
      }),
    );
  };
  const picture = useAnimatedStyle(() => ({
    transform: [
      { translateX: dx * (1 - p.get()) },
      { translateY: dy * (1 - p.get()) },
      { scale: interpolate(p.get(), [0, 1], [scale, 1]) },
    ],
  }));
  const shade = useAnimatedStyle(() => ({ opacity: p.get() }));
  return (
    <Modal visible transparent animationType="none" onRequestClose={close}>
      <View style={{ flex: 1 }} accessibilityViewIsModal>
        <Animated.View
          style={[
            { position: "absolute", inset: 0, backgroundColor: "#2B1C25F2" },
            shade,
          ]}
        >
          <Pressable
            aria-hidden
            tabIndex={-1}
            onPress={close}
            style={{ flex: 1 }}
          />
        </Animated.View>
        <Animated.View
          style={[
            { position: "absolute", left, top, width: w, height: h },
            { pointerEvents: "none" },
            picture,
          ]}
        >
          <Image
            source={{ uri: photo.uri }}
            accessibilityLabel={photo.alt}
            style={{ width: w, height: h, borderRadius: 14 }}
          />
        </Animated.View>
        <Animated.View
          style={[
            { position: "absolute", top: 44, right: 18, left: 18, gap: 10 },
            { alignItems: "flex-end", pointerEvents: "box-none" },
            shade,
          ]}
        >
          <IconButton icon={X} label="Close picture" onPress={close} />
        </Animated.View>
        {!!photo.alt && (
          <AppText
            localize={false}
            style={{
              position: "absolute",
              left: 20,
              right: 20,
              bottom: 34,
              color: "#fff",
              textAlign: "center",
            }}
          >
            {photo.alt}
          </AppText>
        )}
      </View>
    </Modal>
  );
}
