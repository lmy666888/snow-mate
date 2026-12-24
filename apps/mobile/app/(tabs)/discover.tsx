import { DiscoverScreen } from "../../src/features/social/screens";
import { AccountDiscoverScreen } from "../../src/features/matching/DiscoverScreen";
import { useMode } from "../../src/stores/mode";
export default function Route() {
  return useMode((s) => s.mode) === "account" ? (
    <AccountDiscoverScreen />
  ) : (
    <DiscoverScreen />
  );
}
