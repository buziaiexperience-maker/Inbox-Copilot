// Production bootstrap from host settings: recovers from placeholder values pasted by mistake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sab-boot-'));
process.env.DEMO = '0';
process.env.SCHEDULER = '0';
const { openDb, all, one, insert } = await import('../src/db.js');
openDb(':memory:');
const { config } = await import('../src/config.js');
const { syncAdminFromEnv } = await import('../src/seed.js');
const { hashPassword, verifyPassword } = await import('../src/security.js');

test('an invalid TZ or PUBLIC_BASE_URL never crashes startup', () => {
  const out = execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', "const { config } = await import('./src/config.js'); console.log(JSON.stringify({ tz: config.tz, url: config.publicBaseUrl }));"], {
    cwd: path.resolve('.'), env: { ...process.env, TZ: 'your time zone, e.g. America/New_York (or America/Chicago, America/Los_Angeles)', PUBLIC_BASE_URL: 'the address Render gives you', PORT: '10000' }, stdio: ['ignore', 'pipe', 'ignore']
  }).toString();
  const c = JSON.parse(out.trim().split('\n').pop());
  assert.equal(c.tz, 'America/New_York');
  assert.equal(c.url, 'http://localhost:10000');
});

test('recovers from a placeholder admin: real admin created, placeholder account removed', () => {
  // What the first deploy stored: an "email" that is really instructions text.
  const bogus = insert('users', { email: "your email address, the one you'll sign in with", name: 'Admin', role: 'admin', pw_hash: hashPassword('a strong password, at least 10 characters') });
  const lid = insert('businesses', { name: 'X', norm_name: 'x' });
  insert('leads', { business_id: lid, owner_id: bogus });
  config.adminEmail = 'Owner@RealBiz.com';
  config.adminPassword = 'correct-horse-battery';
  const msg = syncAdminFromEnv();
  assert.match(msg, /created admin owner@realbiz\.com/);
  assert.match(msg, /removed an account/);
  const users = all('SELECT email, role FROM users').map((u) => ({ ...u }));
  assert.deepEqual(users, [{ email: 'owner@realbiz.com', role: 'admin' }]);
  assert.equal(one('SELECT owner_id FROM leads').owner_id, null);
  // Idempotent on the next restart.
  assert.equal(syncAdminFromEnv(), null);
});

test('changing ADMIN_PASSWORD in the host settings resets the admin password', () => {
  config.adminPassword = 'a-brand-new-password-42';
  assert.match(syncAdminFromEnv(), /updated the password/);
  assert.ok(verifyPassword('a-brand-new-password-42', one(`SELECT pw_hash FROM users WHERE email = 'owner@realbiz.com'`).pw_hash));
});

test('a non-email ADMIN_EMAIL is refused on a fresh install, ignored once users exist', () => {
  config.adminEmail = 'your email address';
  assert.equal(syncAdminFromEnv(), null, 'existing real admin is kept');
  openDb(':memory:'); // fresh install
  assert.throws(() => syncAdminFromEnv(), /ADMIN_EMAIL must be your real email/);
  config.adminEmail = 'me@biz.com'; config.adminPassword = 'short';
  assert.throws(() => syncAdminFromEnv(), /at least 10 characters/);
});
