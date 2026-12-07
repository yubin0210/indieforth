import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { restoreSnapshot } from './restore.js';
import { openServiceDatabase, resetOperatorPassword } from './service-database.js';

function operatorCredentials() {
  const secret = process.env.ADMIN_PASSWORD_FILE;
  if (!secret) throw new Error('ADMIN_PASSWORD_FILE에 운영자 비밀번호 파일을 지정해주세요.');
  return {
    name: process.env.ADMIN_NAME ?? '운영자',
    password: readFileSync(secret, 'utf8').replace(/\r?\n$/, '')
  };
}

try {
  const command = process.argv[2];
  if (process.argv.length !== 3 || !['init', 'reset-password', 'restore'].includes(command)) {
    throw new Error('사용법: npm run operator -- init, reset-password 또는 restore');
  }

  process.umask(0o077);
  const path = resolve(process.env.DATABASE_PATH ?? '.data/community.sqlite');
  if (command !== 'reset-password') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });

  if (command === 'init') {
    openServiceDatabase(path, operatorCredentials()).close();
    console.log('운영 데이터베이스 초기화 확인 완료');
  } else if (command === 'reset-password') {
    resetOperatorPassword(path, operatorCredentials());
    console.log('운영자 비밀번호를 재설정하고 기존 세션과 복구 코드를 만료시켰습니다.');
  } else {
    await restoreSnapshot(path, process.stdin);
    console.log('운영 데이터베이스를 복원하고 기존 세션, 복구 코드와 미사용 초대 링크를 만료시켰습니다.');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
