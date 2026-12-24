import { useEffect, useState } from "react";
/** The page is large, so it is only read when a replay opens. */
export function useMapHtml(onError: () => void) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    import("../../../generated/rideMap.json").then(
      (m) => active && setHtml(m.default.html),
      () => active && onError(),
    );
    return () => {
      active = false;
    };
    // Loaded once. The parent's callback only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return html;
}
