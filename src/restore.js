import { createWriteStream, existsSync } from 'node:fs';
import { link, mkdtemp, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import { openServiceDatabase } from './service-database.js';

export async function restoreSnapshot(path, input) {
  if (['', '-wal', '-shm'].some(suffix => existsSync(path + suffix))) {
    throw new Error('복원하려면 새 데이터 볼륨을 지정해주세요.');
  }

  const directory = await mkdtemp(join(dirname(path), '.restore-'));
  const candidate = join(directory, 'community.sqlite');

  try {
    await pipeline(input, createWriteStream(candidate, { flags: 'wx', mode: 0o600 }));
    if (!(await stat(candidate)).size) throw new Error('백업 파일이 비어 있습니다.');
    const snapshot = new DatabaseSync(candidate, { readOnly: true });
    try {
      if (snapshot.prepare('PRAGMA quick_check').get().quick_check !== 'ok') {
        throw new Error('SQLite 백업 검증에 실패했습니다.');
      }
    } finally {
      snapshot.close();
    }

    const db = openServiceDatabase(candidate);
    try {
      db.transaction(() => {
        db.run('DELETE FROM sessions');
        db.run('UPDATE users SET recovery_hash = NULL WHERE recovery_hash IS NOT NULL');
        db.run('UPDATE invites SET code = NULL WHERE code IS NOT NULL');
      });
      if (db.get('PRAGMA journal_mode = DELETE').journal_mode !== 'delete') {
        throw new Error('복원 파일을 완료할 수 없습니다.');
      }
    } finally {
      db.close();
    }

    await link(candidate, path);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
