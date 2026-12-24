import type { GestureResponderEvent } from "react-native";
/** Where a press landed inside its view. Browsers report clicks as offsetX/Y. */
export function tapPoint({ nativeEvent: e }: GestureResponderEvent) {
  const web = e as unknown as { offsetX?: number; offsetY?: number };
  return [web.offsetX ?? e.locationX, web.offsetY ?? e.locationY] as const;
}
