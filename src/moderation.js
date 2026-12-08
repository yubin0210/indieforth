import { reportReasons } from './catalog.js';
import { field, readForm, HttpError } from './inputs.js';
import { publicProject } from './projects.js';
import { reportableTrial } from './trials.js';

export async function submitReport({ db, request, actor, project, page, commentId, trial, requireActiveSession }) {
  const form = await readForm(request);
  const reason = field(form, 'reason');
  const note = field(form, 'note').trim();
  if (!reportReasons.includes(reason) || note.length > 500) {
    page('report', { project, commentId, trial, reason, note, error: '신고 사유를 고르고 설명은 500자 이내로 적어주세요.' }, 422);
    return false;
  }
  db.transaction(() => {
    requireActiveSession();
    if (!db.get('SELECT id FROM projects p WHERE p.id = ? AND ' + publicProject, project.id)) {
      throw new HttpError(404, '프로젝트를 찾을 수 없어요.');
    }
    if (commentId && !db.get(`
      SELECT id FROM comments c WHERE c.id = ? AND c.project_id = ? AND c.hidden = 0
        AND (c.parent_id IS NULL OR EXISTS (SELECT 1 FROM comments parent WHERE parent.id = c.parent_id AND parent.hidden = 0))
    `, commentId, project.id)) throw new HttpError(404, '신고할 댓글을 찾을 수 없어요.');
    if (trial && !reportableTrial(db, project.id, trial.id)) throw new HttpError(404, '신고할 모집 글을 찾을 수 없어요.');
    db.run(`
      INSERT OR IGNORE INTO reports(project_id, comment_id, reporter_id, reason, note, created_at, trial_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, project.id, commentId, actor.id, reason, note, Date.now(), trial?.id ?? null);
  });
  return true;
}

export function pendingReports(db) {
  return db.all(`
    SELECT r.*, p.title, p.description, p.use_case, p.url, p.hidden, p.withdrawn,
      EXISTS (SELECT 1 FROM project_images i WHERE i.project_id = p.id) AS has_image,
      u.name AS reporter, c.body AS comment_body, t.title AS trial_title, t.task AS trial_task, t.url AS trial_url
    FROM reports r JOIN projects p ON p.id = r.project_id JOIN users u ON u.id = r.reporter_id
    LEFT JOIN comments c ON c.id = r.comment_id LEFT JOIN trials t ON t.id = r.trial_id
    WHERE r.resolved_at IS NULL
    ORDER BY r.created_at ASC, r.id ASC LIMIT 100
  `);
}

export function recordOperation(db, actorId, action, targetId) {
  db.run('INSERT INTO audit_events(actor_id, action, target_id, created_at) VALUES (?, ?, ?, ?)',
    actorId, action, targetId, Date.now());
}

export function recentOperations(db) {
  return db.all(`
    SELECT e.action, e.target_id, e.created_at, u.name AS actor, r.project_id, r.comment_id, r.trial_id
    FROM audit_events e JOIN users u ON u.id = e.actor_id
    LEFT JOIN reports r ON e.action IN ('report.hidden', 'report.dismissed') AND r.id = e.target_id
    ORDER BY e.id DESC LIMIT 30
  `);
}

export async function resolveReport(db, request, id, actorId, requireActiveSession) {
  const form = await readForm(request);
  const outcome = field(form, 'outcome');
  if (!['dismiss', 'hide'].includes(outcome)) throw new HttpError(422, '처리 방법을 선택해주세요.');
  db.transaction(() => {
    requireActiveSession();
    const report = db.get('SELECT project_id, comment_id, trial_id FROM reports WHERE id = ? AND resolved_at IS NULL', id);
    if (!report) return;
    if (outcome === 'hide') {
      if (report.trial_id) {
        db.run('UPDATE trials SET hidden_at = coalesce(hidden_at, ?) WHERE id = ?', Date.now(), report.trial_id);
      } else if (report.comment_id) {
        db.run('UPDATE comments SET hidden = 1 WHERE id = ?', report.comment_id);
      } else {
        db.run('UPDATE projects SET hidden = 1 WHERE id = ?', report.project_id);
      }
    }
    db.run('UPDATE reports SET resolved_at = ?, outcome = ? WHERE id = ?', Date.now(), outcome, id);
    recordOperation(db, actorId, outcome === 'hide' ? 'report.hidden' : 'report.dismissed', id);
  });
}
