import { MatchScreen } from "../../src/features/social/screens";
import { AccountMatchScreen } from "../../src/features/matching/MatchScreens";
import { useMode } from "../../src/stores/mode";
export default function Route() {
  return useMode((s) => s.mode) === "account" ? (
    <AccountMatchScreen />
  ) : (
    <MatchScreen />
  );
}
