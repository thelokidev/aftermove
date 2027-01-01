// Uploads a packaged build to the Chrome Web Store and, unless told not to, submits it for review.
// Usage: node scripts/publish.mjs <zip> [--upload-only]
import { readFileSync } from 'node:fs';

const [zip, flag] = process.argv.slice(2);
const { CWS_TOKEN, CWS_PUBLISHER_ID, CWS_ITEM_ID, CWS_API = 'https://chromewebstore.googleapis.com', CWS_POLL_MS = '5000' } = process.env;
const fail = (message) => { console.error(message); process.exit(1); };
if (!zip) fail('Give the path of the zip to publish.');
for (const [k, v] of Object.entries({ CWS_TOKEN, CWS_PUBLISHER_ID, CWS_ITEM_ID })) if (!v) fail(`${k} is not set. See PUBLISHING.md.`);

const item = `v2/publishers/${CWS_PUBLISHER_ID}/items/${CWS_ITEM_ID}`;
async function call(path, init = {}) {
  const r = await fetch(`${CWS_API}/${path}`, { ...init, headers: { ...init.headers, Authorization: `Bearer ${CWS_TOKEN}` } });
  const text = await r.text();
  if (!r.ok) fail(`The store answered ${r.status} to ${path.split(':').pop()}:\n${text}`);
  return text ? JSON.parse(text) : {};
}

const up = await call(`upload/${item}:upload`, { method: 'POST', body: readFileSync(zip), headers: { 'Content-Type': 'application/zip' } });
let state = up.uploadState;
for (let i = 0; /IN_PROGRESS$/.test(state) && i < 60; i++) {
  await new Promise((r) => setTimeout(r, Number(CWS_POLL_MS)));
  state = (await call(`${item}:fetchStatus`)).lastAsyncUploadState;
}
if (state !== 'SUCCEEDED') fail(`The upload did not succeed: ${state}\n${JSON.stringify(up, null, 2)}`);
console.log(`Uploaded ${up.crxVersion ?? zip}.`);

if (flag === '--upload-only') console.log('Left as a draft. Submit it from the developer dashboard.');
else {
  const p = await call(`${item}:publish`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
  console.log(`Submitted. The store reports: ${p.state}`);
  if (p.warningInfo) console.log(JSON.stringify(p.warningInfo, null, 2));
}
