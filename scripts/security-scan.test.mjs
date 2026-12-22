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
 ['docs/ride.json', '{"schema": "snowmate.ride"}', 'ride labels'],
 ['docs/training.jsonl', '{"schema":"snowmate.training"}', 'ride labels'],
 ['LOG00001.json', '{"origin": "real_unverified"}', 'measured session'],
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
test('git ignores the private folder and recordings, not the fixtures', () => {
 const ignored = (file) => spawnSync('git', ['check-ignore', '-q', '--no-index', file], { cwd: root }).status === 0;
 for (const file of ['data/a.json', 'LOG00001.SMB', 'docs/ride.MOV', 'ride.mp4']) assert.ok(ignored(file), file);
 for (const file of ['tools/motion-log/tests/fixtures/new.smb', 'apps/mobile/src/data/a.ts']) assert.ok(!ignored(file), file);
});
