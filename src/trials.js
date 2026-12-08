import { field, HttpError, readForm } from './inputs.js';
import { servicesOwnedBy } from './maker-work.js';
import { publicProject } from './projects.js';

export const trialSchema = `
  CREATE TABLE IF NOT EXISTS trials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('review', 'test')),
    title TEXT NOT NULL,
    task TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT '',
    slots INTEGER NOT NULL CHECK (slots BETWEEN 1 AND 30),
    created_at INTEGER NOT NULL,
    closed_at INTEGER,
    hidden_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS trials_project ON trials(project_id);
  CREATE INDEX IF NOT EXISTS trials_mode ON trials(mode, id DESC);
  CREATE TABLE IF NOT EXISTS trial_participants (
    trial_id INTEGER NOT NULL REFERENCES trials(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at INTEGER NOT NULL,
    completed_at INTEGER,
    reflection TEXT,
    offer_service_id INTEGER REFERENCES projects(id),
    return_review TEXT,
    returned_at INTEGER,
    PRIMARY KEY (trial_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS trial_participants_user ON trial_participants(user_id);
`;

const serviceIsPublic = `${publicProject} AND p.kind = 'showcase'`;
const baseTrial = `
  FROM trials t JOIN projects p ON p.id = t.project_id
  WHERE ${serviceIsPublic} AND t.hidden_at IS NULL
`;
const visibleOffers = `
  FROM trial_participants f
  JOIN projects p ON p.id = f.offer_service_id AND p.author_id = f.user_id
  WHERE ${serviceIsPublic} AND f.trial_id = ?
`;
const progress = `
  (SELECT count(*) FROM trial_participants f WHERE f.trial_id = t.id) AS joined,
  (SELECT count(*) FROM trial_participants f WHERE f.trial_id = t.id AND f.completed_at IS NOT NULL) AS completed
`;
const trialOrder = 't.closed_at IS NOT NULL, joined >= t.slots, t.id DESC';
const validId = value => /^[1-9]\d*$/.test(value ?? '');
const validMode = value => value === 'review' || value === 'test';

function listTrials(db, query) {
  const mode = validMode(query.get('mode')) ? query.get('mode') : '';
  const filter = baseTrial + (mode ? ' AND t.mode = ?' : '');
  const args = mode ? [mode] : [];
  const pageSize = 12;
  const count = db.get('SELECT count(*) AS total ' + filter, ...args).total;
  const pageCount = Math.max(1, Math.ceil(count / pageSize));
  const selectedPage = Math.min(pageCount, Math.max(1, Number.parseInt(query.get('page') ?? '', 10) || 1));
  const trials = db.all(`
    SELECT t.*, p.title AS service_title, ${progress} ${filter}
    ORDER BY ${trialOrder} LIMIT ? OFFSET ?
  `, ...args, pageSize, (selectedPage - 1) * pageSize);
  return { trials, mode, selectedPage, pageCount, canonical: query.size ? undefined : '/trials' };
}

export function trialsForService(db, serviceId) {
  return db.all(`
    SELECT t.id, t.title, t.mode, t.slots, t.closed_at, ${progress}
    ${baseTrial} AND t.project_id = ? ORDER BY ${trialOrder} LIMIT 6
  `, serviceId);
}

export function reportableTrial(db, projectId, trialId) {
  return db.get(`
    SELECT t.id, t.title, t.task, t.url
    ${baseTrial} AND t.project_id = ? AND t.id = ?
  `, projectId, trialId);
}

function getTrial(db, id) {
  const trial = db.get(`
    SELECT t.*, p.title AS service_title, p.author_id, ${progress}
    ${baseTrial} AND t.id = ?
  `, id);
  if (!trial) throw new HttpError(404, '볼 수 있는 모집 글을 찾을 수 없어요.');
  return trial;
}

function getService(db, id, actor) {
  const service = db.get(`SELECT p.id, p.title, p.author_id FROM projects p WHERE p.id = ? AND ${serviceIsPublic}`, id);
  if (!service) throw new HttpError(404, '공개 중인 서비스를 찾을 수 없어요.');
  if (service.author_id !== actor.id) throw new HttpError(403, '내가 올린 서비스에서만 모집할 수 있어요.');
  return service;
}

function trialFields(form) {
  const mode = field(form, 'mode');
  const title = field(form, 'title').trim();
  const task = field(form, 'task').trim();
  const slots = field(form, 'slots');
  const count = Number(slots);
  const url = field(form, 'url').trim();
  const values = { mode, title, task, slots, url };
  if (!validMode(mode)) return { values, error: '리뷰 또는 테스트를 골라주세요.' };
  if (!title || title.length > 80 || !task || task.length > 800) {
    return { values, error: '제목은 80자, 요청 내용은 800자 이내로 적어주세요.' };
  }
  if (!Number.isInteger(count) || count < 1 || count > 30) return { values, error: '모집 인원은 1~30명으로 입력해주세요.' };
  if (url) {
    try {
      const parsed = new URL(url);
      if (!/^https?:\/\//i.test(url) || parsed.username || parsed.password || parsed.href.length > 2048) throw new Error();
      values.url = parsed.href;
    } catch {
      return { values, error: 'http:// 또는 https://로 시작하는 링크를 입력해주세요.' };
    }
  }
  return { values, count };
}

async function createTrial({ db, actor, query, post, request, page, redirect, writeLimit, requireActiveSession }) {
  if (!post) {
    const id = query.get('service');
    const service = id === null ? undefined : getService(db, id, actor);
    const services = service ? [] : servicesOwnedBy(db, actor.id);
    return page('trialForm', { service, services });
  }
  writeLimit();
  const form = await readForm(request);
  const id = field(form, 'service');
  if (!validId(id)) throw new HttpError(422, '모집할 서비스를 골라주세요.');
  const { values, count, error } = trialFields(form);
  const result = db.transaction(() => {
    requireActiveSession();
    const service = getService(db, id, actor);
    if (error) return { service };
    const trial = db.run(`
      INSERT INTO trials(project_id, mode, title, task, url, slots, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, service.id, values.mode, values.title, values.task, values.url, count, Date.now());
    return { id: trial.lastInsertRowid };
  });
  return error ? page('trialForm', { ...result, values, error }, 422) : redirect('/trials/' + result.id);
}

function getParticipant(db, id, actor) {
  if (!actor) return undefined;
  return db.get('SELECT completed_at, reflection FROM trial_participants WHERE trial_id = ? AND user_id = ?', id, actor.id);
}

function showTrial({ db, actor, page, query }, id) {
  const trial = getTrial(db, id);
  const owner = actor?.id === trial.author_id;
  const participant = getParticipant(db, trial.id, actor);
  const reflections = actor?.admin || owner ? db.all(`
    SELECT u.name, f.reflection FROM trial_participants f JOIN users u ON u.id = f.user_id
    WHERE f.trial_id = ? AND f.completed_at IS NOT NULL
    ORDER BY f.completed_at, f.user_id
  `, trial.id) : [];
  const canOffer = actor && !owner && !participant && trial.mode === 'review' && trial.closed_at === null && trial.joined < trial.slots;
  const offerServices = canOffer ? servicesOwnedBy(db, actor.id) : [];
  const offers = trial.mode === 'review' && (owner || participant) ? db.all(`
    SELECT f.user_id, f.completed_at, f.return_review, f.returned_at, p.id AS service_id, p.title
    ${visibleOffers} AND (? OR f.user_id = ?) ORDER BY f.joined_at, f.user_id
  `, trial.id, Number(owner), actor.id) : [];
  return page('trialDetail', {
    trial, participant, reflections, offerServices, offers, reported: query.has('reported'), canonical: '/trials/' + trial.id
  });
}

function offeredService(db, form, trial, actorId) {
  const id = field(form, 'offer_service_id');
  if (!id) return null;
  if (trial.mode !== 'review') throw new HttpError(422, '상호 리뷰는 리뷰 모집에서 신청할 수 있어요.');
  const service = validId(id) && db.get(`
    SELECT p.id FROM projects p WHERE p.id = ? AND p.author_id = ? AND ${serviceIsPublic}
  `, id, actorId);
  if (!service) throw new HttpError(422, '공개 중인 내 서비스만 연결할 수 있어요.');
  return service.id;
}

function returnReview(db, trial, owner, form, notify) {
  if (!owner) throw new HttpError(403, '모집 글을 쓴 제작자만 상호 리뷰를 남길 수 있어요.');
  const userId = field(form, 'participant_id');
  const offer = validId(userId) && db.get(`
    SELECT f.user_id, f.completed_at, f.returned_at ${visibleOffers} AND f.user_id = ?
  `, trial.id, userId);
  if (!offer) throw new HttpError(404, '공개된 상호 리뷰 요청을 찾을 수 없어요.');
  if (offer.completed_at === null) throw new HttpError(409, '참여자가 리뷰를 완료하면 답장을 남길 수 있어요.');
  if (offer.returned_at !== null) return;
  const body = field(form, 'body').trim();
  if (!body || body.length > 500) throw new HttpError(422, '상호 리뷰 답장은 1~500자로 적어주세요.');
  db.run('UPDATE trial_participants SET return_review = ?, returned_at = ? WHERE trial_id = ? AND user_id = ?',
    body, Date.now(), trial.id, offer.user_id);
  notify?.({ recipientId: offer.user_id, projectId: trial.project_id, trialId: trial.id, type: 'trial.completed' });
}

async function updateTrial({ db, actor, request, redirect, writeLimit, requireActiveSession, notify }, id, action) {
  writeLimit();
  const form = await readForm(request);
  db.transaction(() => {
    requireActiveSession();
    const trial = getTrial(db, id);
    const owner = actor.id === trial.author_id;
    if (action === 'return-review') return returnReview(db, trial, owner, form, notify);
    if (action === 'close') {
      if (!owner) throw new HttpError(403, '모집 글을 쓴 제작자만 상태를 바꿀 수 있어요.');
      const state = field(form, 'state');
      if (state !== 'open' && state !== 'closed') throw new HttpError(422, '모집 상태를 골라주세요.');
      if (state === 'closed') {
        db.run('UPDATE trials SET closed_at = coalesce(closed_at, ?) WHERE id = ?', Date.now(), trial.id);
      } else {
        db.run('UPDATE trials SET closed_at = NULL WHERE id = ?', trial.id);
      }
      return;
    }
    const participant = getParticipant(db, trial.id, actor);
    const notification = { recipientId: trial.author_id, projectId: trial.project_id, trialId: trial.id };
    if (action === 'join') {
      if (owner) throw new HttpError(403, '내가 올린 모집에는 참여할 수 없어요.');
      const serviceId = offeredService(db, form, trial, actor.id);
      if (participant) return;
      if (trial.closed_at !== null || trial.joined >= trial.slots) throw new HttpError(409, '참여 가능한 자리가 없어요.');
      db.run('INSERT INTO trial_participants(trial_id, user_id, joined_at, offer_service_id) VALUES (?, ?, ?, ?)',
        trial.id, actor.id, Date.now(), serviceId);
      notify?.({ ...notification, type: 'trial.joined' });
      return;
    }
    if (action === 'leave') {
      if (!participant) throw new HttpError(403, '참여한 모집만 취소할 수 있어요.');
      if (participant.completed_at !== null) throw new HttpError(409, '완료한 모집의 참여는 취소할 수 없어요.');
      db.run('DELETE FROM trial_participants WHERE trial_id = ? AND user_id = ?', trial.id, actor.id);
      return;
    }
    if (!participant) throw new HttpError(403, '참여한 뒤에 완료를 기록할 수 있어요.');
    if (participant.completed_at !== null) return;
    const reflection = field(form, 'reflection').trim();
    if (reflection.length > 500) throw new HttpError(422, '한 줄 소감은 500자 이내로 적어주세요.');
    db.run('UPDATE trial_participants SET completed_at = ?, reflection = ? WHERE trial_id = ? AND user_id = ?',
      Date.now(), reflection, trial.id, actor.id);
    notify?.({ ...notification, type: 'trial.completed' });
  });
  return redirect('/trials/' + id);
}

export async function routeTrials(context) {
  const { db, path, post, query, actor, page, redirect } = context;
  if (!post && path === '/trials') return page('trials', listTrials(db, query));
  if (path === '/trials/new') {
    if (!actor) return redirect('/login?next=' + encodeURIComponent(path));
    return createTrial(context);
  }
  const match = path.match(/^\/trials\/([1-9]\d*)(?:\/(join|complete|leave|close|return-review))?$/);
  if (match) {
    const [, id, action] = match;
    if (!post && !action) return showTrial(context, id);
    if (post && action) {
      if (!actor) return redirect('/login?next=' + encodeURIComponent('/trials/' + id));
      return updateTrial(context, id, action);
    }
  }
  throw new HttpError(404, '페이지를 찾을 수 없어요.');
}

export function deleteMemberTrials(db, userId) {
  db.run('DELETE FROM trials WHERE project_id IN (SELECT id FROM projects WHERE author_id = ?)', userId);
  db.run('DELETE FROM trial_participants WHERE user_id = ?', userId);
}
