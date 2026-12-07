import { backup, DatabaseSync } from 'node:sqlite';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';

const source = resolve(process.argv[2] ?? process.env.DATABASE_PATH ?? '.data/community.sqlite');
const directory = await mkdtemp(join(tmpdir(), 'indieforth-backup-'));
const destination = join(directory, 'snapshot.sqlite');

try {
  const database = new DatabaseSync(source, { readOnly: true });
  try {
    await backup(database, destination);
  } finally {
    database.close();
  }
  const snapshot = new DatabaseSync(destination);
  try {
    snapshot.exec('PRAGMA journal_mode = DELETE');
    if (snapshot.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('SQLite 백업 검증에 실패했습니다.');
  } finally {
    snapshot.close();
  }
  await pipeline(createReadStream(destination), process.stdout);
} finally {
  await rm(directory, { recursive: true, force: true });
}
