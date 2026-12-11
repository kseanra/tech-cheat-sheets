#!/usr/bin/env node
/**
 * Generate practice questions right now, instead of waiting for the daily cron.
 *
 *   npm run generate:now                      20 questions for every topic
 *   npm run generate:now -- 10                10 for every topic
 *   npm run generate:now -- 20 react redis    20 for just those topics
 *
 * Asks for the ADMIN_TOKEN Worker secret (or reads it from the ADMIN_TOKEN environment variable),
 * then calls POST /api/admin/generate once per topic, a few topics at a time, printing progress.
 * Set SITE_URL to target another deployment (default https://www.kaden.co.nz).
 */
import { createInterface } from 'node:readline/promises';

const SITE = (process.env.SITE_URL || 'https://www.kaden.co.nz').replace(/\/$/, '');
const CONCURRENCY = 5;

const args = process.argv.slice(2);
const count = Math.min(Math.max(Number(args[0]) || 20, 1), 20);
const only = args.slice(1);

async function askToken() {
  if (process.env.ADMIN_TOKEN) return process.env.ADMIN_TOKEN;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const token = (await rl.question('ADMIN_TOKEN: ')).trim();
  rl.close();
  return token;
}

async function topicSlugs() {
  if (only.length) return only;
  const res = await fetch(`${SITE}/api/v1/topics`);
  if (!res.ok) throw new Error(`GET /api/v1/topics: HTTP ${res.status}`);
  return (await res.json()).items.map((t) => t.slug);
}

async function runTopic(token, slug) {
  const res = await fetch(`${SITE}/api/admin/generate?topic=${encodeURIComponent(slug)}&count=${count}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    console.log(`${slug}: HTTP ${res.status} ${(await res.text()).trim()}`);
    return 0;
  }
  let added = 0;
  let buffer = '';
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (!line || line === '…') continue;
      const done = line.match(/^done \+(\d+)/);
      if (done) added = Number(done[1]);
      console.log(`${slug}: ${line.replace(/ \(usage .*\)$/, '')}`);
    }
  }
  return added;
}

const token = await askToken();
if (!token) {
  console.error('No token given.');
  process.exit(1);
}
const queue = await topicSlugs();
console.log(`Generating ${count} questions for ${queue.length} topics on ${SITE} (takes several minutes)...`);
let total = 0;
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
  for (let slug = queue.shift(); slug; slug = queue.shift()) {
    try {
      const added = await runTopic(token, slug);
      total += added;
    } catch (e) {
      console.log(`${slug}: failed: ${e.message}`);
    }
  }
}));
console.log(`Finished: +${total} practice questions.`);
