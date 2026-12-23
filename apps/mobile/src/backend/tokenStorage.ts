import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
const SIZE = 1800; // SecureStore values are limited to about 2 KB.
const key = (name: string, part: number) =>
  `${name.replace(/[^\w.-]/g, "_")}.${part}`;
/** Sign-in tokens go to the system keychain on phones. Undefined: the browser's own storage. */
export const tokenStorage =
  Platform.OS === "web"
    ? undefined
    : {
        async getItem(name: string) {
          let value = "";
          for (let i = 0; ; i++) {
            const part = await SecureStore.getItemAsync(key(name, i));
            if (part === null) return value || null;
            value += part;
          }
        },
        async setItem(name: string, value: string) {
          await this.removeItem(name);
          for (let i = 0; i * SIZE < value.length; i++)
            await SecureStore.setItemAsync(
              key(name, i),
              value.slice(i * SIZE, (i + 1) * SIZE),
            );
        },
        async removeItem(name: string) {
          for (let i = 0; ; i++) {
            if ((await SecureStore.getItemAsync(key(name, i))) === null) return;
            await SecureStore.deleteItemAsync(key(name, i));
          }
        },
      };
