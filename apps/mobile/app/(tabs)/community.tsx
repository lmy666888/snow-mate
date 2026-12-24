import { CommunityScreen } from "../../src/features/community/screens";
import { AccountCommunityScreen } from "../../src/features/community/FeedScreens";
import { useMode } from "../../src/stores/mode";
export default function Route() {
  return useMode((s) => s.mode) === "account" ? (
    <AccountCommunityScreen />
  ) : (
    <CommunityScreen />
  );
}
