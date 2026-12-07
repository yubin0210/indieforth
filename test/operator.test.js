import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { verifyPassword } from '../src/database.js';
import { restoreSnapshot } from '../src/restore.js';

const run = promisify(execFile);
const firstPassword = 'initial-operator-test-password';
const newPassword = 'replacement-operator-test-password';

test('only the operator command initializes an empty runtime database', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'indieforth-operator-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const database = join(directory, 'data', 'community.sqlite');
  const secret = join(directory, 'password');
  const env = { ...process.env, DATABASE_PATH: database, ADMIN_NAME: '운영자', ADMIN_PASSWORD_FILE: secret, NODE_ENV: 'test' };
  const operator = command => run(process.execPath, ['src/operator.js', command], { env });

  await assert.rejects(() => run(process.execPath, ['src/index.js'], { env }), /초기화된 운영 데이터베이스/);
  await assert.rejects(() => access(database), { code: 'ENOENT' });
  await writeFile(secret, firstPassword + '\n', { mode: 0o600 });
  await operator('init');
  await writeFile(secret, newPassword + '\n');
  await operator('init');

  const db = new DatabaseSync(database);
  t.after(() => db.close());
  const readOperator = () => db.prepare('SELECT * FROM users WHERE admin = 1').get();
  const owner = readOperator();
  assert.equal(db.prepare('SELECT count(*) AS count FROM users').get().count, 1);
  assert.equal(db.prepare('SELECT count(*) AS count FROM projects').get().count, 0);
  assert.ok(await verifyPassword(firstPassword, owner.password));
  db.prepare('UPDATE users SET recovery_hash = ? WHERE id = ?').run('recovery-state', owner.id);
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('active-session', owner.id, Date.now() + 180000);

  await operator('reset-password');
  assert.ok(await verifyPassword(newPassword, readOperator().password));
  assert.equal(readOperator().recovery_hash, null);
  assert.equal(db.prepare('SELECT count(*) AS count FROM sessions').get().count, 0);
});

test('an existing invite-only database is promoted without changing logins or content', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'indieforth-upgrade-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const database = join(directory, 'community.sqlite');
  const secret = join(directory, 'password');
  await writeFile(secret, firstPassword, { mode: 0o600 });
  await run(process.execPath, ['src/operator.js', 'init'], {
    env: { ...process.env, DATABASE_PATH: database, ADMIN_NAME: '운영자', ADMIN_PASSWORD_FILE: secret }
  });
  const db = new DatabaseSync(database);
  t.after(() => db.close());
  const user = db.prepare('SELECT id, password FROM users').get();
  db.exec("UPDATE settings SET value = 'pilot' WHERE key = 'mode'");
  db.prepare("INSERT INTO projects (author_id, title, description, use_case, category, url, created_at) VALUES (?, '기존 글', '', '', 'work', '', 1)").run(user.id);

  const { createCommunity } = await import('../src/community.js');
  createCommunity({ database }).close();
  assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'mode'").get().value, 'production');
  assert.equal(db.prepare('SELECT password FROM users WHERE id = ?').get(user.id).password, user.password);
  assert.equal(db.prepare('SELECT title FROM projects').get().title, '기존 글');
});

test('snapshot restore preserves content and invalidates restored session and invitation state', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'indieforth-restore-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, 'source.sqlite');
  const target = join(directory, 'community.sqlite');
  const secret = join(directory, 'password');
  await writeFile(secret, firstPassword, { mode: 0o600 });
  await run(process.execPath, ['src/operator.js', 'init'], {
    env: { ...process.env, DATABASE_PATH: source, ADMIN_NAME: '운영자', ADMIN_PASSWORD_FILE: secret }
  });
  const db = new DatabaseSync(source);
  try {
    const id = db.prepare('SELECT id FROM users').get().id;
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('saved-session', id, Date.now() + 180000);
    db.prepare('INSERT INTO invites(code, expires) VALUES (?, ?)').run('saved-invite', Date.now() + 180000);
    db.prepare('UPDATE users SET recovery_hash = ?').run('saved-recovery-code');
    db.prepare("INSERT INTO projects (author_id, title, description, use_case, category, url, created_at) VALUES (?, '복원될 글', '', '', 'work', '', 1)").run(id);
  } finally {
    db.close();
  }

  const { stdout: snapshot } = await run(process.execPath, ['src/backup.js', source], { encoding: 'buffer' });
  await assert.rejects(() => restoreSnapshot(target, Readable.from([])), /비어 있습니다/);
  await assert.rejects(() => access(target), { code: 'ENOENT' });
  await restoreSnapshot(target, Readable.from([snapshot]));
  await assert.rejects(() => restoreSnapshot(target, Readable.from([snapshot])), /새 데이터 볼륨/);
  const restored = new DatabaseSync(target, { readOnly: true });
  t.after(() => restored.close());
  assert.equal(restored.prepare('SELECT title FROM projects').get().title, '복원될 글');
  assert.equal(restored.prepare('SELECT id FROM sessions').get(), undefined);
  assert.equal(restored.prepare('SELECT code FROM invites').get().code, null);
  assert.equal(restored.prepare('SELECT recovery_hash FROM users').get().recovery_hash, null);
  assert.ok(await verifyPassword(firstPassword, restored.prepare('SELECT password FROM users').get().password));
});
