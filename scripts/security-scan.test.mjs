import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const fixture = fs.readFileSync(path.join(root, 'tools/motion-log/tests/fixtures/normal.smb'));
const real = Buffer.from(fixture); real[41] = 0;
const video = Buffer.from('\0\0\0\x18ftypqt  ', 'latin1');

// The first bytes of a phone recording: a start chunk.
const phone = Buffer.concat([Buffer.from('SNWR'), Buffer.from([1, 1, 0, 0]), Buffer.alloc(12), Buffer.from('{}')]);
// Put together here, so that this file does not look like a leak itself.
const team = 'ABCDE' + '12345';

function repo(t) {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snowmate-scan-'));
 t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
 const git = (...args) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, stdio: 'pipe' });
 const write = (file, data) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), data); };
 git('init', '-q'); write('README.md', 'test\n'); git('add', '-A'); git('commit', '-qm', 'first');
 const scan = () => spawnSync('node', [path.join(root, 'scripts/security-scan.mjs')], { cwd: dir, encoding: 'utf8' });
 return { git, write, scan };
}
const rejected = [
 ['data/rides/R001.json', '{}', 'private ride data directory'],
 ['LOG00001.SMB', real, 'sensor recording'],
 ['docs/fake-synthetic.smb', fixture, 'sensor recording'],
 ['tools/motion-log/tests/fixtures/real.smb', real, 'sensor recording'],
 ['notes/renamed.bin', real, 'sensor recording'],
 ['docs/ride.MOV', video, 'video'],
 ['docs/renamed.dat', video, 'video'],
 ['apps/hardware-lab/tests/fixtures/synthetic-ride.webm', video, 'video'],
 ['docs/report.md', '<!-- snowmate.ml_report -->\n# x', 'model or evaluation report'],
 ['ml/model.txt', 'tree\nversion=v4\n', 'model or evaluation report'],
 ['ml/run.json', '{"schema": "snowmate.ml_report"}', 'model or evaluation report'],
 ['docs/ride.json', '{"schema": "snowmate.ride"}', 'ride labels'],
 ['docs/training.jsonl', '{"schema":"snowmate.training"}', 'ride labels'],
 ['LOG00001.json', '{"origin": "real_unverified"}', 'measured session'],
 ['ride-20270105-093000.snowride', phone, 'phone recording'],
 ['docs/renamed-recording.bin', phone, 'phone recording'],
 ['docs/cut-recording.bin', Buffer.concat([Buffer.alloc(100, 7), phone]), 'phone recording'],
 ['packages/ride-recording/tests/generated.SnowRide', phone, 'phone recording'],
 ['notes/ride-20270105-093000.day.json', '{}', 'phone recording'],
 ['docs/day.gpx', '<gpx></gpx>', 'track'],
 ['docs/track.xml', '<?xml version="1.0"?>\n<gpx version="1.1">', 'track'],
 ['certs/dev.cer', 'x', 'signing file'],
 ['certs/key.p8', 'x', 'signing file'],
 ['out/Snowmate.ipa', 'x', 'signing file'],
 ['notes/profile.txt', '<plist><key>Developer' + 'Certificates</key></plist>', 'signing file'],
 ['ios/Snowmate.xcodeproj/project.pbxproj', 'x', 'signing file'],
 ['notes/project.txt', `DEVELOPMENT_TEAM = ${team};`, 'Apple team'],
 ['app.json', `{"appleTeamId": "${team}"}`, 'Apple team'],
 ['notes/env.sh', `export SNOWMATE_TEAM_ID=${team}`, 'Apple team'],
];
test('ride data is rejected by place, name and content', (t) => {
 const { write, scan } = repo(t);
 assert.equal(scan().status, 0);
 for (const [file, data] of rejected) write(file, data);
 const result = scan();
 assert.equal(result.status, 1);
 for (const [file, , reason] of rejected) assert.ok(result.stderr.includes(`${file}: ${reason} must not be committed`), `${file}\n${result.stderr}`);
});
test('synthetic fixtures are allowed', (t) => {
 const { write, scan } = repo(t);
 write('tools/motion-log/tests/fixtures/normal.smb', fixture);
 const clip = 'apps/hardware-lab/tests/fixtures/synthetic-ride.webm';
 write(clip, fs.readFileSync(path.join(root, clip)));
 write('docs/session.json', '{"origin": "synthetic"}');
 const result = scan();
 assert.equal(result.status, 0, result.stderr);
});
test('a deleted recording is still found in the history', (t) => {
 const { git, write, scan } = repo(t);
 write('LOG00001.SMB', real); git('add', '-A'); git('commit', '-qm', 'add');
 git('rm', '-q', 'LOG00001.SMB'); git('commit', '-qm', 'remove');
 const result = scan();
 assert.equal(result.status, 1);
 assert.match(result.stderr, /history [a-f0-9]{7}:LOG00001\.SMB: sensor recording/);
});
test('deleted files with non-ASCII or quoted names are found in the history', (t) => {
 const { git, write, scan } = repo(t);
 const files = { 'data/滑手.json': '{}', 'notes/滑手一号.json': '{"schema": "snowmate.ride"}', 'notes/say "hi".SMB': real, 'notes/tab\tname.mov': video };
 for (const [file, data] of Object.entries(files)) write(file, data);
 git('add', '-A'); git('commit', '-qm', 'add'); git('rm', '-qr', 'data', 'notes'); git('commit', '-qm', 'remove');
 const result = scan();
 assert.equal(result.status, 1);
 for (const file of Object.keys(files)) assert.ok(new RegExp(`^history [a-f0-9]{7}:${file}: .* must not be committed$`, 'm').test(result.stderr), `${file}\n${result.stderr}`);
});
const png = Buffer.from('89504e470d0a1a0a0000000d', 'hex'), jpeg = Buffer.from('ffd8ffe000104a464946', 'hex');
const heic = Buffer.from('\0\0\0\x18ftypheic', 'latin1'), zip = Buffer.from('504b030414000000', 'hex');
const documents = [
 ['docs/consent.pdf', 'x', 'document or archive'], ['docs/consent.DOCX', 'x', 'document or archive'], ['docs/riders.xlsx', 'x', 'document or archive'], ['backup.tar.gz', 'x', 'document or archive'],
 ['docs/scan.bin', '%PDF-1.7\n', 'document or archive'], ['docs/renamed.md', zip, 'document or archive'], ['docs/old.dat', Buffer.from('d0cf11e0a1b11ae1', 'hex'), 'document or archive'], ['docs/a.dat', Buffer.from('1f8b0800', 'hex'), 'document or archive'],
 ['docs/consent.jpg', jpeg, 'image'], ['IMG_0001.HEIC', heic, 'image'], ['docs/renamed.txt', png, 'image'], ['docs/live.dat', heic, 'image'], ['docs/drawing.svg', '<svg/>', 'image'],
 // A phone photo is still refused next to the committed screenshots.
 ['docs/hardware-lab/consent.jpg', jpeg, 'image'], ['docs/hardware-lab/fake.png', jpeg, 'image'], ['docs/design/review/m1.1/scan.png', '%PDF-1.7', 'document or archive'],
 ['docs/design/review/m1.1/sub/a.png', png, 'image'], ['apps/mobile/assets/images/a.png', png, 'image'],
];
test('documents, archives and photos are rejected by name and content', (t) => {
 const { write, scan } = repo(t);
 for (const [file, data] of documents) write(file, data);
 const result = scan();
 assert.equal(result.status, 1);
 for (const [file, , reason] of documents) assert.ok(result.stderr.includes(`${file}: ${reason} must not be committed`), `${file}\n${result.stderr}`);
});
test('images stay allowed in the existing image folders', (t) => {
 const { write, scan } = repo(t);
 for (const dir of ['docs/design/review/day1', 'docs/design/review/m1.1', 'docs/design/review/m1.1-release', 'docs/hardware-lab']) write(`${dir}/new.png`, png);
 write('apps/mobile/assets/images/new.jpg', jpeg);
 write('docs/notes.md', 'A signed form is a %PDF- file or an <svg> image.\n');
 const result = scan();
 assert.equal(result.status, 0, result.stderr);
});
test('the pre-push hook stops a push with private data', (t) => {
 const { git, write } = repo(t);
 for (const file of ['.githooks/pre-push', 'scripts/security-scan.mjs', 'scripts/private-data.mjs']) write(file, fs.readFileSync(path.join(root, file)));
 git('update-index', '--add', '--chmod=+x', '.githooks/pre-push'); git('add', 'scripts'); git('commit', '-qm', 'hook'); git('checkout', '-q', '--', '.');
 git('init', '-q', '--bare', 'remote.git'); write('.gitignore', 'remote.git\n'); git('add', '.gitignore'); git('commit', '-qm', 'ignore');
 const push = () => git('-c', 'core.hooksPath=.githooks', 'push', '-q', 'remote.git', 'HEAD:refs/heads/main');
 push();
 const before = git('ls-remote', 'remote.git').toString();
 write('notes/滑手.pdf', '%PDF-1.7'); git('add', '-A'); git('commit', '-qm', 'private');
 assert.throws(push, /document or archive must not be committed/);
 assert.equal(git('ls-remote', 'remote.git').toString(), before);
});
test('git ignores the private folder and recordings, not the fixtures', () => {
 const ignored = (file) => spawnSync('git', ['check-ignore', '-q', '--no-index', file], { cwd: root }).status === 0;
 for (const file of ['data/a.json', 'LOG00001.SMB', 'docs/ride.MOV', 'ride.mp4']) assert.ok(ignored(file), file);
 for (const file of ['tools/motion-log/tests/fixtures/new.smb', 'apps/mobile/src/data/a.ts']) assert.ok(!ignored(file), file);
});
test('git ignores what the phone and Xcode make', () => {
 const ignored = (file) => spawnSync('git', ['check-ignore', '-q', '--no-index', file], { cwd: root }).status === 0;
 for (const file of ['ride-20270105-093000.snowride', 'docs/a.SNOWRIDE', 'ride-20270105-093000.day.json', 'docs/day.gpx', 'apps/mobile/ios/Snowmate.xcodeproj/project.pbxproj', 'x/dev.cer', 'x/key.p8', 'x.ipa', 'x.mobileprovision', '.local/phone.json'])
  assert.ok(ignored(file), file);
 assert.ok(!ignored('apps/mobile/modules/ride-recorder/ios/RideRecorder.swift'), 'the recorder itself is committed');
});
test('names and numbers of one iPhone are rejected, models and general words are not', (t) => {
 const { write, scan } = repo(t);
 // Put together here, so that this file does not look like a leak itself.
 const files = {
  'docs/a.md': `id ${'0000' + '8120'}-${'001A2B3C'.repeat(2)}`, 'docs/b.txt': `UDID: ${'0a1b2c3d4e'.repeat(4)}`,
  'docs/c.md': `Serial Number${': '}F2LX${'1234'}ABCD`, 'docs/d.md': `序列号${'：'}F2LX${'1234'}ABCD`,
  'docs/e.log.md': `Installing on Mina${"'s"} iPhone`, 'docs/f.md': `安装到小雪${'的'}iPhone`,
 };
 for (const [file, text] of Object.entries(files)) write(file, text);
 const result = scan();
 assert.equal(result.status, 1);
 for (const file of Object.keys(files)) assert.ok(result.stderr.includes(`${file}: device identity must not be committed`), `${file}\n${result.stderr}`);
 for (const file of Object.keys(files)) assert.ok(!result.stderr.includes(files[file]), 'the report does not repeat it');
 const other = repo(t);
 other.write('docs/ok.md', '你的iPhone 是 iPhone15,3。Serial: experimental. Commit 41ea242b0c. The phone\'s iPhone app. 7c9e6679-7425-40de-944b-e07fc1f90ae7\n');
 const clean = other.scan();
 assert.equal(clean.status, 0, clean.stderr);
});
