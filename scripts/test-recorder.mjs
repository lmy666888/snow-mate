// Runs the real recorder in the iOS Simulator: record, kill, start again, stop, read.
// Then once more while iOS never answers about notifications.
// `--app <Snowmate.app> <picture>` opens the finished app instead, without a development server.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), source = join(root, 'apps/mobile/modules/ride-recorder');
const run = (...c) => execFileSync(c[0], c.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const sim = (...c) => run('xcrun', 'simctl', ...c);
const folder = mkdtempSync(join(tmpdir(), 'snowmate-recorder-')), app = join(folder, 'Host.app'), id = 'test.snowmate.recorder';
mkdirSync(app);
writeFileSync(join(app, 'Info.plist'), JSON.stringify({
 CFBundleIdentifier: id, CFBundleExecutable: 'Host', CFBundleName: 'Host', CFBundlePackageType: 'APPL', CFBundleVersion: '1', CFBundleShortVersionString: '1',
 LSRequiresIPhoneOS: true,
 UIApplicationSceneManifest: { UIApplicationSupportsMultipleScenes: false, UISceneConfigurations: { UIWindowSceneSessionRoleApplication: [{ UISceneConfigurationName: 'Main', UISceneDelegateClassName: 'HostScene' }] } }, UILaunchScreen: {}, UIBackgroundModes: ['location'],
 NSLocationWhenInUseUsageDescription: 'Test', NSMotionUsageDescription: 'Test',
}));
run('plutil', '-convert', 'xml1', join(app, 'Info.plist'));
const sdk = run('xcrun', '--sdk', 'iphonesimulator', '--show-sdk-path');
run('xcrun', '--sdk', 'iphonesimulator', 'swiftc', '-swift-version', '5', '-target', 'arm64-apple-ios17.0-simulator', '-sdk', sdk, '-o', join(app, 'Host'),
 join(source, 'ios/RideFile.swift'), join(source, 'ios/RideRecorder.swift'), join(source, 'tests/host/main.swift'));
run('codesign', '--force', '--sign', '-', app);
// Some versions of iOS come once more for a single model, so model and version are chosen together.
const { runtimes } = JSON.parse(sim('list', '--json'));
const pairs = runtimes.filter((r) => r.isAvailable && r.platform === 'iOS')
 .flatMap((runtime) => runtime.supportedDeviceTypes.filter((d) => /^iPhone \d+/.test(d.name)).map((type) => ({ runtime, type })));
assert.ok(pairs.length, runtimes.map((r) => r.identifier).join());
const { runtime, type } = pairs.at(-1);
const device = sim('create', 'snowmate-recorder-test', type.identifier, runtime.identifier);
console.log(`${type.name}, ${runtime.name}`);
try {
 sim('boot', device); sim('bootstatus', device, '-b');
 const at = process.argv.indexOf('--app');
 if (at > 0) {
  const built = resolve(process.argv[at + 1]);
  const bundle = run('plutil', '-extract', 'CFBundleIdentifier', 'raw', join(built, 'Info.plist'));
  sim('install', device, built); sim('launch', device, bundle); await wait(12_000);
  sim('io', device, 'screenshot', resolve(process.argv[at + 2]));
  assert.match(sim('spawn', device, 'launchctl', 'list'), new RegExp(bundle.replaceAll('.', '\\.')), 'the app is still running');
  console.log('PASS: the Release app opens without a development server');
 } else {
  sim('install', device, app); sim('privacy', device, 'grant', 'location', id);
  // An invented place in the open Pacific, as in the generated demo day.
  sim('location', device, 'start', '--speed=8', '--interval=1', '45,-150', '45.02,-150', '45.04,-150.01');
  let data = join(sim('get_app_container', device, id, 'data'), 'Documents/rides');
  const file = () => join(data, readdirSync(data).find((f) => f.endsWith('.snowride')));
  const read = async () => {
   const { recordingReader } = await import('../packages/ride-recording/src/index.ts');
   const reader = recordingReader(); reader.push(Uint8Array.from(readFileSync(file()))); return reader.finish();
  };
  sim('launch', device, id, 'record');
  // The first start on a fresh simulator can take long.
  for (let i = 0; i < 90 && !existsSync(join(data, 'active.json')); i++) await wait(1000);
  await wait(12_000);
  // Another app in front: the recorder has to go on in the background.
  sim('launch', device, 'com.apple.Preferences'); await wait(15_000);
  const before = await read();
  console.log('log:', readFileSync(join(data, 'log.txt'), 'utf8'));
  assert.ok(before.durationUs > 20e6, `recorded for ${before.durationUs / 1e6} s`);
  assert.ok(before.streams.gps.samples > 15, `${before.streams.gps.samples} fixes`);
  assert.equal(before.input.origin, 'synthetic');
  // The app dies without warning.
  run('bash', '-c', `kill -9 $(xcrun simctl spawn ${device} launchctl list | awk '/${id}/{print $1}')`);
  await wait(12_000);
  sim('launch', device, id, 'finish');
  // The last thing it does. A slow machine needs a while between the file and this line.
  for (let i = 0; i < 90 && !readFileSync(join(data, 'log.txt'), 'utf8').includes('\nstopped '); i++) await wait(1000);
  const after = await read(), log = readFileSync(join(data, 'log.txt'), 'utf8');
  console.log(log, after.streams, after.interruptions);
  assert.match(log, /resumed ride-\d+-\d+\nstopped none\n$/);
  assert.equal(readdirSync(data).filter((f) => f.endsWith('.snowride')).length, 1, 'one file');
  assert.ok(!readdirSync(data).includes('active.json'));
  assert.equal(after.stopped, true);
  assert.equal(after.interruptions.length, 1, 'the time without the app is a gap');
  assert.equal(after.missingChunks, 0);
  assert.ok(after.streams.gps.samples > before.streams.gps.samples + 4, 'it went on');
  assert.ok(run('xattr', '-l', data).includes('com.apple.metadata:com_apple_backup_excludeItem'), 'not in a backup');
  // The weekly reinstall: installing over the app moves its folder but keeps what is in it.
  const [name] = readdirSync(data).filter((f) => f.endsWith('.snowride')), bytes = readFileSync(join(data, name));
  sim('install', device, app);
  assert.ok(readFileSync(join(sim('get_app_container', device, id, 'data'), 'Documents/rides', name)).equals(bytes), 'the recording survives a reinstall');
  console.log('PASS: recorded in the background, killed, went on in the same file with a gap, kept by a reinstall');
  // iOS never answers about notifications: neither the start, the writing nor the end may wait for it.
  assert.ok(readFileSync(join(app, 'Host')).includes('snowmate.test.silent-notifications'), 'check-phone-build.mjs looks for this text');
  sim('uninstall', device, id); sim('install', device, app); sim('privacy', device, 'grant', 'location', id);
  data = join(sim('get_app_container', device, id, 'data'), 'Documents/rides');
  const said = () => { try { return readFileSync(join(data, 'log.txt'), 'utf8'); } catch { return ''; } };
  sim('launch', device, id, 'silent');
  for (let i = 0; i < 150 && !said().includes('started '); i++) await wait(1000);
  await wait(5000);
  const early = await read();
  // The alarm is moved on once a minute, so the test goes past the first minute.
  await wait(65_000);
  const late = await read();
  writeFileSync(join(data, 'end'), '');
  for (let i = 0; i < 20 && !said().includes('\nstopped '); i++) await wait(1000);
  const end = await read();
  console.log(said(), [early, late, end].map((r) => ({ seconds: r.durationUs / 1e6, fixes: r.streams.gps.samples, stopped: r.stopped })));
  const [, times, asked] = said().match(/^asked (\d+) times, ([\d.]+) s$/m) ?? [], [, waited] = said().match(/^status none, ([\d.]+) s$/m) ?? [];
  assert.equal(times, '1', 'the person was asked');
  assert.ok(asked >= 2 && asked < 10, `the question ended after ${asked} s`);
  assert.ok(waited >= 3 && waited < 10, `the check ended after ${waited} s`);
  assert.ok(late.durationUs > early.durationUs + 55e6 && late.streams.gps.samples > early.streams.gps.samples + 40, 'it kept writing');
  assert.ok(late.streams.gps.longestS < 10, 'without a gap');
  assert.match(said(), /\nstopped none, /);
  assert.equal(end.stopped, true); assert.equal(end.missingChunks, 0);
  assert.ok(!readdirSync(data).includes('active.json'));
  console.log('PASS: iOS never answered about notifications, and it asked, checked, recorded and stopped all the same');
 }
} finally {
 sim('shutdown', device); sim('delete', device); rmSync(folder, { recursive: true, force: true });
}
