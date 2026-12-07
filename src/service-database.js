import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword, nameKey, openDatabase } from './database.js';
import { validName, validPassword } from './inputs.js';

const modeKey = 'mode';
const serviceMode = 'production';
const uninitialized = '초기화된 운영 데이터베이스를 찾을 수 없습니다. 먼저 운영자 초기화 명령을 실행해주세요.';

function checkMode(mode) {
  if (mode === 'demo') throw new Error('이전 데모 데이터베이스는 운영 서비스에서 열 수 없습니다.');
  if (mode != null && mode !== 'pilot' && mode !== serviceMode) {
    throw new Error('운영 데이터베이스의 형식을 확인해주세요.');
  }
}

function currentMode(db) {
  if (!db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'settings'")) return null;
  return db.get('SELECT value FROM settings WHERE key = ?', modeKey)?.value ?? null;
}

function operatorInput(admin) {
  const name = admin?.name?.trim();
  const password = admin?.password;
  if (!name || !validName(name) || typeof password !== 'string' || !validPassword(password)) {
    throw new Error('운영자 닉네임과 10~128자의 비밀번호를 지정해주세요.');
  }
  return { name, password };
}

export function openServiceDatabase(path, admin) {
  if (path !== ':memory:' && existsSync(path)) {
    const existing = new DatabaseSync(path, { readOnly: true });
    try {
      const mode = currentMode({ get: (sql, ...args) => existing.prepare(sql).get(...args) });
      checkMode(mode);
      if (!mode && !admin) throw new Error(uninitialized);
    } finally {
      existing.close();
    }
  } else if (!admin) {
    throw new Error(uninitialized);
  }

  const db = openDatabase(path);
  try {
    db.transaction(() => {
      checkMode(currentMode(db));
      if (!db.get('SELECT id FROM users WHERE admin = 1 LIMIT 1')) {
        if (!admin) throw new Error(uninitialized);
        const { name, password } = operatorInput(admin);
        db.run('INSERT INTO users(name, name_key, password, admin) VALUES (?, ?, ?, 1)', name, nameKey(name), hashPassword(password));
      }
      db.run(`
        INSERT INTO settings(key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE settings.value <> excluded.value
      `, modeKey, serviceMode);
    });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function resetOperatorPassword(path, admin) {
  const { name, password } = operatorInput(admin);
  const db = openServiceDatabase(path);
  try {
    const hash = hashPassword(password);
    db.transaction(() => {
      const operator = db.get('SELECT id FROM users WHERE admin = 1 AND name_key = ?', nameKey(name));
      if (!operator) throw new Error('지정한 운영자 계정을 찾을 수 없습니다.');
      db.run('UPDATE users SET password = ?, recovery_hash = NULL WHERE id = ?', hash, operator.id);
      db.run('DELETE FROM sessions WHERE user_id = ?', operator.id);
    });
  } finally {
    db.close();
  }
}
