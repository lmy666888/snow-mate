import React, { useEffect, useImperativeHandle, useRef } from "react";
import { readFromPage, write } from "./messages";
import type { MapPageProps } from "./MapPage.types";
import { useMapHtml } from "./useMapHtml";
/** Browsers: the same page in a frame with an origin of its own. */
export function MapPage({ ref, onMessage, label }: MapPageProps) {
  const frame = useRef<HTMLIFrameElement>(null),
    loads = useRef(0),
    listener = useRef(onMessage),
    fail = () => onMessage({ type: "failed", reason: "error" }),
    html = useMapHtml(fail);
  useEffect(() => {
    listener.current = onMessage;
  });
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow)
        return;
      const message = readFromPage(event.data);
      if (message) listener.current(message);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  useImperativeHandle(ref, () => ({
    // A sandboxed frame has no origin that could be named here.
    send: (message) =>
      frame.current?.contentWindow?.postMessage(write(message), "*"),
  }));
  if (!html) return null;
  return (
    <iframe
      ref={frame}
      title={label}
      srcDoc={html}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      // A second load means that the page went somewhere else.
      onLoad={() => {
        if (++loads.current > 1) fail();
      }}
      style={{ border: 0, width: "100%", height: "100%", display: "block" }}
    />
  );
}
