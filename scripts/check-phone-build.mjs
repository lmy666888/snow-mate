// Checks a built .app: does it open without this Mac, and may it record while locked?
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iosTarget } from './ios-target.mjs';
const app = process.argv[2], problems = [];
const plist = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', join(app, 'Info.plist')], { encoding: 'utf8' }));
const expect = (ok, text) => { console.log(`${ok ? '✓' : '✗'} ${text}`); if (!ok) problems.push(text); };
const lowest = iosTarget(resolve(dirname(fileURLToPath(import.meta.url)), '../apps/mobile'));
expect(plist.MinimumOSVersion === lowest, `it asks for iOS ${lowest} or newer`);
let bundle = Buffer.alloc(0);
try { bundle = readFileSync(join(app, 'main.jsbundle')); } catch { /* reported below */ }
expect(bundle.length > 1e6, 'the JavaScript is packed into the app');
expect(!bundle.includes('127.0.0.1:54321'), 'the app does not look for the test server of this Mac');
expect(plist.UIBackgroundModes?.includes('location'), 'location may run in the background');
expect(plist.UIApplicationSceneManifest?.UISceneConfigurations?.UIWindowSceneSessionRoleApplication?.[0]?.UISceneDelegateClassName, 'it opens on iOS 27, which needs a scene delegate');
expect(plist.NSLocationWhenInUseUsageDescription && plist.NSMotionUsageDescription, 'both questions are explained');
expect(plist.UIFileSharingEnabled === true, 'recordings can be fetched with the Finder');
expect(readdirSync(app).includes('zh-Hans.lproj'), 'the questions exist in Chinese');
// Only a string that the recorder contains. A missing module would otherwise look like Expo Go.
const program = readFileSync(join(app, plist.CFBundleExecutable));
expect(program.includes('snowmate.ride-recorder'), 'the recorder is part of the app');
expect(!program.includes('snowmate.test.'), 'no stand-in of a test is part of the app');
if (problems.length) process.exit(1);
