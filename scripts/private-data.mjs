// Rejects ride data in this public repository. Content is checked as well as
// the name, so a renamed recording is still caught.
import { createHash } from 'node:crypto';

const SMB_FIXTURE = /^tools\/motion-log\/tests\/fixtures\/[a-z-]+\.smb$/;
// Generated test clips, pinned by hash so that no other video can replace them.
const videoFixtures = new Map([
 ['apps/hardware-lab/tests/fixtures/synthetic-ride.webm', '17cc01b13a4996fde6b8f5a17fb23d9d84d5b415863037f44f5ad7928ec35f47'],
]);
const VIDEO = /\.(mp4|mov|m4v|webm|mkv|avi|3gp|mts|insv|hevc)$/i;
// Signed consent forms and photos of riders arrive as these.
const DOCUMENT = /\.(pdf|docx?|docm|dotx?|xlsx?|xlsm|pptx?|pptm|od[tsp]|rtf|pages|numbers|zip|7z|rar|tar|t?gz|tgz|bz2|xz|zst)$/i;
const IMAGE = /\.(png|jpe?g|jfif|gif|webp|bmp|tiff?|heic|heif|avif|svg|ico|psd|dng|cr[23]|nef|arw|jp2|jxl)$/i;
// The image folders of this repository, each with the one type it holds.
const imageFolders = [
 [/^apps\/mobile\/assets\/images\/[^/]+\.jpg$/, 'jpg'],
 [/^docs\/design\/review\/(day1|m1\.1|m1\.1-release)\/[^/]+\.png$/, 'png'],
 [/^docs\/hardware-lab\/[^/]+\.png$/, 'png'],
];
const documentHeaders = ['d0cf11e0a1b11ae1', '504b0304', '504b0506', '504b0708', '1f8b08', '377abcaf271c', '526172211a07', 'fd377a585a00', '28b52ffd'];
const HEIF = /^ftyp(hei[cxms]|hev[cxms]|mif1|msf1|avi[fs])$/;


function isVideo(data) {
 return data.subarray(4, 8).toString('latin1') === 'ftyp' || data.subarray(0, 4).toString('hex') === '1a45dfa3';
}
function isDocument(data) {
 const hex = data.subarray(0, 8).toString('hex'), start = data.subarray(0, 64).toString('latin1');
 return documentHeaders.some((h) => hex.startsWith(h)) || /^(\xef\xbb\xbf)?\s*(%PDF-|\{\\rtf)/.test(start) || /^BZh[1-9]1AY&SY/.test(start) || data.subarray(257, 262).toString('latin1') === 'ustar';
}
/** The type found in the content, or null. */
function imageType(data) {
 const hex = data.subarray(0, 8).toString('hex'), start = data.subarray(0, 12).toString('latin1');
 if (hex === '89504e470d0a1a0a') return 'png';
 if (hex.startsWith('ffd8ff')) return 'jpg';
 if (HEIF.test(start.slice(4)) || /^GIF8|^8BPS|^RIFF[^]{4}WEBP/.test(start) || /^(49492a00|4d4d002a)/.test(hex)) return 'other';
 if (start.startsWith('BM') && data.length >= 6 && data.readUInt32LE(2) === data.length) return 'other';
 return /^\s*(<\?xml[^>]*>\s*)?<svg[\s>/]/.test(data.subarray(0, 512).toString('utf8')) ? 'other' : null;
}
// Signing files, and what Xcode builds with them.
const SIGNING = /\.(cer|p8|p12|mobileprovision|provisionprofile|ipa)$|\.(xcarchive|xcodeproj|xcworkspace)\//i;
const PROFILE = /<key>Developer(Certificates)<\/key>/;
const TEAM = /DEVELOPMENT_TEAM\s*=\s*"?[A-Z0-9]{10}\b|(appleTeamId|teamID|SNOWMATE_TEAM_ID|DEVELOPMENT_TEAM)["']?\s*[:=]\s*["']?[A-Z0-9]{10}\b|<key>(teamID|TeamIdentifier|com\.apple\.developer\.team-identifier)<\/key>/;
// What names one particular iPhone, as Xcode, Finder and their logs write it.
const DEVICE = [
 /(?<![0-9A-Fa-f-])[0-9A-F]{8}-[0-9A-F]{16}(?![0-9A-Fa-f-])/,
 /udid\b[^\n]{0,20}?(?<![0-9a-f])[0-9a-f]{40}(?![0-9a-f])/i,
 /([Ss]erial ?([Nn]umber|[Nn]o\.?)?|SERIAL|序列号)["']?\s*[:=：]\s*["']?(?=[A-Z]*[0-9])[A-Z0-9]{10,12}\b/,
 // The names iOS gives by itself: the owner's name and the model.
 /\b[A-Z][a-z]+['’]s iPhone\b|[\p{Script=Han}A-Za-z0-9]{0,8}[^你我他她它\s\p{P}]的iPhone/u,
];
/** A recorded chunk, wherever it is: also in a cut or joined file. */
function isPhoneRecording(data) {
 for (let at = data.indexOf('SNWR'); at >= 0; at = data.indexOf('SNWR', at + 1))
  if (data[at + 4] === 1 && data[at + 5] >= 1 && data[at + 5] <= 7 && data[at + 6] === 0 && data[at + 7] === 0) return true;
 return false;
}
export function privateDataProblem(path, data) {
 if (/^data\//i.test(path)) return 'private ride data directory';
 // No exception for generated ones: tests make them while they run.
 if (/\.snowride$/i.test(path) || isPhoneRecording(data)) return 'phone recording';
 if (/\.(gpx|fit|tcx|kml|kmz)$/i.test(path) || /<(gpx|kml|TrainingCenterDatabase)[\s>]/.test(data.subarray(0, 1024).toString('latin1'))) return 'track';
 if (/(^|\/)ride-\d{8}-\d{6}\./.test(path)) return 'phone recording';
 if (SIGNING.test(path) || PROFILE.test(data.toString('latin1'))) return 'signing file';
 if (!data.includes(0) && TEAM.test(data.toString('utf8'))) return 'Apple team';
 if (!data.includes(0) && DEVICE.some((d) => d.test(data.toString('utf8')))) return 'device identity';
 if (/\.smb$/i.test(path) || data.subarray(0, 4).toString('latin1') === 'SMB1') {
  // Byte 41 of a log is its source: 1 means generated on a PC.
  return SMB_FIXTURE.test(path) && data[41] === 1 ? null : 'sensor recording';
 }
 if (DOCUMENT.test(path) || isDocument(data)) return 'document or archive';
 const type = imageType(data);
 if (IMAGE.test(path) || type) {
  return imageFolders.some(([folder, expected]) => folder.test(path) && type === expected) ? null : 'image';
 }
 if (VIDEO.test(path) || isVideo(data)) {
  return videoFixtures.get(path) === createHash('sha256').update(data).digest('hex') ? null : 'video';
 }
 const start = data.subarray(0, 64).toString('latin1');
 if (start.startsWith('<!-- snowmate.ml_report -->') || /^tree\r?\nversion=v\d/.test(start)) return 'model or evaluation report';
 if (/\.(json|jsonl|ndjson|csv|txt)$/i.test(path)) {
  const text = data.toString('utf8');
  if (/"schema"\s*:\s*"snowmate\.(ride|training)"/.test(text)) return 'ride labels';
  if (/"schema"\s*:\s*"snowmate\.ml_report"/.test(text)) return 'model or evaluation report';
  if (/"origin"\s*:\s*"real_/.test(text) || /(^|,)real_(un)?verified(,|\r?$)/m.test(text)) return 'measured session';
 }
 return null;
}
