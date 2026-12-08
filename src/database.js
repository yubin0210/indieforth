import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { workSchema } from './maker-work.js';
import { profileSchema } from './maker-profiles.js';
import { trialSchema } from './trials.js';
import { activitySchema } from './activity.js';

export const token = () => randomBytes(32).toString('hex');
export const nameKey = name => name.normalize('NFKC').toLowerCase();

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}

const derivePassword = promisify(scrypt);

export async function hashNewPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await derivePassword(password, salt, 64)).toString('hex');
}

export async function verifyPassword(password, stored) {
  const [salt, key] = stored.split(':');
  return timingSafeEqual(await derivePassword(password, salt, 64), Buffer.from(key, 'hex'));
}

export function openDatabase(path) {
  const db = new DatabaseSync(path);
  db.function('fold_text', { deterministic: true }, value => value.normalize('NFC').toLowerCase());
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      admin INTEGER NOT NULL DEFAULT 0,
      recovery_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS invites (
      id INTEGER PRIMARY KEY,
      code TEXT UNIQUE,
      expires INTEGER NOT NULL,
      used_by INTEGER REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY,
      author_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      use_case TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'showcase',
      category TEXT NOT NULL,
      url TEXT NOT NULL,
      cover TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      hidden INTEGER NOT NULL DEFAULT 0,
      withdrawn INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY,
      project_id INTEGER NOT NULL REFERENCES projects(id),
      author_id INTEGER NOT NULL REFERENCES users(id),
      parent_id INTEGER REFERENCES comments(id),
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      hidden INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS comments_project ON comments(project_id, id);
    CREATE TABLE IF NOT EXISTS visits (
      project_id INTEGER NOT NULL REFERENCES projects(id),
      user_id INTEGER NOT NULL REFERENCES users(id),
      PRIMARY KEY (project_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS project_images (
      project_id INTEGER PRIMARY KEY REFERENCES projects(id),
      type TEXT NOT NULL,
      image BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY,
      project_id INTEGER NOT NULL REFERENCES projects(id),
      comment_id INTEGER REFERENCES comments(id),
      reporter_id INTEGER NOT NULL REFERENCES users(id),
      reason TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      resolved_at INTEGER,
      outcome TEXT,
      trial_id INTEGER REFERENCES trials(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS audit_events (
      id INTEGER PRIMARY KEY,
      actor_id INTEGER NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      target_id INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    ${workSchema}
    ${profileSchema}
    ${trialSchema}
    ${activitySchema}
  `);
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!db.prepare('PRAGMA table_info(users)').all().some(column => column.name === 'recovery_hash')) {
      db.exec('ALTER TABLE users ADD COLUMN recovery_hash TEXT');
    }
    if (!db.prepare('PRAGMA table_info(projects)').all().some(column => column.name === 'withdrawn')) {
      db.exec('ALTER TABLE projects ADD COLUMN withdrawn INTEGER NOT NULL DEFAULT 0');
    }
    if (!db.prepare('PRAGMA table_info(projects)').all().some(column => column.name === 'kind')) {
      db.exec("ALTER TABLE projects ADD COLUMN kind TEXT NOT NULL DEFAULT 'showcase'");
    }
    const additions = {
      projects: { platform: "TEXT NOT NULL DEFAULT ''", stage: "TEXT NOT NULL DEFAULT ''" },
      comments: { feedback_kind: "TEXT NOT NULL DEFAULT ''", applied_at: 'INTEGER' },
      trials: { hidden_at: 'INTEGER' },
      trial_participants: { offer_service_id: 'INTEGER REFERENCES projects(id)', return_review: 'TEXT', returned_at: 'INTEGER' },
      reports: { trial_id: 'INTEGER REFERENCES trials(id) ON DELETE CASCADE' }
    };
    for (const [table, definitions] of Object.entries(additions)) {
      const existing = db.prepare('PRAGMA table_info(' + table + ')').all();
      for (const [column, definition] of Object.entries(definitions)) {
        if (!existing.some(entry => entry.name === column)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + column + ' ' + definition);
      }
    }
    db.exec('CREATE INDEX IF NOT EXISTS projects_public ON projects(hidden, withdrawn, created_at DESC, id DESC)');
    db.exec('CREATE INDEX IF NOT EXISTS projects_space ON projects(kind, hidden, withdrawn, created_at DESC, id DESC)');
    db.exec('CREATE INDEX IF NOT EXISTS reports_pending ON reports(resolved_at, created_at)');
    db.exec(`
      DROP INDEX IF EXISTS pending_report_by_member;
      CREATE UNIQUE INDEX IF NOT EXISTS pending_report_target
        ON reports(project_id, coalesce(comment_id, 0), coalesce(trial_id, 0), reporter_id)
        WHERE resolved_at IS NULL;
      CREATE INDEX IF NOT EXISTS reports_trial ON reports(trial_id) WHERE trial_id IS NOT NULL;
    `);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    db.close();
    throw error;
  }
  return {
    get: (sql, ...args) => db.prepare(sql).get(...args),
    all: (sql, ...args) => db.prepare(sql).all(...args),
    run: (sql, ...args) => db.prepare(sql).run(...args),
    transaction(action) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = action();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close()
  };
}
