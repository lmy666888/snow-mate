import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { iosTarget, iosTargetProblems } from './ios-target.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PODFILE = "platform :ios, podfile_properties['ios.deploymentTarget'] || '16.4'\n";
function project(t, { app = ['17.0', '17.0'], pods = ['15.1', '16.4'], podfile = '17.0', text = PODFILE } = {}) {
 const folder = mkdtempSync(join(tmpdir(), 'snowmate-ios-'));
 t.after(() => rmSync(folder, { recursive: true, force: true }));
 const put = (name, body) => { const file = join(folder, name); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, body); };
 const settings = (all) => all.map((v) => `\t\t\t\tIPHONEOS_DEPLOYMENT_TARGET = ${v};\n`).join('');
 put('app.json', JSON.stringify({ expo: { ios: { deploymentTarget: '17.0' } } }));
 put('ios/Snowmate.xcodeproj/project.pbxproj', settings(app));
 put('ios/Pods/Pods.xcodeproj/project.pbxproj', settings(pods));
 put('ios/Podfile', text);
 put('ios/Podfile.properties.json', JSON.stringify(podfile ? { 'ios.deploymentTarget': podfile } : {}));
 return folder;
}
test('the app asks for iOS 17.0, and its own module agrees', () => {
 assert.equal(iosTarget(join(root, 'apps/mobile')), '17.0');
 const folder = join(root, 'apps/mobile/modules/ride-recorder/ios'), spec = readdirSync(folder).find((f) => f.endsWith('.podspec'));
 assert.match(readFileSync(join(folder, spec), 'utf8'), /:ios => '17\.0'/);
});
test('Expo writes the version into the app and the Podfile', () => {
 const config = JSON.parse(execFileSync('pnpm', ['exec', 'expo', 'config', '--json', '--type', 'introspect'], { cwd: join(root, 'apps/mobile'), encoding: 'utf8', maxBuffer: 1e8 }));
 const { podfileProperties } = config._internal.modResults.ios;
 assert.equal(podfileProperties['ios.deploymentTarget'], '17.0');
});
test('one version everywhere is fine, also after Xcode raised the dependencies', (t) => {
 assert.deepEqual(iosTargetProblems(project(t)), []);
 assert.deepEqual(iosTargetProblems(project(t, { pods: ['17.0', '"$(RECOMMENDED_IPHONEOS_DEPLOYMENT_TARGET)"'] })), []);
});
test('any other version is refused', (t) => {
 for (const [change, reason] of [
  [{ app: ['16.4', '16.4'] }, /App 工程的最低版本是 16\.4/],
  [{ app: ['17.0', '16.4'] }, /App 工程的最低版本是 16\.4/],
  [{ app: [] }, /没有写最低版本/],
  [{ podfile: null }, /Podfile 的最低版本是 默认值/],
  [{ podfile: '16.4' }, /Podfile 的最低版本是 16\.4/],
  [{ text: "platform :ios, '16.4'\n" }, /Podfile 没有使用/],
  [{ pods: ['15.1', '18.0'] }, /依赖需要 iOS 18\.0/],
 ]) assert.match(iosTargetProblems(project(t, change)).join('\n'), reason);
 const { status, stderr } = spawnSync(process.execPath, [join(root, 'scripts/ios-target.mjs'), project(t, { app: ['16.4'] })], { encoding: 'utf8' });
 assert.equal(status, 1); assert.match(stderr, /16\.4/);
});
