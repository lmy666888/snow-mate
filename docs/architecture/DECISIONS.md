# Architecture decisions

| ID | Decision | Rationale and tradeoff |
|---|---|---|
| ADR-001 | Use supplied current workspace, not prompt's illustrative ~/Projects path | Initial audit proved this workspace is the empty Snowmate repo; avoids touching other projects. |
| ADR-002 | pnpm workspace with apps/mobile and two small contract packages | Makes protocol/types shareable without a monorepo task framework or premature services. Lockfile included as a reviewable artifact. |
| ADR-003 | Current Expo SDK 58 template versions, Expo Router, native StyleSheet tokens | Registry and official docs verified SDK 58. Expo install compatibility check pins native modules. No NativeWind/custom native module complexity. Actual iPhone verification remains outstanding. |
| ADR-004 | Five tabs with Prices under Trips and Profile as fifth tab | Preserves all five broad product domains and five-tab review requirement; prices remain a prominent Trips entry. |
| ADR-005 | Static fixtures + ephemeral UI state until approval | Delivers reviewable interaction without crossing mandatory feature gate. No durable matches, auth, AI, motion generator or network side effects. |
| ADR-006 | Minimal Zustand preview store + QueryClient provider with no endpoints | Share only name/stance/level/save flag/notice. Keeps future server state separate without a fake repository layer. |
| ADR-007 | Eleven essential SQL tables now, remaining fourteen entities documented | Validates hard auth/match/membership/privacy boundaries early, defers feature-specific schemas until implementation needs them. Migration is local-only, not mobile-integrated. |
| ADR-008 | Definer matching RPC and read helpers with restricted grants | Canonical pair + advisory transaction lock prevents unilateral/duplicate matches; helpers avoid recursive membership RLS. Rate limits/concurrency load tests remain integration work. |
| ADR-009 | Synthetic-only client session inserts, no origin updates | A client cannot self-assert verified real measurements. Trusted validation/ingestion is future work. |
| ADR-010 | Versioned provider contract now, implementation after gate | User explicitly places deterministic MockMotionProvider after UI approval. Future board-frame units/time metadata are specified before BLE work. |
| ADR-011 | Bundle replaceable licensed stock media and label fictional identities | Demo can render after bundle load without network imagery. Landscape is not a verified resort photo and portrait is not a real Snowmate member. |
| ADR-012 | Browser screenshots + JS bundle export instead of claiming native runtime | This host has Command Line Tools only. Full Xcode/Simulator and physical device validation cannot be fabricated. |
| ADR-013 | No Supabase client/AI edge functions until approval | Credentials are unnecessary for this review, and backend connection is explicitly later scope. No production deploys or paid services. |

| ADR-014 | Owner-directed pale pink base, mauve accents, Allura script wordmark | Latest explicit UI feedback overrides original dark-first concept. Bundled OFL font keeps branding offline; body remains native for readability. Light interface and dark StatusBar content are the current review target. |

| ADR-015 | M1.1 phrase-key en/zh resources at shared UI boundaries | Keeps inherited prototype routes translated through AppText/Button/Field while dynamic user inputs remain original. Static key audit and en/zh interpolation parity are tested. Language never derives region. |
| ADR-016 | Device-local identity and media adapters, no pretend auth/upload | M2.0 owns real Supabase auth. Native document files and Web IndexedDB retain local photos; actual native behavior remains device-test work. |
| ADR-017 | Pure social rules + deterministic repository + versioned local store | Filters/history/blocks affect actual demo results; seeded reciprocity alone creates demo matches. Replacing data access later cannot turn fixture flags into real authorization. |
| ADR-018 | Main protection enabled; M1.1 is an unmerged PR | Required checks/review/admin enforcement are API-confirmed. No automatic milestone acceptance, final tag or release. |
| ADR-019 | M1.3 uses a local Supabase; the app refuses any address outside this computer and its private network | Owner allows no hosted project yet. Demo and account mode are separate stores and only a button switches them. |
| ADR-020 | Rule scoring inside PostgreSQL, baselines in Python | There are no real users to train on. Generated cases keep both scores equal. |
| ADR-021 | Reanimated and Gesture Handler for all motion, plus expo-haptics | Both were installed and all are in Expo Go for SDK 58. Lottie and Skia are also available there but nothing here needs them. |
| ADR-022 | Photos are redrawn as JPEG before upload | Removes GPS and time metadata without a server step. |
| ADR-023 | A post is published only by the check service or an administrator; every failure or timeout goes to a person | A stopped service delays posts instead of letting them through. |
| ADR-024 | `Classifier` is an interface with local phrase rules; every picture needs a person | No paid service yet. The rules miss most real abuse and no accuracy is claimed. |
| ADR-025 | The audit log is append-only and hash-chained, and stores random ids and results only | It can outlive an account without its content. A database owner could still rewrite the whole chain, since no copy is kept elsewhere. |
| ADR-026 | An appeal needs an administrator other than the one who decided | Two administrators are the minimum for operation. |
| ADR-027 | The review console is a separate page served on 127.0.0.1 only | Keeps administration out of the app. Rights come from the database, never from the page. |
| ADR-028 | `react-native-view-shot` and `expo-sharing` for share pictures, `html2canvas-pro` on the web, `jpeg-js` in the service | All MIT or BSD-3. `jpeg-js` is plain JavaScript and runs in a worker with limits. |
| ADR-029 | Deleted content under review moves to `private.evidence`; the public row is really deleted | No public query can leak it, and it works for account deletion. Pictures keep their one file and clean-up skips them. |
| ADR-030 | Suspended emails are kept as HMAC with a key in Supabase Vault, compared in a trigger on `profiles` | Works without the service running. If the key is lost, no profile can be created and old records no longer match. It does not stop a new email. |
| ADR-031 | Limits on immediate hiding are per account, with an exception for two or more accounts | See `REPORT_LIMITS.md` for the numbers and tradeoffs. |
| ADR-032 | `packages/ride-track` is pure calculation on the phone; a run is everything between two lifts | Nothing is sent. Runs are found from pressure, distance from smoothed GPS, standing still from motion. The limits were tuned on generated data and need real rides. |
| ADR-033 | A scorer receives rhythm, balance and flow only | Speed, distance and duration are missing from its type, so neither the demo rules nor a later model can reward them. |
| ADR-034 | The day overview draws tracks as SVG without map tiles | No request reveals where someone rode. It stays as the fallback when WebGL is missing. |
| ADR-035 | The 3D replay is one packed page in a WebView, also used for its 2D view. Its engine was MapLibre GL JS until ADR-039 | MapLibre Native has no 3D terrain. The page has no network access, and both sides check every message. |
| ADR-036 | The demo mountain is generated, not taken from a real map | No licence, attribution or request limits apply yet. `MAP_SOURCES.md` compares real sources. |
| ADR-037 | `HudFrame` 1.x allows `use: "replay"` only | Showing information to someone who rides needs a safety review and a new version. |
| ADR-038 | Edge angle in a frame names its source | A phone track gives an estimate; only a sensor on the board can measure it. |
| ADR-039 | Three.js draws the replay, in a sunset style unless the time of the ride says otherwise | Chosen by the owner from two samples. MapLibre draws no shadows, rider or snow. See `RIDE_WORLD_ENGINES.md`. |
| ADR-040 | A recorded ride gets a mountain made from its own runs and a fixed seed, behind the `Elevation` interface | No map of the place is needed and nobody learns where someone rode. Every area says whether it is measured or generated. Real heights, for example from USGS, can replace the source without a change to the drawing. |
| ADR-041 | The light follows the sun's height at the place and time of the ride; the phone's clock is the fallback | Works offline and in every season and time zone. The page itself only gets the name of the style, never a time. |
| ADR-042 | A slow device loses trees, flakes, shadows and sharpness step by step, never track data | It does not go back up during a replay, because a changing picture disturbs more than a simpler one. |
