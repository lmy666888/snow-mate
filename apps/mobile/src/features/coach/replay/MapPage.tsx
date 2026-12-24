import React, { useImperativeHandle, useRef } from "react";
import { WebView } from "react-native-webview";
import { readFromPage, write } from "./messages";
import { PAGE_URL, mayOpen } from "./model";
import type { MapPageProps } from "./MapPage.types";
import { useMapHtml } from "./useMapHtml";
/** Phones: the bundled page in a WebView that can open nothing else. */
export function MapPage({ ref, onMessage, label }: MapPageProps) {
  const view = useRef<WebView<object>>(null),
    fail = () => onMessage({ type: "failed", reason: "error" }),
    html = useMapHtml(fail);
  useImperativeHandle(ref, () => ({
    send: (message) => view.current?.postMessage(write(message)),
  }));
  if (!html) return null;
  return (
    // The library types its own props as undefined; an object adds nothing.
    <WebView<object>
      ref={view}
      source={{ html, baseUrl: PAGE_URL }}
      accessibilityLabel={label}
      style={{ flex: 1, backgroundColor: "transparent" }}
      // An address outside this list would be handed to the system browser.
      // Everything is let through to the check below, which refuses it.
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={({ url }) => mayOpen(url)}
      onNavigationStateChange={({ url }) => {
        if (url && !mayOpen(url)) fail();
      }}
      onMessage={({ nativeEvent }) => {
        const message = mayOpen(nativeEvent.url)
          ? readFromPage(nativeEvent.data)
          : null;
        if (message) onMessage(message);
      }}
      onError={fail}
      onRenderProcessGone={fail}
      onContentProcessDidTerminate={fail}
      incognito
      cacheEnabled={false}
      domStorageEnabled={false}
      allowFileAccess={false}
      geolocationEnabled={false}
      javaScriptCanOpenWindowsAutomatically={false}
      allowsLinkPreview={false}
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
    />
  );
}
