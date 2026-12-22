// Rejects ride data in this public repository. Content is checked as well as
// the name, so a renamed recording is still caught.
import { createHash } from 'node:crypto';

const SMB_FIXTURE = /^tools\/motion-log\/tests\/fixtures\/[a-z-]+\.smb$/;
// Generated test clips, pinned by hash so that no other video can replace them.
const videoFixtures = new Map([
 ['apps/hardware-lab/tests/fixtures/synthetic-ride.webm', '17cc01b13a4996fde6b8f5a17fb23d9d84d5b415863037f44f5ad7928ec35f47'],
]);
const VIDEO = /\.(mp4|mov|m4v|webm|mkv|avi|3gp|mts|insv|heic|hevc)$/i;

function isVideo(data) {
 return data.subarray(4, 8).toString('latin1') === 'ftyp' || data.subarray(0, 4).toString('hex') === '1a45dfa3';
}
export function privateDataProblem(path, data) {
 if (/^data\//i.test(path)) return 'private ride data directory';
 if (/\.smb$/i.test(path) || data.subarray(0, 4).toString('latin1') === 'SMB1') {
  // Byte 41 of a log is its source: 1 means generated on a PC.
  return SMB_FIXTURE.test(path) && data[41] === 1 ? null : 'sensor recording';
 }
 if (VIDEO.test(path) || isVideo(data)) {
  return videoFixtures.get(path) === createHash('sha256').update(data).digest('hex') ? null : 'video';
 }
 if (/\.(json|jsonl|ndjson|csv|txt)$/i.test(path)) {
  const text = data.toString('utf8');
  if (/"schema"\s*:\s*"snowmate\.(ride|training)"/.test(text)) return 'ride labels';
  if (/"origin"\s*:\s*"real_/.test(text) || /(^|,)real_(un)?verified(,|\r?$)/m.test(text)) return 'measured session';
 }
 return null;
}
