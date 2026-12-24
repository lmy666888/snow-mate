import type { ComponentRef, RefObject } from "react";
import { Platform, type View } from "react-native";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
/** Saves a view as a picture on the web and opens the share sheet on a phone. */
export async function savePicture(
  view: RefObject<ComponentRef<typeof View> | null>,
) {
  if (Platform.OS === "web") {
    const link = document.createElement("a");
    link.href = await captureRef(view, { format: "png", result: "data-uri" });
    link.download = "snowmate.png";
    link.click();
  } else
    await Sharing.shareAsync(
      await captureRef(view, { format: "png", result: "tmpfile" }),
      { mimeType: "image/png" },
    );
}
