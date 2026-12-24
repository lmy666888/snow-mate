// Prepares the iPhone app for Xcode: a Release build that needs neither this Mac
// nor Wi-Fi afterwards. `--ci` skips the questions about this computer.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), app = join(root, 'apps/mobile'), ios = join(app, 'ios');
const ci = process.argv.includes('--ci');
const say = (text) => console.log(`\n${text}`);
const stop = (text) => { console.error(`\n✗ ${text}\n`); process.exit(1); };
const output = (...command) => { try { return execFileSync(command[0], command.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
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
// Xcode writes the chosen team into the generated project, which is made anew each time.
const team = project() && readFileSync(join(ios, project(), 'project.pbxproj'), 'utf8').match(/DEVELOPMENT_TEAM = "?([A-Z0-9]{10})"?;/)?.[1];
const bundle = process.env.SNOWMATE_BUNDLE_ID || saved.bundle;
if (bundle && !/^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)+$/.test(bundle)) stop('SNOWMATE_BUNDLE_ID 只能包含字母、数字、连字符和点，例如 com.xiaoxue.snowmate');
const choice = { ...(bundle && { bundle }), ...((team || saved.team) && { team: process.env.SNOWMATE_TEAM_ID || team || saved.team }) };
if (!ci) { mkdirSync(join(root, '.local'), { recursive: true }); writeFileSync(memory, JSON.stringify(choice)); }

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
say('2/3 安装 iOS 依赖（第一次要几分钟）');
run(ios, 'pod', 'install');
say(`3/3 完成：${choice.bundle ?? 'com.snowmate.app'}，Release`);
if (!ci) {
 run(root, 'open', join(ios, `${name}.xcworkspace`));
 say(`Xcode 正在打开。${choice.team ? '选择你的 iPhone，再按左上角的 ▶。' : '接着看 docs/engineering/PHONE_INSTALL.md 的第 5 步，选择你的 Team。'}`);
}
