import { ProfileScreen } from "../../src/features/profile/screens";
import { AccountProfileScreen } from "../../src/features/matching/ProfileScreen";
import { useMode } from "../../src/stores/mode";
export default function Route() {
  return useMode((s) => s.mode) === "account" ? (
    <AccountProfileScreen />
  ) : (
    <ProfileScreen />
  );
}
