import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { hashNewPassword, hashPassword, nameKey, token, verifyPassword } from './database.js';
import { openServiceDatabase } from './service-database.js';
import { renderPage } from './views.js';
import { field, HttpError, projectFields, readForm, safeNext, validName, validPassword } from './inputs.js';
import { discovery, getProject, similarServices, storeProjectImage } from './projects.js';
import { editMakerWork, readMakerWork, relatedMakerWork, servicesOwnedBy, storeMakerWork, updateMakerWork, workInput } from './maker-work.js';
import { routeMakerProfiles } from './maker-profiles.js';
import { reportableTrial, routeTrials, trialsForService } from './trials.js';
import { addActivity, routeActivity, unreadActivity } from './activity.js';
import { handleAccount, handleRecovery } from './account.js';
import { pendingReports, recentOperations, recordOperation, resolveReport, submitReport } from './moderation.js';
import { feedbackKinds, isSpace, spaces } from './catalog.js';

const spaceByPath = new Map(Object.entries(spaces).map(([kind, space]) => [space.path, kind]));

const day = 86400000;
const sessionLife = 30 * day;
const cookieName = 'sseobollae_session';
const keyOf = value => createHash('sha256').update(value).digest('hex');
const files = new Map([
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/client.js', ['client.js', 'text/javascript; charset=utf-8']],
  ['/hero.webp', ['hero.webp', 'image/webp']],
  ['/community.webp', ['community.webp', 'image/webp']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']]
]);

export function createCommunity({ database, admin, origin, access = 'private', supportEmail, operatorName, indexPublic = false, proxyIpHeader }) {
  const publicSignup = access === 'open';
  const publicRead = publicSignup || access === 'invite';
  const db = openServiceDatabase(database, admin);

  const attempts = new Map();
  const dummyPassword = hashPassword(token());
  const rateLimit = (address, maximum = 40, interval = 600000) => {
    const now = Date.now();
    if (attempts.size > 1000) {
      for (const [key, attempt] of attempts) if (attempt.until <= now) attempts.delete(key);
      if (attempts.size > 1000 && !attempts.has(address)) throw new HttpError(429, '잠시 후 다시 시도해주세요.');
    }
    let attempt = attempts.get(address);
    if (!attempt || attempt.until <= now) {
      attempt = { count: 0, until: now + interval };
      attempts.set(address, attempt);
    }
    if (++attempt.count > maximum) throw new HttpError(429, '잠시 후 다시 시도해주세요.');
  };

  const server = createServer(async (request, response) => {
    const publicOrigin = origin ?? 'http://' + request.headers.host;
    const secure = publicOrigin.startsWith('https:') ? '; Secure' : '';
    const send = (status, body = '', headers = {}) => {
      response.writeHead(status, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin',
        'X-Robots-Tag': 'noindex, nofollow',
        ...(secure ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
        ...headers
      });
      response.end(body);
    };
    const redirect = (location, headers) => send(303, '', { Location: location, ...headers });
    let actor;
    const page = (view, model = {}, status = 200) => {
      const canIndex = indexPublic && publicRead && status === 200 && model.canonical;
      const unread = actor && view !== 'error' ? unreadActivity(db, actor.id) : 0;
      return send(status, renderPage(view, { actor, publicRead, publicSignup, supportEmail, operatorName, publicOrigin, unread, ...model }), canIndex ? { 'X-Robots-Tag': 'index, follow' } : {});
    };
    try {
      const url = new URL(request.url, publicOrigin);
      const path = url.pathname;
      const post = request.method === 'POST';
      if (path === '/healthz' && ['GET', 'HEAD'].includes(request.method)) {
        db.get('SELECT 1 FROM settings LIMIT 1');
        return send(200, 'ok\n', { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      if (!post && request.method !== 'GET' && request.method !== 'HEAD') throw new HttpError(405, '지원하지 않는 요청입니다.');
      if (post && request.headers.origin !== publicOrigin) throw new HttpError(403, '이 페이지에서 다시 시도해주세요.');
      if (!post && path === '/robots.txt') {
        const rules = indexPublic && publicRead
          ? 'User-agent: *\nDisallow: /admin\nDisallow: /account\nDisallow: /following\nDisallow: /activity\nDisallow: /login\nDisallow: /signup\nDisallow: /recover\nDisallow: /join\nSitemap: ' + publicOrigin + '/sitemap.xml\n'
          : 'User-agent: *\nDisallow: /\n';
        return send(200, rules, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      if (!post && path === '/sitemap.xml' && indexPublic && publicRead) {
        const addresses = ['/', '/trials', ...spaceByPath.keys(), ...db.all('SELECT id FROM projects WHERE hidden = 0 AND withdrawn = 0 ORDER BY id DESC LIMIT 20000')
          .map(project => '/projects/' + project.id)];
        const entries = addresses.map(address => '<url><loc>' + publicOrigin + address + '</loc></url>').join('');
        return send(200, '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + entries +
          '</urlset>', { 'Content-Type': 'application/xml; charset=utf-8' });
      }
      const file = files.get(path);
      if (file && !post) {
        let body;
        try {
          body = await readFile(new URL('../public/' + file[0], import.meta.url));
        } catch (error) {
          if (error.code === 'ENOENT') throw new HttpError(404, '파일을 찾을 수 없어요.');
          throw error;
        }
        const cache = path.endsWith('.css') || path.endsWith('.js') ? 'no-cache' : 'public, max-age=3600';
        return send(200, body, { 'Content-Type': file[1], 'Cache-Control': cache });
      }

      const rawSession = request.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
      const sessionId = rawSession && /^[a-f0-9]{64}$/.test(rawSession) ? keyOf(rawSession) : null;
      actor = sessionId && db.get(`
        SELECT users.id, name, admin FROM users JOIN sessions ON users.id = sessions.user_id
        WHERE sessions.id = ? AND sessions.expires > ?
      `, sessionId, Date.now());
      const forwarded = proxyIpHeader && request.headers[proxyIpHeader];
      const clientAddress = typeof forwarded === 'string' && isIP(forwarded) ? forwarded : request.socket.remoteAddress;
      const authLimit = () => rateLimit('auth:' + clientAddress);
      const writeLimit = () => rateLimit('write:' + actor.id, 35, 60000);
      const clearSession = location => {
        if (sessionId) db.run('DELETE FROM sessions WHERE id = ?', sessionId);
        return redirect(location, { 'Set-Cookie': cookieName + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' + secure });
      };
      const createSession = userId => {
        const session = token();
        db.run('DELETE FROM sessions WHERE expires <= ? OR id = ?', Date.now(), sessionId);
        db.run('INSERT INTO sessions(id, user_id, expires) VALUES (?, ?, ?)', keyOf(session), userId, Date.now() + sessionLife);
        return session;
      };
      const signedIn = (session, location) =>
        redirect(location, { 'Set-Cookie': cookieName + '=' + session + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + sessionLife / 1000 + secure });
      const login = (userId, location, credentials) => {
        const session = db.transaction(() => {
          if (credentials && !db.get('SELECT id FROM users WHERE id = ? AND name_key = ? AND password = ?',
            userId, credentials.name_key, credentials.password)) {
            throw new HttpError(401, '계정 정보가 바뀌었어요. 다시 로그인해주세요.');
          }
          return createSession(userId);
        });
        return signedIn(session, location);
      };
      const requireActiveSession = () => {
        if (!actor || !db.get('SELECT id FROM sessions WHERE id = ? AND user_id = ? AND expires > ?', sessionId, actor.id, Date.now())) {
          throw new HttpError(401, '세션이 끝났어요. 다시 로그인해주세요.');
        }
      };
      const notify = event => addActivity(db, actor.id, event);
      const context = { request, db, path, post, page, redirect, actor, rateLimit: authLimit, keyOf, login, clearSession, requireActiveSession, writeLimit, query: url.searchParams, notify };
      const showProjectForm = (values, id, error) => page('projectForm', {
        values, id, error,
        ownedServices: actor && values.kind !== 'showcase' ? servicesOwnedBy(db, actor.id, id ? editMakerWork(db, id)?.service : null) : []
      }, error ? 422 : 200);

      if (!post && path === '/about') return page('about');
      if (!post && path === '/privacy') return page('privacy');
      if (!post && path === '/guidelines') return page('guidelines');
      if (path === '/recover') return await handleRecovery(context);

      if (path === '/login') {
        if (!post) {
          const next = safeNext(url.searchParams.get('next'));
          return actor ? redirect(next) : page('login', {
            next, recovered: url.searchParams.has('recovered'), closed: url.searchParams.has('closed')
          });
        }
        authLimit();
        const form = await readForm(request);
        const name = field(form, 'name').trim();
        const password = field(form, 'password');
        const next = safeNext(field(form, 'next'));
        const user = validName(name) && db.get('SELECT * FROM users WHERE name_key = ?', nameKey(name));
        if (!validPassword(password) || !await verifyPassword(password, user?.password ?? dummyPassword) || !user) {
          return page('login', { name, next, error: '닉네임과 비밀번호를 확인해주세요.' }, 401);
        }
        return login(user.id, next, user);
      }

      const inviteMatch = path.match(/^\/join\/([a-f0-9]{64})$/);
      if (inviteMatch || (publicSignup && path === '/signup')) {
        const code = inviteMatch?.[1];
        const view = code ? 'join' : 'signup';
        const getInvite = () => {
          const invite = db.get('SELECT id FROM invites WHERE code = ? AND expires > ?', code, Date.now());
          if (!invite) throw new HttpError(410, '이미 사용했거나 만료된 초대 링크입니다.');
          return invite;
        };
        if (code) getInvite();
        const queryNext = code ? '/' : safeNext(url.searchParams.get('next'));
        if (!post) {
          if (actor && !code) return redirect(queryNext === '/' ? '/account' : queryNext);
          return page(view, { code, next: queryNext });
        }
        authLimit();
        const form = await readForm(request);
        const next = code ? '/' : safeNext(field(form, 'next'));
        if (actor && !code) return redirect(next === '/' ? '/account' : next);
        const name = field(form, 'name').trim();
        const password = field(form, 'password');
        if (!validName(name) || !validPassword(password)) {
          return page(view, { name, code, next, error: '닉네임은 2~24자(문자·숫자·공백과 . _ -), 비밀번호는 10~128자로 입력해주세요.' }, 422);
        }
        const passwordHash = await hashNewPassword(password);
        const session = db.transaction(() => {
          const invite = code && getInvite();
          const user = db.get(`
            INSERT INTO users(name, name_key, password) VALUES (?, ?, ?)
            ON CONFLICT(name_key) DO NOTHING RETURNING id
          `, name, nameKey(name), passwordHash);
          if (!user) return null;
          if (invite) db.run('UPDATE invites SET used_by = ?, code = NULL WHERE id = ?', user.id, invite.id);
          return createSession(user.id);
        });
        return session ? signedIn(session, next === '/' ? '/account?welcome=1' : next) :
          page(view, { name, code, next, error: '이미 사용 중인 닉네임입니다.' }, 409);
      }

      const space = spaceByPath.get(path);
      const guestRoute = !post && (path === '/' || path === '/trials' || space ||
        /^\/(?:projects\/\d+(?:\/(?:try|image))?|(?:members|trials)\/[1-9]\d*)$/.test(path));
      if (!actor && !(publicRead && guestRoute)) {
        if (!post && path === '/write') return redirect('/login?next=%2Fwrite');
        if (!post && publicRead && ['/projects/new', '/account/profile', '/trials/new', '/following', '/activity'].includes(path)) return redirect('/login?next=' + encodeURIComponent(safeNext(path + url.search)));
        if (publicRead && !/^\/(?:projects|account|admin|logout|members|trials|activity)(?:\/|$)/.test(path)) throw new HttpError(404, '페이지를 찾을 수 없어요.');
        return redirect('/login');
      }
      if (post && path === '/logout') {
        return clearSession(publicRead ? '/' : '/login');
      }
      if (path === '/account/profile' || path === '/following' || /^\/members\/[1-9]\d*(?:\/follow)?$/.test(path)) return await routeMakerProfiles(context);
      if (path === '/trials' || path.startsWith('/trials/')) return await routeTrials(context);
      if (path === '/activity' || path === '/activity/read') return await routeActivity(context);
      if (path === '/account' || path.startsWith('/account/')) {
        return await handleAccount({ ...context, flags: { welcome: url.searchParams.has('welcome'), changed: url.searchParams.has('changed') } });
      }

      if (!post && path === '/' && !url.search) {
        const groups = Object.keys(spaces).map(kind => discovery(db, url.searchParams, kind));
        return page('home', { groups, canonical: '/' });
      }
      if (!post && (path === '/' || space)) {
        return page('feed', { ...discovery(db, url.searchParams, space), canonical: url.search ? undefined : path });
      }

      if (path === '/write' && !post) return page('write');
      if (path === '/projects/new' && !post) {
        const kind = url.searchParams.get('kind') ?? 'showcase';
        if (!isSpace(kind)) throw new HttpError(404, '글을 올릴 공간을 찾을 수 없어요.');
        return showProjectForm({ kind, service: url.searchParams.get('service') });
      }
      if (path === '/projects' && post) {
        writeLimit();
        const form = await readForm(request, { withImage: true });
        const result = await projectFields(form);
        const work = workInput(form, result.values.kind);
        const values = { ...result.values, ...work };
        if (result.error) return showProjectForm(values, null, result.error);
        try {
          const id = db.transaction(() => {
            requireActiveSession();
            const entry = db.run(`
              INSERT INTO projects(author_id, title, description, use_case, kind, category, url, created_at, platform, stage)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, actor.id, values.title, values.description, values.use_case, values.kind, values.category, values.url, Date.now(), values.platform, values.stage);
            storeProjectImage(db, entry.lastInsertRowid, result);
            storeMakerWork(db, entry.lastInsertRowid, actor.id, work);
            return entry.lastInsertRowid;
          });
          return redirect('/projects/' + id);
        } catch (error) {
          if (error instanceof HttpError && error.status === 422) return showProjectForm(values, null, error.message);
          throw error;
        }
      }

      const projectMatch = path.match(/^\/projects\/(\d+)(?:\/(edit|try|comments|image|report|choose|outcome|support|feedback)(?:\/(\d+))?)?$/);
      if (projectMatch) {
        const [, id, action, commentId] = projectMatch;
        if (commentId && action !== 'report') throw new HttpError(404, '페이지를 찾을 수 없어요.');
        const project = getProject(db, id, actor?.id);
        if (!project) throw new HttpError(404, '프로젝트를 찾을 수 없어요.');
        const owner = project.author_id === actor?.id;
        const detail = (model, status) => {
          const comments = db.all(`
            SELECT c.*, u.name,
              EXISTS (SELECT 1 FROM maker_profiles m WHERE m.user_id = c.author_id AND m.is_public = 1) AS has_profile
            FROM comments c JOIN users u ON c.author_id = u.id
            WHERE c.project_id = ? AND c.hidden = 0
              AND (c.parent_id IS NULL OR EXISTS (SELECT 1 FROM comments parent WHERE parent.id = c.parent_id AND parent.hidden = 0))
            ORDER BY c.id
          `, id);
          const work = readMakerWork(db, id);
          const related = project.kind === 'showcase' ? relatedMakerWork(db, id) : [];
          const similar = project.kind === 'showcase' ? similarServices(db, project) : [];
          const trials = project.kind === 'showcase' ? trialsForService(db, id) : [];
          return page('detail', { project, comments, work, related, similar, trials, canonical: '/projects/' + project.id, reported: url.searchParams.has('reported'), ...model }, status);
        };
        if (!action && !post) return detail();
        if (action === 'image' && !post) {
          const image = db.get('SELECT image, type FROM project_images WHERE project_id = ?', id);
          if (!image) throw new HttpError(404, '이미지를 찾을 수 없어요.');
          return send(200, Buffer.from(image.image), { 'Content-Type': image.type });
        }
        if (action === 'report' && actor) {
          const trialId = url.searchParams.get('trial');
          const trial = trialId && !commentId && reportableTrial(db, project.id, trialId);
          if (trialId !== null && !trial) throw new HttpError(404, '신고할 모집 글을 찾을 수 없어요.');
          if (!post) return page('report', { project, commentId, trial });
          writeLimit();
          if (await submitReport({ ...context, project, commentId: commentId ?? null, trial })) {
            return redirect(trial ? '/trials/' + trial.id + '?reported=1' : '/projects/' + id + '?reported=1');
          }
          return;
        }
        if (action === 'edit') {
          if (!owner) throw new HttpError(403, '작성자만 이 글을 수정할 수 있어요.');
          if (!post) return showProjectForm({ ...project, ...editMakerWork(db, id) }, id);
          writeLimit();
          const form = await readForm(request, { withImage: true });
          const result = await projectFields(form, project.kind);
          const work = workInput(form, project.kind);
          const values = { ...result.values, ...work, has_image: project.has_image };
          if (result.error) return showProjectForm(values, id, result.error);
          try {
            db.transaction(() => {
              requireActiveSession();
              const updated = db.run(`
                UPDATE projects SET title = ?, description = ?, use_case = ?, category = ?, url = ?, platform = ?, stage = ?
                WHERE id = ? AND hidden = 0 AND withdrawn = 0
              `, values.title, values.description, values.use_case, values.category, values.url, values.platform, values.stage, id);
              if (!updated.changes) throw new HttpError(404, '프로젝트를 찾을 수 없어요.');
              storeProjectImage(db, id, result);
              storeMakerWork(db, id, actor.id, work);
            });
          } catch (error) {
            if (error instanceof HttpError && error.status === 422) return showProjectForm(values, id, error.message);
            throw error;
          }
          return redirect('/projects/' + id);
        }
        if (post && ['choose', 'outcome', 'support', 'feedback'].includes(action)) {
          writeLimit();
          const form = await readForm(request);
          db.transaction(() => {
            requireActiveSession();
            if (!db.get('SELECT 1 FROM projects WHERE id = ? AND hidden = 0 AND withdrawn = 0', id)) {
              throw new HttpError(404, '게시글을 찾을 수 없어요.');
            }
            if (action === 'choose' || action === 'outcome') {
              if (!owner) throw new HttpError(403, '이 요청은 작성자가 관리해요.');
              const chosen = updateMakerWork(db, project, actor.id, action, form);
              if (chosen) notify({ recipientId: chosen.author_id, type: 'chosen', projectId: id, commentId: chosen.id });
              return;
            }
            if (project.kind !== 'showcase') throw new HttpError(404, '서비스를 찾을 수 없어요.');
            if (action === 'support') {
              if (owner) throw new HttpError(403, '다른 메이커의 서비스를 응원할 수 있어요.');
              const enabled = field(form, 'enabled');
              if (!['0', '1'].includes(enabled)) throw new HttpError(422, '응원 버튼으로 다시 시도해주세요.');
              if (enabled === '1') db.run('INSERT OR IGNORE INTO service_support VALUES (?, ?)', id, actor.id);
              else db.run('DELETE FROM service_support WHERE project_id = ? AND user_id = ?', id, actor.id);
              return;
            }
            if (!owner) throw new HttpError(403, '이 피드백은 제작자가 관리해요.');
            const applied = field(form, 'applied');
            if (!['0', '1'].includes(applied)) throw new HttpError(422, '반영 상태를 골라주세요.');
            const updated = db.run(`
              UPDATE comments SET applied_at = ? WHERE id = ? AND project_id = ?
                AND parent_id IS NULL AND hidden = 0 AND author_id <> ?
            `, applied === '1' ? Date.now() : null, field(form, 'comment'), id, actor.id);
            if (!updated.changes) throw new HttpError(404, '이 서비스의 피드백을 찾을 수 없어요.');
          });
          return redirect('/projects/' + id + (action === 'choose' || action === 'outcome' ? '#maker-work' : action === 'feedback' ? '#discussion' : '#service-actions'));
        }
        if (action === 'try' && !post) {
          if (!project.url) throw new HttpError(404, '열어볼 링크가 없어요.');
          if (request.method === 'GET' && actor && !owner && !actor.admin && request.headers['sec-fetch-site'] !== 'cross-site' && !request.headers['sec-purpose']?.includes('prefetch')) {
            db.run('INSERT OR IGNORE INTO visits(project_id, user_id) VALUES (?, ?)', id, actor.id);
          }
          return redirect(project.url);
        }
        if (action === 'comments' && post) {
          writeLimit();
          const form = await readForm(request);
          const body = (form.get('body') ?? '').trim();
          const parent = form.get('parent') || null;
          const feedback = project.kind === 'showcase' && !parent ? field(form, 'feedback') : '';
          if (parent && !owner && project.kind === 'showcase') throw new HttpError(403, '서비스를 소개한 사람이 댓글에 답글을 달 수 있어요.');
          if (feedback && !Object.hasOwn(feedbackKinds, feedback)) return detail({ commentError: '피드백 유형을 다시 골라주세요.', commentBody: body }, 422);
          if (!body || body.length > 600) return detail({ commentError: '내용을 1~600자로 입력해주세요.', commentFeedback: feedback, commentBody: body, replyParent: parent }, 422);
          const comment = db.transaction(() => {
            requireActiveSession();
            if (!db.get('SELECT id FROM projects WHERE id = ? AND hidden = 0 AND withdrawn = 0', id)) throw new HttpError(404, '프로젝트를 찾을 수 없어요.');
            const parentComment = parent && db.get('SELECT author_id FROM comments WHERE id = ? AND project_id = ? AND parent_id IS NULL AND hidden = 0', parent, id);
            if (parent && !parentComment) {
              throw new HttpError(404, '답글을 달 댓글을 찾을 수 없어요.');
            }
            const entry = db.run('INSERT INTO comments(project_id, author_id, parent_id, body, created_at, feedback_kind) VALUES (?, ?, ?, ?, ?, ?)',
              id, actor.id, parent, body, Date.now(), feedback);
            notify({ recipientId: parentComment?.author_id ?? project.author_id, type: parent ? 'reply' : 'comment', projectId: id, commentId: entry.lastInsertRowid });
            return entry;
          });
          return redirect('/projects/' + id + '#comment-' + comment.lastInsertRowid);
        }
      }

      if (path === '/admin' || path.startsWith('/admin/')) {
        if (!actor.admin) throw new HttpError(403, '운영자만 열 수 있는 페이지입니다.');
        if (!post && path === '/admin') {
          db.run('UPDATE invites SET code = NULL WHERE expires <= ? AND code IS NOT NULL', Date.now());
          const invites = db.all('SELECT id, code, expires FROM invites WHERE code IS NOT NULL ORDER BY id DESC');
          const stats = db.all(`
            SELECT p.id, p.title, p.hidden, p.withdrawn,
              (SELECT count(*) FROM visits v WHERE v.project_id = p.id) AS opens,
              (SELECT count(*) FROM comments c WHERE c.project_id = p.id AND c.parent_id IS NULL AND c.hidden = 0) AS comments,
              (SELECT count(*) FROM comments c JOIN comments parent ON parent.id = c.parent_id
                WHERE c.project_id = p.id AND c.hidden = 0 AND parent.hidden = 0) AS replies
            FROM projects p ORDER BY p.id DESC
          `);
          return page('admin', { invites, stats, reports: pendingReports(db), operations: recentOperations(db) });
        }
        const report = path.match(/^\/admin\/reports\/(\d+)\/resolve$/);
        if (post && report) {
          await resolveReport(db, request, report[1], actor.id, requireActiveSession);
          return redirect('/admin#reports');
        }
        const reportImage = path.match(/^\/admin\/reports\/(\d+)\/image$/);
        if (!post && reportImage) {
          const image = db.get(`
            SELECT i.image, i.type FROM reports r JOIN project_images i ON i.project_id = r.project_id
            WHERE r.id = ? AND r.resolved_at IS NULL
          `, reportImage[1]);
          if (!image) throw new HttpError(404, '확인할 이미지를 찾을 수 없어요.');
          return send(200, Buffer.from(image.image), { 'Content-Type': image.type });
        }
        if (post && path === '/admin/invites') {
          const result = db.transaction(() => {
            requireActiveSession();
            const invite = db.run('INSERT INTO invites(code, expires) VALUES (?, ?)', token(), Date.now() + 7 * day);
            recordOperation(db, actor.id, 'invite.created', invite.lastInsertRowid);
            return invite;
          });
          return redirect('/admin#invite-' + result.lastInsertRowid);
        }
        const revoke = path.match(/^\/admin\/invites\/(\d+)\/revoke$/);
        if (post && revoke) {
          db.transaction(() => {
            requireActiveSession();
            const invite = db.run('UPDATE invites SET code = NULL WHERE id = ? AND code IS NOT NULL AND expires > ?', revoke[1], Date.now());
            if (invite.changes) recordOperation(db, actor.id, 'invite.revoked', revoke[1]);
          });
          return redirect('/admin');
        }
        const hide = path.match(/^\/admin\/(projects|comments)\/(\d+)\/hide$/);
        if (post && hide) {
          const table = hide[1];
          db.transaction(() => {
            requireActiveSession();
            const result = db.run('UPDATE ' + table + ' SET hidden = 1 WHERE id = ? AND hidden = 0', hide[2]);
            if (!result.changes) throw new HttpError(404, '숨길 글을 찾을 수 없어요.');
            recordOperation(db, actor.id, table === 'projects' ? 'project.hidden' : 'comment.hidden', hide[2]);
          });
          return redirect('/admin');
        }
        const restore = path.match(/^\/admin\/projects\/(\d+)\/restore$/);
        if (post && restore) {
          db.transaction(() => {
            requireActiveSession();
            const result = db.run('UPDATE projects SET hidden = 0 WHERE id = ? AND hidden = 1', restore[1]);
            if (result.changes) recordOperation(db, actor.id, 'project.restored', restore[1]);
          });
          return redirect('/admin');
        }
      }
      throw new HttpError(404, '페이지를 찾을 수 없어요.');
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      const status = error instanceof HttpError ? error.status : 500;
      const message = status === 500 ? '문제가 생겼어요. 잠시 후 다시 시도해주세요.' : error.message;
      if (!response.headersSent) page('error', { message, status }, status);
      else response.end();
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  return { server, close: () => db.close() };
}
