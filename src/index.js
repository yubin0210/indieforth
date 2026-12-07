import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createCommunity } from './community.js';
import { brand } from './catalog.js';

const demo = process.argv.includes('--demo');
const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT ?? 3000);
const host = demo ? '127.0.0.1' : process.env.HOST ?? '127.0.0.1';
const database = demo ? resolve('.data/demo.sqlite') : resolve(process.env.DATABASE_PATH ?? '.data/community.sqlite');

function configuredOrigin(value) {
  if (!value) return undefined;
  const parsed = new URL(value);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password ||
    parsed.pathname !== '/' || parsed.search || parsed.hash) throw new Error('PUBLIC_ORIGIN에는 주소의 스킴과 호스트만 입력해주세요.');
  return parsed.origin;
}

function adminPassword() {
  const file = process.env.ADMIN_PASSWORD_FILE;
  return file ? readFileSync(file, 'utf8').replace(/\r?\n$/, '') : process.env.ADMIN_PASSWORD;
}

try {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT는 올바른 포트 번호여야 합니다.');
  if (production && demo) throw new Error('운영 환경은 데모 모드로 실행할 수 없습니다.');
  const origin = demo ? undefined : configuredOrigin(process.env.PUBLIC_ORIGIN);
  const supportEmail = process.env.SUPPORT_EMAIL?.trim();
  const operatorName = process.env.OPERATOR_NAME?.trim();
  if (supportEmail && !/^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(supportEmail)) {
    throw new Error('SUPPORT_EMAIL에 유효한 운영 문의 주소를 입력해주세요.');
  }
  if (production && (!origin?.startsWith('https://') || !supportEmail || !operatorName)) {
    throw new Error('운영 환경에는 HTTPS PUBLIC_ORIGIN, SUPPORT_EMAIL, OPERATOR_NAME이 필요합니다.');
  }
  const proxyIpHeader = process.env.PROXY_IP_HEADER?.toLowerCase();
  if (proxyIpHeader && !/^[a-z0-9-]+$/.test(proxyIpHeader)) throw new Error('PROXY_IP_HEADER에 올바른 헤더 이름을 입력해주세요.');
  mkdirSync(dirname(database), { recursive: true, mode: 0o700 });
  const admin = demo
    ? { name: '데모 운영자', password: 'demo-local-only-admin' }
    : { name: process.env.ADMIN_NAME ?? '운영자', password: adminPassword() };
  const app = createCommunity({
    database,
    admin,
    demo,
    origin,
    access: 'invite',
    supportEmail,
    operatorName,
    indexPublic: production && process.env.PUBLIC_INDEX === '1',
    proxyIpHeader: demo ? undefined : proxyIpHeader
  });
  app.server.on('error', error => {
    app.close();
    console.error('서버 실행 실패:', error.code ?? error.message);
    process.exitCode = 1;
  });
  app.server.listen(port, host, () => {
    console.log(brand.name + ' · ' + (origin ?? `http://${host}:${app.server.address().port}`));
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => app.server.close(() => app.close()));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
