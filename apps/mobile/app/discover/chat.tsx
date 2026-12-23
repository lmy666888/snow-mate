import { ChatScreen } from "../../src/features/social/screens";
import { AccountChatScreen } from "../../src/features/matching/MatchScreens";
import { useMode } from "../../src/stores/mode";
export default function Route() {
  return useMode((s) => s.mode) === "account" ? (
    <AccountChatScreen />
  ) : (
    <ChatScreen />
  );
}
