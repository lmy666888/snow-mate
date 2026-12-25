// Prepares the iPhone app for Xcode: a Release build that needs neither this Mac
// nor Wi-Fi afterwards. `--ci` skips the questions about this computer.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iosTarget, iosTargetProblems } from './ios-target.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), app = join(root, 'apps/mobile'), ios = join(app, 'ios');
const ci = process.argv.includes('--ci');
const say = (text) => console.log(`\n${text}`);
const stop = (text) => { console.error(`\n✗ ${text}\n`); process.exit(1); };
const output = (...command) => { try { return execFileSync(command[0], command.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
// A free Apple account signs for 7 days from the day the profile was made, not from the install.
const list = (folder) => existsSync(folder) ? readdirSync(folder).map((f) => join(folder, f)) : [];
const field = (profile, key) => { try { return execFileSync('plutil', ['-extract', key, 'raw', '-'], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], input: execFileSync('security', ['cms', '-D', '-i', profile], { stdio: ['ignore', 'pipe', 'ignore'] }) }).trim(); } catch { return ''; } };
if (process.argv.includes('--expires')) {
 const profiles = list(join(homedir(), 'Library/Developer/Xcode/DerivedData')).filter((f) => basename(f).startsWith('Snowmate-'))
  .map((f) => join(f, 'Build/Products/Release-iphoneos/Snowmate.app/embedded.mobileprovision')).filter(existsSync).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
 const end = profiles[0] && new Date(field(profiles[0], 'ExpirationDate'));
 if (!end || Number.isNaN(end.getTime())) stop('没有找到装过的 App。请先完成安装，再运行一次。');
 say(`最近一次安装的 App 可以用到 ${end.toLocaleString('zh-CN', { dateStyle: 'long', timeStyle: 'short' })}。滑雪那天必须早于这个时间。`);
 process.exit(0);
}
if (process.platform !== 'darwin') stop('只能在 Mac 上安装到 iPhone。');
if (!output('xcodebuild', '-version')) stop(existsSync('/Applications/Xcode.app')
 ? '还没有选用 Xcode。请先打开一次 Xcode 并等它装完组件，再运行：\n  sudo xcode-select -s /Applications/Xcode.app'
 : '还没有安装 Xcode。请按 docs/engineering/PHONE_INSTALL.md 的第 1 步安装。');
if (!output('xcodebuild', '-showsdks').includes('iphoneos')) stop('Xcode 缺少 iOS 组件。打开 Xcode → Settings → Components，安装 iOS，再重试。');
if (!output('pod', '--version')) stop('还没有安装 CocoaPods。请运行：\n  brew install cocoapods');

// What this computer chose stays in .local, which Git ignores.
const memory = join(root, '.local/phone.json');
const saved = existsSync(memory) ? JSON.parse(readFileSync(memory, 'utf8')) : {};
const project = () => existsSync(ios) && readdirSync(ios).find((f) => f.endsWith('.xcodeproj'));
// Xcode writes the chosen team and name into the generated project, which is made anew each time.
const chosen = project() && existsSync(join(ios, project(), 'project.pbxproj')) ? readFileSync(join(ios, project(), 'project.pbxproj'), 'utf8') : '';
const team = chosen.match(/DEVELOPMENT_TEAM = "?([A-Z0-9]{10})"?;/)?.[1];
const named = chosen.match(/PRODUCT_BUNDLE_IDENTIFIER = "?([A-Za-z0-9.-]+)"?;/)?.[1];
const bundle = process.env.SNOWMATE_BUNDLE_ID || (named !== 'com.snowmate.app' && named) || saved.bundle;
if (bundle && !/^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)+$/.test(bundle)) stop('SNOWMATE_BUNDLE_ID 只能包含字母、数字、连字符和点，例如 com.xiaoxue.snowmate');
const choice = { ...(bundle && { bundle }), ...((team || saved.team) && { team: process.env.SNOWMATE_TEAM_ID || team || saved.team }) };
if (!ci) { mkdirSync(join(root, '.local'), { recursive: true }); writeFileSync(memory, JSON.stringify(choice)); }

if (!ci) {
 // Xcode would use an older profile until its last hour. Set aside, it makes a new one.
 const aside = join(root, '.local/old-profiles');
 for (const folder of ['Library/Developer/Xcode/UserData/Provisioning Profiles', 'Library/MobileDevice/Provisioning Profiles'])
  for (const file of list(join(homedir(), folder)).filter((f) => f.endsWith('.mobileprovision') && field(f, 'Entitlements.application-identifier').endsWith(`.${choice.bundle ?? 'com.snowmate.app'}`))) {
   mkdirSync(aside, { recursive: true }); renameSync(file, join(aside, basename(file)));
  }
}
const env = { ...process.env, LANG: 'en_US.UTF-8', CI: '1',
 // The test server of this Mac does not exist on the mountain, so the app must not look for it.
 EXPO_NO_DOTENV: '1', EXPO_PUBLIC_SUPABASE_URL: '', EXPO_PUBLIC_SUPABASE_KEY: '', EXPO_NO_TELEMETRY: '1',
 ...(choice.bundle && { SNOWMATE_BUNDLE_ID: choice.bundle }), ...(choice.team && { SNOWMATE_TEAM_ID: choice.team }) };
const run = (cwd, command, ...args) => { const { status } = spawnSync(command, args, { cwd, env, stdio: 'inherit' }); if (status) stop(`这一步失败了：${command} ${args.join(' ')}`); };
say('1/3 生成 iPhone 工程');
run(root, process.execPath, 'scripts/build-metadata.mjs');
run(app, 'pnpm', 'exec', 'expo', 'prebuild', '--platform', 'ios', '--clean', '--no-install');
// Xcode starts scripts without the settings of the terminal.
writeFileSync(join(ios, '.xcode.env.local'), ['NODE_BINARY', 'EXPO_NO_DOTENV', 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_KEY', 'EXPO_NO_TELEMETRY', 'SNOWMATE_BUNDLE_ID']
 .flatMap((k) => { const v = k === 'NODE_BINARY' ? process.execPath : env[k]; return v === undefined ? [] : [`export ${k}="${v}"`]; }).join('\n') + '\n');
// The Run button builds Debug by default, which only opens next to this Mac.
const name = project().replace('.xcodeproj', ''), scheme = join(ios, project(), `xcshareddata/xcschemes/${name}.xcscheme`);
const before = readFileSync(scheme, 'utf8'), after = before.replace(/(<LaunchAction\s+buildConfiguration = )"Debug"/, '$1"Release"');
if (before === after) stop('没有能把运行方式改成 Release，请不要继续安装。');
writeFileSync(scheme, after);
// Expo sets the version of the app itself. The defaults of the project follow, so that only one number is left.
const settings = join(ios, project(), 'project.pbxproj');
writeFileSync(settings, readFileSync(settings, 'utf8').replace(/(IPHONEOS_DEPLOYMENT_TARGET = )[^;]+;/g, `$1${iosTarget(app)};`));
say('2/3 安装 iOS 依赖（第一次要几分钟）');
run(ios, 'pod', 'install');
const problems = iosTargetProblems(app);
if (problems.length) stop(`最低 iOS 版本不一致，请不要继续安装：\n  ${problems.join('\n  ')}`);
say(`3/3 完成：${choice.bundle ?? 'com.snowmate.app'}，Release，最低 iOS ${iosTarget(app)}`);
if (!ci) {
 run(root, 'open', join(ios, `${name}.xcworkspace`));
 say(`Xcode 正在打开。${choice.team ? '选择你的 iPhone，再按左上角的 ▶。' : '接着看 docs/engineering/PHONE_INSTALL.md 的第 5 步，选择你的 Team。'}`);
}
