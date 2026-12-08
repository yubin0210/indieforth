import { field, HttpError } from './inputs.js';
import { publicProject } from './projects.js';

export const workSchema = `
  CREATE TABLE IF NOT EXISTS maker_work (
    project_id INTEGER PRIMARY KEY REFERENCES projects(id),
    service_id INTEGER REFERENCES projects(id),
    question TEXT NOT NULL DEFAULT '',
    chosen_comment_id INTEGER REFERENCES comments(id),
    result TEXT NOT NULL DEFAULT '',
    result_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS work_by_service ON maker_work(service_id, project_id);
  CREATE TABLE IF NOT EXISTS service_support (
    project_id INTEGER NOT NULL REFERENCES projects(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    PRIMARY KEY (project_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS support_by_member ON service_support(user_id);
`;

export function workInput(form, kind) {
  return {
    question: kind === 'lounge' ? field(form, 'question').trim() : '',
    service: kind !== 'showcase' ? field(form, 'service').trim() : ''
  };
}

export function servicesOwnedBy(db, actorId, currentService = null) {
  return db.all(`
    SELECT p.id, p.title, NOT (${publicProject}) AS private FROM projects p
    WHERE p.author_id = ? AND p.kind = 'showcase' AND (${publicProject} OR p.id = ?)
    ORDER BY p.id DESC
  `, actorId, currentService);
}

export function storeMakerWork(db, id, actorId, { question, service }) {
  if (question.length > 240) throw new HttpError(422, '도움받고 싶은 질문은 240자 이내로 적어주세요.');
  if (service && (!/^[1-9]\d*$/.test(service) || !db.get(`
    SELECT 1 FROM projects p WHERE p.id = ? AND p.author_id = ? AND p.kind = 'showcase'
      AND (${publicProject} OR p.id = (SELECT service_id FROM maker_work WHERE project_id = ?))
  `, service, actorId, id))) throw new HttpError(422, '공개 중인 내 서비스만 연결할 수 있어요.');

  if (!question && db.get(`
    SELECT 1 FROM maker_work w LEFT JOIN comments c ON c.id = w.chosen_comment_id
    WHERE w.project_id = ? AND (w.result_at IS NOT NULL OR c.hidden = 0)
  `, id)) {
    throw new HttpError(422, '선택한 제안이 있는 글에는 질문이 필요해요.');
  }
  if (!service && !question) {
    db.run('DELETE FROM maker_work WHERE project_id = ?', id);
    return;
  }
  db.run(`
    INSERT INTO maker_work(project_id, question, service_id) VALUES (?, ?, ?)
    ON CONFLICT(project_id) DO UPDATE SET question = excluded.question, service_id = excluded.service_id,
      chosen_comment_id = CASE WHEN excluded.question = '' THEN NULL ELSE maker_work.chosen_comment_id END
  `, id, question, service || null);
}

export function readMakerWork(db, id) {
  return db.get(`
    SELECT w.question, w.result, w.result_at, c.id AS chosen_comment_id, p.id AS service_id, p.title AS service_title
    FROM maker_work w
    LEFT JOIN comments c ON c.id = w.chosen_comment_id AND c.hidden = 0
    LEFT JOIN projects p ON p.id = w.service_id AND ${publicProject}
    WHERE w.project_id = ?
  `, id);
}

export function editMakerWork(db, id) {
  return db.get('SELECT question, service_id AS service FROM maker_work WHERE project_id = ?', id);
}

export function relatedMakerWork(db, id) {
  return db.all(`
    SELECT p.id, p.kind, p.title, p.created_at, w.question, w.result_at
    FROM maker_work w JOIN projects p ON p.id = w.project_id
    WHERE w.service_id = ? AND ${publicProject}
    ORDER BY coalesce(w.result_at, p.created_at) DESC, p.id DESC LIMIT 12
  `, id);
}

export function updateMakerWork(db, project, actorId, action, form) {
  const { id } = project;
  const work = readMakerWork(db, id);
  if (!work?.question) throw new HttpError(404, '도움 요청을 찾을 수 없어요.');
  if (action === 'choose') {
    if (work.result_at) throw new HttpError(409, '결과를 공개한 요청이에요.');
    const comment = field(form, 'comment');
    const chosen = db.get(`
      SELECT id, author_id FROM comments WHERE id = ? AND project_id = ? AND author_id <> ? AND parent_id IS NULL AND hidden = 0
    `, comment, id, actorId);
    if (!chosen) throw new HttpError(422, '이 글에 달린 동료의 공개 댓글을 골라주세요.');
    db.run('UPDATE maker_work SET chosen_comment_id = ? WHERE project_id = ?', comment, id);
    return chosen;
  } else {
    if (!work.chosen_comment_id && !work.result_at) throw new HttpError(409, '먼저 실행할 제안을 골라주세요.');
    const result = field(form, 'result').trim();
    if (!result || result.length > 1600) throw new HttpError(422, '실행 결과를 1~1600자로 적어주세요.');
    db.run('UPDATE maker_work SET result = ?, result_at = coalesce(result_at, ?) WHERE project_id = ?', result, Date.now(), id);
  }
}

export function makerWorkStatus({ question, chosen_comment_id, result_at }) {
  if (!question) return '';
  if (result_at) return '결과 공유';
  return chosen_comment_id ? '실행 중' : '제안 받는 중';
}
