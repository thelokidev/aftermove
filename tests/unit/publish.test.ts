import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from 'vitest';

/** Runs the publish script against a local stand-in for the store. */
async function run(uploadStates: string[], args: string[] = [], status = 200) {
  const calls: string[] = [];
  const server = createServer((q, r) => {
    q.resume().on('end', () => {
      calls.push(`${q.method} ${q.url} ${q.headers.authorization}`);
      const body = q.url!.endsWith(':publish') ? { state: 'PENDING_REVIEW' }
        : q.url!.endsWith(':upload') ? { uploadState: uploadStates.shift(), crxVersion: '1.2.3' } : { lastAsyncUploadState: uploadStates.shift() };
      r.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const env = { ...process.env, CWS_TOKEN: 't', CWS_PUBLISHER_ID: 'pub', CWS_ITEM_ID: 'item', CWS_POLL_MS: '1', CWS_API: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
  const out = await new Promise<{ code: number; text: string }>((ok) =>
    execFile(process.execPath, ['scripts/publish.mjs', 'package.json', ...args], { env }, (e, so, se) => ok({ code: e ? 1 : 0, text: so + se })));
  server.close();
  return { ...out, calls };
}

const at = '/v2/publishers/pub/items/item';
test('waits for the upload, then submits', async () => {
  const r = await run(['IN_PROGRESS', 'IN_PROGRESS', 'SUCCEEDED']);
  expect(r.code).toBe(0);
  expect(r.calls).toEqual([`POST /upload${at}:upload Bearer t`, `GET ${at}:fetchStatus Bearer t`, `GET ${at}:fetchStatus Bearer t`, `POST ${at}:publish Bearer t`]);
});
test('can stop at a draft', async () => {
  expect((await run(['SUCCEEDED'], ['--upload-only'])).calls).toHaveLength(1);
});
test('never submits after a failed upload', async () => {
  for (const r of [await run(['FAILED']), await run(['SUCCEEDED'], [], 400)]) {
    expect(r.code).toBe(1);
    expect(r.calls).toHaveLength(1);
  }
});
