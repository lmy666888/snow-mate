import * as Haptics from "expo-haptics";
import { Platform } from "react-native";
const quiet = (run: () => Promise<unknown>) => {
  if (Platform.OS !== "web") void run().catch(() => {});
};
export const swipeHaptic = () => quiet(() => Haptics.selectionAsync());
export const matchHaptic = () =>
  quiet(() =>
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  );
