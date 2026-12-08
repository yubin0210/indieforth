import { token, hashNewPassword, nameKey, verifyPassword } from './database.js';
import { readForm, field, validName, validPassword, HttpError } from './inputs.js';
import { deleteMakerProfile } from './maker-profiles.js';
import { deleteMemberTrials } from './trials.js';

export async function handleRecovery({ request, db, post, page, redirect, rateLimit, keyOf, clearSession }) {
  if (!post) return page('recover');
  rateLimit();
  const form = await readForm(request);
  const name = field(form, 'name').trim();
  const password = field(form, 'password');
  const code = field(form, 'code').trim().toLowerCase();
  const invalid = { name, error: '닉네임, 복구 코드, 새 비밀번호를 확인해주세요.' };
  if (!validName(name) || !validPassword(password) || !/^[0-9a-f]{64}$/.test(code)) return page('recover', invalid, 422);

  const key = nameKey(name);
  const recovery = keyOf(code);
  const user = db.get('SELECT id FROM users WHERE name_key = ? AND recovery_hash = ?', key, recovery);
  if (!user) return page('recover', invalid, 422);
  const updated = await hashNewPassword(password);
  const changed = db.transaction(() => {
    const result = db.run('UPDATE users SET password = ?, recovery_hash = NULL WHERE id = ? AND recovery_hash = ?', updated, user.id, recovery);
    if (result.changes) db.run('DELETE FROM sessions WHERE user_id = ?', user.id);
    return result.changes;
  });
  return changed ? clearSession('/login?recovered=1') : page('recover', invalid, 422);
}

export async function handleAccount({ request, db, path, post, actor, page, redirect, rateLimit, keyOf, login, clearSession, flags, requireActiveSession }) {
  function accountModel(model) {
    const projects = db.all('SELECT id, title, kind, hidden, withdrawn FROM projects WHERE author_id = ? ORDER BY created_at DESC, id DESC', actor.id);
    return { projects, ...flags, ...model };
  }
  if (!post && path === '/account') return page('account', accountModel());
  if (!post) throw new HttpError(404, '페이지를 찾을 수 없어요.');

  const listing = path.match(/^\/account\/projects\/(\d+)\/(withdraw|restore)$/);
  if (listing) {
    const [, id, action] = listing;
    const result = db.transaction(() => {
      requireActiveSession();
      return db.run('UPDATE projects SET withdrawn = ? WHERE id = ? AND author_id = ? AND hidden = 0',
        Number(action === 'withdraw'), id, actor.id);
    });
    if (!result.changes) throw new HttpError(404, '관리할 수 있는 프로젝트를 찾을 수 없어요.');
    return redirect('/account#my-projects');
  }

  if (!['/account/recovery', '/account/password', '/account/delete'].includes(path)) throw new HttpError(404, '페이지를 찾을 수 없어요.');
  rateLimit();
  const form = await readForm(request);
  const current = field(form, 'password');
  requireActiveSession();
  const user = db.get('SELECT password, name_key FROM users WHERE id = ?', actor.id);
  const problem = message => page('account', accountModel({ error: message }), 422);
  if (!validPassword(current) || !await verifyPassword(current, user.password)) return problem('현재 비밀번호를 확인해주세요.');

  if (path === '/account/recovery') {
    requireActiveSession();
    const recoveryCode = token();
    const result = db.run('UPDATE users SET recovery_hash = ? WHERE id = ? AND password = ? AND name_key = ?', keyOf(recoveryCode), actor.id, user.password, user.name_key);
    return result.changes ? page('account', accountModel({ recoveryCode })) : problem('계정 정보가 바뀌었어요. 다시 로그인해주세요.');
  }

  if (path === '/account/password') {
    const next = field(form, 'newPassword');
    if (!validPassword(next)) return problem('새 비밀번호는 10~128자로 입력해주세요.');
    const password = await hashNewPassword(next);
    const changed = db.transaction(() => {
      requireActiveSession();
      const result = db.run('UPDATE users SET password = ?, recovery_hash = NULL WHERE id = ? AND password = ? AND name_key = ?', password, actor.id, user.password, user.name_key);
      if (result.changes) db.run('DELETE FROM sessions WHERE user_id = ?', actor.id);
      return result.changes;
    });
    return changed ? login(actor.id, '/account?changed=1', { name_key: user.name_key, password }) : problem('계정 정보가 바뀌었어요. 다시 로그인해주세요.');
  }

  if (actor.admin) throw new HttpError(403, '운영자 계정은 운영 서버에서 관리할 수 있어요.');
  if (field(form, 'confirm') !== 'yes') return problem('탈퇴 확인에 동의해주세요.');
  const changed = db.transaction(() => {
    requireActiveSession();
    const result = db.run(`
      UPDATE users SET name = '탈퇴한 회원', name_key = ?, password = '', recovery_hash = NULL
      WHERE id = ? AND password = ? AND name_key = ?
    `, '#' + token(), actor.id, user.password, user.name_key);
    if (!result.changes) return false;
    db.run('DELETE FROM sessions WHERE user_id = ?', actor.id);
    db.run('DELETE FROM visits WHERE user_id = ?', actor.id);
    deleteMakerProfile(db, actor.id);
    deleteMemberTrials(db, actor.id);
    db.run('DELETE FROM member_activity WHERE recipient_id = ? OR actor_id = ?', actor.id, actor.id);
    db.run('DELETE FROM service_support WHERE user_id = ?', actor.id);
    db.run('DELETE FROM maker_work WHERE project_id IN (SELECT id FROM projects WHERE author_id = ?)', actor.id);
    db.run("UPDATE reports SET note = '' WHERE reporter_id = ?", actor.id);
    db.run("UPDATE comments SET body = '', hidden = 1 WHERE author_id = ?", actor.id);
    db.run(`
      UPDATE projects SET title = '삭제된 프로젝트', description = '', use_case = '', url = '', cover = '', withdrawn = 1
      WHERE author_id = ?
    `, actor.id);
    db.run('DELETE FROM project_images WHERE project_id IN (SELECT id FROM projects WHERE author_id = ?)', actor.id);
    return true;
  });
  return changed ? clearSession('/login?closed=1') : problem('계정 정보가 바뀌었어요. 다시 로그인해주세요.');
}
