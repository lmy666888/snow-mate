import React, { useRef, useState } from "react";
import { View } from "react-native";
import { colors as c } from "../../../theme/tokens";
/** Drag to move through the run. */
export function Scrubber({
  value,
  max,
  onSeek,
  label,
  text,
  step = 10,
}: {
  value: number;
  max: number;
  onSeek: (seconds: number) => void;
  label: string;
  text: string;
  /** Seconds a screen reader moves at once. */
  step?: number;
}) {
  const box = useRef<React.ComponentRef<typeof View>>(null),
    left = useRef(0),
    [width, setWidth] = useState(1),
    clamp = (v: number) => Math.min(max, Math.max(0, v)),
    seek = (pageX: number) =>
      onSeek(clamp(((pageX - left.current) / width) * max)),
    share = max ? clamp(value) / max : 0;
  return (
    <View
      ref={box}
      testID="scrubber"
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      // The browser version ignores accessibilityValue.
      aria-valuemin={0}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(value)}
      aria-valuetext={text}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ nativeEvent }) =>
        onSeek(
          clamp(
            value + (nativeEvent.actionName === "increment" ? step : -step),
          ),
        )
      }
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      // Keep the drag when the page around it could scroll.
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        const { pageX } = e.nativeEvent;
        box.current?.measureInWindow((x) => {
          left.current = x;
          seek(pageX);
        });
      }}
      onResponderMove={(e) => seek(e.nativeEvent.pageX)}
      style={{ height: 44, justifyContent: "center" }}
    >
      <View
        pointerEvents="none"
        style={{ height: 6, borderRadius: 3, backgroundColor: c.border }}
      >
        <View
          style={{
            width: `${share * 100}%`,
            height: 6,
            borderRadius: 3,
            backgroundColor: c.accent,
          }}
        />
      </View>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: share * (width - 22),
          width: 22,
          height: 22,
          borderRadius: 11,
          backgroundColor: c.accent,
          borderWidth: 3,
          borderColor: c.surface,
        }}
      />
    </View>
  );
}
