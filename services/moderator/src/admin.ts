// Usage: pnpm moderation:admin <email> [--revoke]. Administrators are made here, never in an app.
import { localServer } from "./local.ts";
const [email, flag] = process.argv.slice(2);
if (!email) throw new Error("Usage: pnpm moderation:admin <email> [--revoke]");
const db = localServer();
const { data, error } = await db.auth.admin.listUsers({ perPage: 1000 });
if (error) throw error;
const user = data.users.find((u) => u.email === email.toLowerCase());
if (!user) throw new Error("No account with this email on the local server");
const granted = flag !== "--revoke";
const result = await db.rpc("set_admin", { target: user.id, granted });
if (result.error) throw result.error;
console.log(granted ? "Administrator added." : "Administrator removed.");
