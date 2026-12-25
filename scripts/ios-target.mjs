// The lowest iOS version, in one place: expo.ios.deploymentTarget in apps/mobile/app.json.
// Checks that the generated project really uses it. A module that needs a newer iOS
// than the app stops the build, but only in some setups, see PHONE_INSTALL.md.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const number = (v) => v.split('.').reduce((n, part, i) => n + Number(part) / 1000 ** i, 0);
export const iosTarget = (app) => JSON.parse(readFileSync(join(app, 'app.json'), 'utf8')).expo.ios.deploymentTarget;
/** Every build configuration of the project, with the object that owns it. */
const targets = (file) => [...readFileSync(file, 'utf8').matchAll(/IPHONEOS_DEPLOYMENT_TARGET = "?([^";]+)"?;/g)].map((m) => m[1]);
/** What is wrong, in words. Empty when all is well. */
export function iosTargetProblems(app) {
 const wanted = iosTarget(app), ios = join(app, 'ios'), problems = [];
 if (!/^\d+\.\d+$/.test(wanted ?? '')) return ['app.json 没有写 ios.deploymentTarget'];
 const read = (name) => { const file = join(ios, name); if (!existsSync(file)) problems.push(`缺少 ${name}`); return existsSync(file) ? file : null; };
 const project = read('Snowmate.xcodeproj/project.pbxproj'), pods = read('Pods/Pods.xcodeproj/project.pbxproj');
 const properties = read('Podfile.properties.json'), podfile = read('Podfile');
 if (project) {
  const found = targets(project);
  if (!found.length) problems.push('App 工程没有写最低版本');
  for (const v of new Set(found)) if (v !== wanted) problems.push(`App 工程的最低版本是 ${v}，应为 ${wanted}`);
 }
 if (properties && podfile) {
  const v = JSON.parse(readFileSync(properties, 'utf8'))['ios.deploymentTarget'];
  if (v !== wanted) problems.push(`Podfile 的最低版本是 ${v ?? '默认值'}，应为 ${wanted}`);
  if (!/^platform :ios, podfile_properties\['ios\.deploymentTarget'\]/m.test(readFileSync(podfile, 'utf8'))) problems.push('Podfile 没有使用这个最低版本');
 }
 // Older is fine for a dependency, newer is not.
 if (pods) for (const v of new Set(targets(pods))) if (/^[\d.]+$/.test(v) && number(v) > number(wanted)) problems.push(`有依赖需要 iOS ${v}，比 App 的 ${wanted} 新`);
 return problems;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
 const problems = iosTargetProblems(process.argv[2] ?? 'apps/mobile');
 for (const p of problems) console.error(`✗ ${p}`);
 if (!problems.length) console.log('✓ 最低版本一致');
 process.exitCode = problems.length ? 1 : 0;
}
