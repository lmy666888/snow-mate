import React from "react";
import { Platform } from "react-native";
import { EmptyState, ScreenContainer } from "./ui";
/** The web app downloads a page's code when it is first opened. */
export const isLoadFailure = (error: unknown) => {
  const e = error as { message?: string; name?: string } | null;
  return /loading module .*failed|loadbundle|chunkloaderror|dynamically imported module/i.test(
    `${e?.name ?? ""} ${e?.message ?? ""}`,
  );
};
// A failed download stays in the bundler's cache, so only a page load gets the code again.
const reload = () => {
  // Reloading without a network would lose the whole app.
  if (Platform.OS === "web" && navigator.onLine) window.location.reload();
};
/** Says that a page could not be downloaded, in place of a blank window. Other errors pass through. */
export class LoadBoundary extends React.Component<
  React.PropsWithChildren,
  { error: unknown }
> {
  state = { error: null as unknown };
  static getDerivedStateFromError = (error: unknown) => ({ error });
  componentDidCatch(error: unknown) {
    if (Platform.OS === "web" && isLoadFailure(error))
      window.addEventListener("online", reload);
  }
  componentWillUnmount() {
    if (Platform.OS === "web") window.removeEventListener("online", reload);
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (!isLoadFailure(error)) throw error;
    return (
      <ScreenContainer>
        <EmptyState
          title="This page could not be loaded."
          message="Check your connection. The page opens by itself when you are back online."
          action="Try again"
          onPress={reload}
        />
      </ScreenContainer>
    );
  }
}
export const screenLayout = ({
  children,
}: {
  children: React.ReactElement;
}) => <LoadBoundary>{children}</LoadBoundary>;
