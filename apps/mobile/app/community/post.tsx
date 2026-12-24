import { PostDetailScreen } from "../../src/features/community/screens";
import { AccountPostScreen } from "../../src/features/community/PostScreens";
import { useMode } from "../../src/stores/mode";
export default function Route() {
  return useMode((s) => s.mode) === "account" ? (
    <AccountPostScreen />
  ) : (
    <PostDetailScreen />
  );
}
