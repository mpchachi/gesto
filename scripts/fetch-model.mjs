// Downloads the MediaPipe hand landmark model (Apache-2.0) once, at build time, and verifies it.
// The app bundles it: at runtime nothing is fetched from the network.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const OUT = 'public/models/hand_landmarker.task';
// Pinned digest: a changed upstream file must be reviewed, not silently shipped.
const SHA256 = process.env.GESTO_MODEL_SHA256 ?? 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1';

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

if (existsSync(OUT) && (!SHA256 || sha(readFileSync(OUT)) === SHA256)) {
  console.log('model already present');
  process.exit(0);
}
mkdirSync('public/models', { recursive: true });
const res = await fetch(URL);
if (!res.ok) throw new Error(`model download failed: ${res.status}`);
const buf = Buffer.from(await res.arrayBuffer());
const digest = sha(buf);
if (SHA256 && digest !== SHA256) throw new Error(`model checksum mismatch: ${digest}`);
writeFileSync(OUT, buf);
console.log(`model saved (${(buf.length / 1e6).toFixed(1)} MB, sha256 ${digest})`);
