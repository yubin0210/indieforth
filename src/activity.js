import { HttpError } from './inputs.js';
import { publicProject } from './projects.js';

export const activitySchema = `
  CREATE TABLE IF NOT EXISTS member_activity (
    id INTEGER PRIMARY KEY,
    recipient_id INTEGER NOT NULL REFERENCES users(id),
    actor_id INTEGER NOT NULL REFERENCES users(id),
    project_id INTEGER NOT NULL REFERENCES projects(id),
    comment_id INTEGER REFERENCES comments(id),
    trial_id INTEGER REFERENCES trials(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('comment', 'reply', 'chosen', 'trial.joined', 'trial.completed')),
    created_at INTEGER NOT NULL,
    read_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS activity_recipient ON member_activity(recipient_id, id DESC);
  CREATE INDEX IF NOT EXISTS activity_actor ON member_activity(actor_id);
  CREATE UNIQUE INDEX IF NOT EXISTS activity_source
    ON member_activity(recipient_id, actor_id, type, coalesce(comment_id, 0), coalesce(trial_id, 0));
`;

export function addActivity(db, actorId, { recipientId, type, projectId, commentId = null, trialId = null }) {
  if (actorId === recipientId) return;
  const activity = db.run(`
    INSERT INTO member_activity(recipient_id, actor_id, project_id, comment_id, trial_id, type, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING
  `, recipientId, actorId, projectId, commentId, trialId, type, Date.now());
  if (activity.changes) db.run(`
    DELETE FROM member_activity WHERE recipient_id = ? AND id < (
      SELECT id FROM member_activity WHERE recipient_id = ? ORDER BY id DESC LIMIT 1 OFFSET 119
    )
  `, recipientId, recipientId);
}

const visibleActivity = `
  FROM member_activity n
  JOIN users u ON u.id = n.actor_id
  JOIN projects p ON p.id = n.project_id
  LEFT JOIN comments c ON c.id = n.comment_id
  LEFT JOIN comments parent ON parent.id = c.parent_id
  LEFT JOIN trials t ON t.id = n.trial_id
  WHERE n.recipient_id = ? AND ${publicProject}
    AND (n.comment_id IS NULL OR (c.hidden = 0 AND coalesce(parent.hidden, 0) = 0))
    AND t.hidden_at IS NULL
`;

export function unreadActivity(db, userId) {
  return db.get('SELECT count(*) AS total ' + visibleActivity + ' AND n.read_at IS NULL', userId).total;
}

export async function routeActivity({ db, post, path, actor, page, redirect, writeLimit, requireActiveSession, query }) {
  if (!post && path === '/activity') {
    const { total } = db.get('SELECT count(*) AS total ' + visibleActivity, actor.id);
    const size = 24;
    const pageCount = Math.max(1, Math.ceil(total / size));
    const currentPage = Math.min(pageCount, Math.max(1, Number.parseInt(query.get('page'), 10) || 1));
    const activity = db.all(`
      SELECT n.type, n.read_at, n.comment_id, n.trial_id, n.created_at, p.id AS project_id, p.title, u.name
      ${visibleActivity} ORDER BY n.id DESC LIMIT ? OFFSET ?
    `, actor.id, size, (currentPage - 1) * size);
    return page('activity', { activity, currentPage, pageCount });
  }
  if (post && path === '/activity/read') {
    writeLimit();
    db.transaction(() => {
      requireActiveSession();
      db.run('UPDATE member_activity SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL', Date.now(), actor.id);
    });
    return redirect('/activity');
  }
  throw new HttpError(404, '페이지를 찾을 수 없어요.');
}
