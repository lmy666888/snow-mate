import { CreatePostScreen } from "../../src/features/community/screens";
import { AccountComposeScreen } from "../../src/features/community/PostScreens";
import { useMode } from "../../src/stores/mode";
export default function Route() {
  return useMode((s) => s.mode) === "account" ? (
    <AccountComposeScreen />
  ) : (
    <CreatePostScreen />
  );
}
