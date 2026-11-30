// Packages the built debug APK for internal distribution (e.g. a local app store).
//   npm run android:dist      (builds first, then runs this)
// Output: dist/android/tiny-trucks-<version>-debug.apk + .sha256, metadata.json and icon-512.png
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const apk = path.join(root, 'android/app/build/outputs/apk/debug/app-debug.apk');
const outDir = path.join(root, 'dist', 'android');
if (!fs.existsSync(apk)) { console.error('No APK found — run `npm run android:build` first.'); process.exit(1); }

// Read the real identity straight from the APK (aapt from the Android SDK build-tools)
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(require('os').homedir(), 'Android/Sdk');
const bt = path.join(sdk, 'build-tools');
const aapt = fs.readdirSync(bt).sort().reverse().map((v) => path.join(bt, v, 'aapt')).find((p) => fs.existsSync(p));
const badging = execFileSync(aapt, ['dump', 'badging', apk], { encoding: 'utf8' });
const pick = (re) => (badging.match(re) || [])[1];
const meta = {
  name: pick(/application-label:'([^']*)'/),
  packageName: pick(/package: name='([^']*)'/),
  versionName: pick(/versionName='([^']*)'/),
  versionCode: Number(pick(/versionCode='([^']*)'/)),
  minSdk: Number(pick(/sdkVersion:'([^']*)'/)),
  targetSdk: Number(pick(/targetSdkVersion:'([^']*)'/)),
  buildType: 'debug',
  orientation: 'landscape',
};

const file = `tiny-trucks-${meta.versionName}-debug.apk`;
fs.mkdirSync(outDir, { recursive: true });
// Keep only the current build in the folder
for (const f of fs.readdirSync(outDir)) if (/\.apk(\.sha256)?$/.test(f)) fs.rmSync(path.join(outDir, f));
fs.copyFileSync(apk, path.join(outDir, file));
const data = fs.readFileSync(path.join(outDir, file));
meta.file = file;
meta.sizeBytes = data.length;
meta.sha256 = crypto.createHash('sha256').update(data).digest('hex');
meta.builtAt = new Date(fs.statSync(apk).mtime).toISOString();

fs.writeFileSync(path.join(outDir, `${file}.sha256`), `${meta.sha256}  ${file}\n`);
fs.writeFileSync(path.join(outDir, 'metadata.json'), JSON.stringify(meta, null, 2) + '\n');
fs.copyFileSync(path.join(root, 'icons', 'icon-512.png'), path.join(outDir, 'icon-512.png'));

console.log(`dist/android/${file}`);
console.log(JSON.stringify(meta, null, 2));
