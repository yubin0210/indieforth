import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { test } from 'node:test';
import { createCommunity } from '../src/community.js';

async function start(t, options = {}) {
  const app = createCommunity({
    database: ':memory:',
    admin: { name: '운영자', password: 'test-password-for-admin' },
    ...options
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve, reject) => app.server.close(error => error ? reject(error) : resolve()));
    app.close();
  });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  async function request(path, { data, cookie, origin, method } = {}) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (data) headers.origin = origin ?? base;
    return fetch(base + path, {
      method: method ?? (data ? 'POST' : 'GET'),
      headers,
      body: data instanceof FormData ? data : data ? new URLSearchParams(data) : undefined,
      redirect: 'manual'
    });
  }
  const cookieOf = response => response.headers.get('set-cookie')?.split(';')[0];
  const admin = cookieOf(await request('/login', {
    data: { name: '운영자', password: 'test-password-for-admin' }
  }));
  async function invite() {
    const receipt = await request('/admin/invites', { data: {}, cookie: admin });
    assert.equal(receipt.status, 303);
    const page = await request(receipt.headers.get('location'), { cookie: admin });
    const token = (await page.text()).match(/\/join\/([a-f0-9]{64})/)[1];
    return '/join/' + token;
  }
  async function join(name, path) {
    const response = await request(path ?? await invite(), {
      data: { name, password: 'test-password-for-members' }
    });
    return { response, cookie: cookieOf(response) };
  }
  return { request, admin, join, invite };
}

const project = {
  title: '여행 영수증 나누기',
  description: '영수증 금액을 참가자 수로 나눠요.',
  useCase: '친구들과 여행 경비를 정산할 때',
  category: 'travel',
  url: 'https://example.org/trip'
};

test('invited members can publish, discover, open and discuss a project', async t => {
  const { request, admin, join } = await start(t);
  assert.equal((await request('/')).headers.get('location'), '/login');
  const { cookie: maker } = await join('제작자');
  const { cookie: visitor } = await join('방문자');
  const created = await request('/projects', { cookie: maker, data: project });
  assert.equal(created.status, 303);
  const url = created.headers.get('location');
  const feed = await request('/?category=travel', { cookie: visitor });
  assert.match(await feed.text(), /여행 영수증 나누기/);
  assert.doesNotMatch(await (await request('/?category=work', { cookie: visitor })).text(), /여행 영수증 나누기/);
  assert.equal((await request(url + '/edit', { cookie: visitor })).status, 403);
  assert.equal((await request(url + '/try', { cookie: visitor })).headers.get('location'), project.url);
  await request(url + '/try', { cookie: visitor });
  const comment = await request(url + '/comments', { cookie: visitor, data: { body: '다음 여행에 써볼게요!' } });
  assert.equal(comment.status, 303);
  const commentId = comment.headers.get('location').split('#comment-')[1];
  assert.equal((await request(url + '/comments', { cookie: visitor, data: { body: '다른 사람이 쓴 답변', parent: commentId } })).status, 403);
  assert.equal((await request(url + '/comments', { cookie: maker, data: { body: '써보고 의견 주세요!', parent: commentId } })).status, 303);
  const detail = await (await request(url, { cookie: visitor })).text();
  assert.match(detail, /다음 여행에 써볼게요!/);
  assert.match(detail, /써보고 의견 주세요!/);
  const stats = await (await request('/admin', { cookie: admin })).text();
  assert.match(stats, /여행 영수증 나누기/);
  assert.match(stats, /<td>1<\/td>\s*<td>1<\/td>\s*<td>1<\/td>/);
});

test('an invite is single-use and returning members can sign in', async t => {
  const { invite, join, request, admin } = await start(t);
  assert.ok(admin);
  const link = await invite();
  assert.ok((await join('첫사람', link)).cookie);
  assert.equal((await join('두번째', link)).response.status, 410);
  const login = await request('/login', { data: { name: '첫사람', password: 'test-password-for-members' } });
  assert.equal(login.status, 303);
  assert.ok(login.headers.get('set-cookie'));
});

test('a visitor can sign up without an invite and continue publishing as a member', async t => {
  const { request, join, invite } = await start(t, { access: 'open' });
  const home = await request('/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /href="\/signup"[^>]*>회원가입/);

  const next = '/projects/new?kind=lounge';
  const login = await request(next);
  assert.equal(login.headers.get('location'), '/login?next=' + encodeURIComponent(next));
  const signupPath = '/signup?next=' + encodeURIComponent(next);
  assert.match(await (await request(login.headers.get('location'))).text(), /href="\/signup\?next=%2Fprojects%2Fnew%3Fkind%3Dlounge"/);
  const form = await request(signupPath);
  assert.equal(form.status, 200);
  assert.match(await form.text(), /action="\/signup"[\s\S]*name="next" value="\/projects\/new\?kind=lounge"/);

  const credentials = { name: '공개 가입 회원', password: 'test-password-for-members' };
  const signedUp = await request('/signup', { data: { ...credentials, next } });
  assert.equal(signedUp.status, 303);
  assert.equal(signedUp.headers.get('location'), next);
  const session = signedUp.headers.get('set-cookie');
  assert.match(session, /HttpOnly; SameSite=Lax/);
  const cookie = session.split(';')[0];
  assert.equal((await request('/admin', { cookie })).status, 403);
  assert.equal((await request(next, { cookie })).status, 200);
  const posted = await request('/projects', { cookie, data: {
    kind: 'lounge', title: '가입하고 남긴 첫 글', description: '첫 배포에서 배운 점이에요.', category: 'build'
  } });
  assert.equal(posted.status, 303);
  const thread = posted.headers.get('location');
  assert.equal((await request(thread)).status, 200);
  assert.match(await (await request(thread)).text(), /href="\/signup\?next=%2Fprojects%2F\d+%23discussion"/);
  assert.equal((await request(thread + '/comments', { cookie, data: { body: '첫 댓글이에요.' } })).status, 303);
  assert.equal((await request(thread + '/comments', { data: { body: '비회원 댓글' } })).headers.get('location'), '/login');
  assert.equal((await request('/logout', { cookie, data: {} })).status, 303);
  assert.equal((await request('/login', { data: credentials })).status, 303);

  const oldInvite = await invite();
  assert.ok((await join('링크로 가입한 회원', oldInvite)).cookie);
  assert.equal((await join('다시 사용한 회원', oldInvite)).response.status, 410);
});

test('public signup validates fields, safely handles duplicate nicknames, and accepts only local return paths', async t => {
  const { request } = await start(t, { access: 'open' });
  const details = { name: 'Maker', password: 'test-password-for-members' };
  assert.equal((await request('/signup', { data: details, origin: 'https://example.org' })).status, 403);
  assert.equal((await request('/signup', { data: { ...details, password: 'short' } })).status, 422);
  assert.equal((await request('/signup', { data: { ...details, name: '<Maker>' } })).status, 422);

  const responses = await Promise.all([
    request('/signup', { data: { ...details, next: '//example.org/private' } }),
    request('/signup', { data: { ...details, name: 'Ｍａｋｅｒ', next: 'https://example.org/private' } })
  ]);
  assert.deepEqual(responses.map(response => response.status).sort(), [303, 409]);
  const created = responses.find(response => response.status === 303);
  const duplicate = responses.find(response => response.status === 409);
  assert.equal(created.headers.get('location'), '/account?welcome=1');
  assert.equal(duplicate.headers.get('set-cookie'), null);
  assert.match(await duplicate.text(), /이미 사용 중인 닉네임/);

  const cookie = created.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('/signup', { cookie, data: { ...details, name: 'SecondMaker' } })).headers.get('location'), '/account');
  assert.equal((await request('/signup', { data: { ...details, name: 'SecondMaker' } })).status, 303);
});

test('the server validates submitted data and bounds access to moderation', async t => {
  const { request, admin, join } = await start(t);
  const { cookie: maker } = await join('만든사람');
  const { cookie: visitor } = await join('읽는사람');
  const invalid = await request('/projects', { cookie: maker, data: { ...project, url: 'javascript:alert(1)' } });
  assert.equal(invalid.status, 422);
  const created = await request('/projects', { cookie: maker, data: { ...project, title: '<img src=x>' } });
  const path = created.headers.get('location');
  assert.match(await (await request(path, { cookie: visitor })).text(), /&lt;img src=x&gt;/);
  const comment = await request(path + '/comments', { cookie: visitor, data: { body: '운영 테스트' } });
  const commentId = comment.headers.get('location').split('#comment-')[1];
  assert.equal((await request('/admin/comments/' + commentId + '/hide', { cookie: visitor, data: {} })).status, 403);
  assert.equal((await request('/admin/comments/' + commentId + '/hide', { cookie: admin, data: {} })).status, 303);
  assert.doesNotMatch(await (await request(path, { cookie: maker })).text(), /운영 테스트/);
  assert.equal((await request('/admin/projects/' + path.split('/').pop() + '/hide', { cookie: admin, data: {} })).status, 303);
  assert.equal((await request(path, { cookie: maker })).status, 404);
  assert.equal((await request(path + '/try', { cookie: visitor })).status, 404);
  assert.equal((await request('/projects', { cookie: maker, origin: 'https://example.org', data: project })).status, 403);
});

test('browser forms preserve same-origin request identity without sending a cross-site referrer', async t => {
  const { request } = await start(t);
  const login = await request('/login');
  assert.equal(login.headers.get('referrer-policy'), 'same-origin');
});

test('project edits survive a server restart', async t => {
  const directory = await mkdtemp(joinPath(tmpdir(), 'sseobollae-test-'));
  try {
    const database = joinPath(directory, 'pilot.sqlite');
    let path;
    await t.test('create and edit a project on disk', async scope => {
      const { request, join } = await start(scope, { database });
      const { cookie } = await join('초대 제작자');
      const created = await request('/projects', { cookie, data: project });
      path = created.headers.get('location');
      const edited = await request(path + '/edit', { cookie, data: { ...project, title: '수정한 여행 도구' } });
      assert.equal(edited.status, 303);
    });
    await t.test('read the edited project after reopening SQLite', async scope => {
      const { request, admin } = await start(scope, { database, admin: { name: '운영자', password: 'test-password-for-admin' } });
      const detail = await request(path, { cookie: admin });
      assert.equal(detail.status, 200);
      assert.match(await detail.text(), /수정한 여행 도구/);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('a retired demo database cannot be opened or migrated', async () => {
  const directory = await mkdtemp(joinPath(tmpdir(), 'sseobollae-mode-'));
  try {
    const database = joinPath(directory, 'shared.sqlite');
    const retired = new DatabaseSync(database);
    retired.exec("CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT); INSERT INTO settings VALUES ('mode', 'demo')");
    retired.close();
    assert.throws(() => createCommunity({
      database,
      admin: { name: '운영자', password: 'operator-test-password' }
    }), /데모 데이터베이스/);
    const result = new DatabaseSync(database, { readOnly: true });
    assert.equal(result.prepare("SELECT count(*) AS count FROM sqlite_master WHERE name = 'users'").get().count, 0);
    result.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('the public service starts with an empty community and no automatic sign-in', async t => {
  const { request } = await start(t, { access: 'invite' });
  const home = await request('/');
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /메이커 라운지[\s\S]*첫 이야기를 남겨/);
  const write = await request('/projects/new?kind=lounge');
  assert.equal(write.headers.get('location'), '/login?next=%2Fprojects%2Fnew%3Fkind%3Dlounge');
  assert.doesNotMatch(await (await request('/login')).text(), /데모|방문자로 시작/);
  assert.equal((await request('/demo', { data: { role: 'admin' } })).status, 404);
});

test('public discovery searches project text and preserves the surrounding filters', async t => {
  const { request, join } = await start(t, { access: 'invite' });
  const { cookie } = await join('검색 제작자');
  const created = await request('/projects', { cookie, data: project });
  const detail = created.headers.get('location');
  await request('/projects', { cookie, data: { ...project, category: 'work', title: '업무 회의록' } });
  const found = await request('/?q=참가자&category=travel');
  assert.equal(found.status, 200);
  const feed = await found.text();
  assert.match(feed, /여행 영수증 나누기/);
  assert.doesNotMatch(feed, /업무 회의록/);
  assert.match(feed, /q=%EC%B0%B8%EA%B0%80%EC%9E%90/);
  assert.equal((await request(detail)).status, 200);
  assert.equal((await request(detail + '/try')).headers.get('location'), project.url);
  assert.equal((await request(detail + '/comments', { data: { body: '공개 방문자' } })).headers.get('location'), '/login');
  assert.equal((await request('/signup')).status, 404);
  await request('/projects', { cookie, data: { ...project, title: '한글검색'.normalize('NFD') } });
  assert.match(await (await request('/?q=한글검색')).text(), new RegExp('한글검색'.normalize('NFD')));
});

test('health probes can check the database without a session', async t => {
  const { request } = await start(t);
  for (const method of ['GET', 'HEAD']) {
    const response = await request('/healthz', { method });
    assert.equal(response.status, 200);
  }
});

test('project cover uploads survive a normal edit and follow project visibility', async t => {
  const { request, join, admin } = await start(t, { access: 'invite' });
  const { cookie } = await join('이미지 제작자');
  const { cookie: reporter } = await join('이미지 방문자');
  const form = new FormData();
  for (const [key, value] of Object.entries(project)) form.set(key, value);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+lXBsAAAAASUVORK5CYII=', 'base64');
  form.set('image', new Blob([png], { type: 'image/png' }), 'sample.png');
  const created = await request('/projects', { cookie, data: form });
  assert.equal(created.status, 303);
  const detail = created.headers.get('location');
  assert.match(await (await request(detail)).text(), new RegExp(detail + '/image'));
  const image = await request(detail + '/image');
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  await request(detail + '/edit', { cookie, data: { ...project, title: '사진 유지' } });
  assert.equal((await request(detail + '/image')).status, 200);
  const report = await request(detail + '/report', { cookie: reporter, data: { reason: '개인정보' } });
  assert.equal(report.status, 303);
  await request('/admin/projects/' + detail.split('/').pop() + '/hide', { cookie: admin, data: {} });
  assert.equal((await request(detail + '/image')).status, 404);
  const queue = await (await request('/admin', { cookie: admin })).text();
  const reportImage = queue.match(/\/admin\/reports\/\d+\/image/)[0];
  assert.equal((await request(reportImage, { cookie: reporter })).status, 403);
  assert.equal((await request(reportImage, { cookie: admin })).status, 200);
});

test('operators can resolve a member report without concealing unrelated content', async t => {
  const { request, join, admin } = await start(t);
  const { cookie: maker } = await join('글쓴 제작자');
  const { cookie: visitor } = await join('신고 방문자');
  const created = await request('/projects', { cookie: maker, data: project });
  const detail = created.headers.get('location');
  const report = await request(detail + '/report', { cookie: visitor, data: { reason: '개인정보', note: '링크를 확인해주세요.' } });
  assert.equal(report.status, 303);
  await request(detail + '/report', { cookie: visitor, data: { reason: '개인정보' } });
  const queue = await (await request('/admin', { cookie: admin })).text();
  assert.match(queue, /링크를 확인해주세요/);
  const resolve = queue.match(/\/admin\/reports\/\d+\/resolve/)[0];
  assert.equal((await request(resolve, { cookie: visitor, data: { outcome: 'hide' } })).status, 403);
  assert.equal((await request(resolve, { cookie: admin, data: { outcome: 'hide' } })).status, 303);
  assert.equal((await request(detail, { cookie: visitor })).status, 404);
  assert.equal((await request(resolve, { cookie: admin, data: { outcome: 'hide' } })).status, 303);
  assert.equal((await request('/admin' + detail + '/restore', { cookie: admin, data: {} })).status, 303);
  assert.equal((await request(detail, { cookie: visitor })).status, 200);
  const operations = (await (await request('/admin', { cookie: admin })).text()).split('id="operations"')[1];
  assert.match(operations, /신고 처리 · 콘텐츠 숨김/);
  assert.match(operations, /글 #\d+/);
  assert.match(operations, /게시글 숨김 해제/);
  assert.match(operations, /초대 링크 발급/);
  assert.equal(operations.match(/신고 처리 · 콘텐츠 숨김/g).length, 1);
  assert.doesNotMatch(operations, /링크를 확인해주세요|[a-f0-9]{64}/);
});

test('an account recovery code expires after use and invalidates prior sessions', async t => {
  const { request, join } = await start(t);
  const { cookie } = await join('복구 회원');
  const issued = await request('/account/recovery', { cookie, data: { password: 'test-password-for-members' } });
  assert.equal(issued.status, 200);
  const code = (await issued.text()).match(/<code[^>]*>([a-f0-9]{64})<\/code>/)[1];
  const reset = { name: '복구 회원', code, password: 'new-password-for-members' };
  assert.equal((await request('/recover', { data: reset })).status, 303);
  assert.equal((await request('/account', { cookie })).headers.get('location'), '/login');
  assert.equal((await request('/recover', { data: reset })).status, 422);
  assert.equal((await request('/login', { data: { name: reset.name, password: reset.password } })).status, 303);
});

test('withdraw and account deletion remove content from public discovery', async t => {
  const { request, join } = await start(t, { access: 'invite', indexPublic: true });
  const { cookie } = await join('비공개 제작자');
  const { cookie: other } = await join('다른 회원');
  const detail = (await request('/projects', { cookie, data: project })).headers.get('location');
  const actions = '/account' + detail;
  assert.equal((await request(actions + '/withdraw', { cookie: other, data: {} })).status, 404);
  assert.equal((await request(actions + '/withdraw', { cookie, data: {} })).status, 303);
  assert.equal((await request(detail)).status, 404);
  assert.doesNotMatch(await (await request('/')).text(), /여행 영수증 나누기/);
  assert.equal((await request(actions + '/restore', { cookie, data: {} })).status, 303);
  assert.equal((await request(detail)).status, 200);
  assert.equal((await request('/account/delete', { cookie, data: { password: 'test-password-for-members' } })).status, 422);
  assert.equal((await request('/account/delete', { cookie, data: { password: 'test-password-for-members', confirm: 'yes' } })).status, 303);
  assert.equal((await request(detail)).status, 404);
  assert.doesNotMatch(await (await request('/sitemap.xml')).text(), new RegExp(detail));
  assert.equal((await request('/account', { cookie })).headers.get('location'), '/login');
  assert.equal((await request('/login', { data: { name: '비공개 제작자', password: 'test-password-for-members' } })).status, 401);
});

test('services, AI news, and maker discussions have distinct public feeds and write rules', async t => {
  const { request, join } = await start(t, { access: 'invite' });
  const { cookie: maker } = await join('라운지 게시자');
  const { cookie: reader } = await join('라운지 회원');
  const service = await request('/projects', { cookie: maker, data: project });
  assert.equal(service.status, 303);
  assert.match(await (await request('/write', { cookie: maker })).text(), /서비스 소개[\s\S]*AI 소식[\s\S]*메이커 라운지/);
  assert.equal((await request('/projects', { cookie: maker, data: { kind:'news', category:'tools', title:'모델 소식 새 글', description:'공식 발표를 정리했어요.' } })).status, 422);
  const news = await request('/projects', { cookie: maker, data: { kind:'news', category:'tools', title:'모델 소식 새 글', description:'공식 발표를 정리했어요.', url:'https://example.org/news' } });
  const lounge = await request('/projects', { cookie: maker, data: { kind:'lounge', category:'question', title:'첫 사용자 어디서 만났어요?', description:'혼자 출시한 분들에게 묻고 싶어요.' } });
  assert.equal(news.status, 303);
  assert.equal(lounge.status, 303);
  const aiFeed = await (await request('/ai')).text();
  assert.match(aiFeed, /모델 소식 새 글/);
  assert.doesNotMatch(aiFeed, /여행 영수증 나누기|첫 사용자 어디서 만났어요/);
  assert.match(await (await request('/services')).text(), /여행 영수증 나누기/);
  assert.match(await (await request('/makers')).text(), /첫 사용자 어디서 만났어요/);
  assert.match(await (await request('/')).text(), /id="home-makers"[\s\S]*id="home-services"[\s\S]*id="home-news"/);
  assert.equal((await request(news.headers.get('location') + '/try')).headers.get('location'), 'https://example.org/news');
  const thread = lounge.headers.get('location');
  assert.equal((await request(thread + '/try')).status, 404);
  const comment = await request(thread + '/comments', { cookie: maker, data: {body:'먼저 제가 겪은 일을 공유할게요.'} });
  const parent = comment.headers.get('location').split('#comment-')[1];
  const reply = await request(thread + '/comments', { cookie: reader, data: {body:'저는 커뮤니티에서 만났어요.', parent} });
  assert.equal(reply.status, 303);
  assert.match(await (await request(thread)).text(), /저는 커뮤니티에서 만났어요/);
});

test('members discover services by platform, signal support, and see applied feedback', async t => {
  const { request, join } = await start(t, { access: 'invite' });
  const { cookie: maker } = await join('서비스 만든이');
  const { cookie: reviewer } = await join('서비스 검토자');
  const link = (await request('/projects', { data: { ...project, platform: 'android', stage: 'beta' }, cookie: maker })).headers.get('location');
  await request('/projects', { data: { ...project, title: '웹 전용 영수증', platform: 'web', stage: 'live' }, cookie: maker });
  const filtered = await (await request('/services?platform=android&stage=beta&sort=visited')).text();
  assert.match(filtered, /여행 영수증 나누기/);
  assert.doesNotMatch(filtered, /웹 전용 영수증/);
  assert.equal((await request(link + '/support', { cookie: maker, data: { enabled: '1' } })).status, 403);
  assert.equal((await request(link + '/support', { cookie: reviewer, data: { enabled: '1' } })).status, 303);
  assert.equal((await request(link + '/support', { cookie: reviewer, data: { enabled: '1' } })).status, 303);
  const response = await request(link + '/comments', { cookie: reviewer, data: { body: '영수증 사진에서도 금액을 읽어 주세요.', feedback: 'idea' } });
  const comment = response.headers.get('location').split('#comment-')[1];
  assert.equal((await request(link + '/feedback', { cookie: reviewer, data: { comment, applied: '1' } })).status, 403);
  assert.equal((await request(link + '/feedback', { cookie: maker, data: { comment, applied: '1' } })).status, 303);
  const detail = await (await request(link)).text();
  assert.match(detail, /안드로이드/);
  assert.match(detail, /베타/);
  assert.match(detail, /응원 1/);
  assert.match(detail, /아이디어[\s\S]*반영했어요/);
});

test('a maker turns a peer suggestion into a public result linked to their service', async t => {
  const { request, join } = await start(t, { access: 'invite' });
  const { cookie: maker } = await join('라운지 제작자');
  const { cookie: peer } = await join('라운지 동료');
  const service = (await request('/projects', { data: project, cookie: maker })).headers.get('location');
  const serviceId = service.split('/').at(-1);
  const form = { kind: 'lounge', title: '첫 결제 방식을 고민 중이에요', description: '건별 결제와 구독 사이에서 고민입니다.', category: 'business', question: '첫 사용자에게 어떤 방식으로 물어볼까요?', service: serviceId };
  assert.equal((await request('/projects', { data: form, cookie: peer })).status, 422);
  const thread = (await request('/projects', { data: form, cookie: maker })).headers.get('location');
  assert.match(await (await request('/makers?focus=help')).text(), /첫 결제 방식을 고민 중이에요/);
  assert.match(await (await request(service)).text(), /첫 결제 방식을 고민 중이에요/);
  assert.equal((await request(thread + '/outcome', { cookie: maker, data: { result: '먼저 확인했어요.' } })).status, 409);
  const own = (await request(thread + '/comments', { cookie: maker, data: { body: '스스로 쓴 메모' } })).headers.get('location').split('#comment-')[1];
  assert.equal((await request(thread + '/choose', { cookie: maker, data: { comment: own } })).status, 422);
  const suggestion = (await request(thread + '/comments', { cookie: peer, data: { body: '실제 사용자에게 먼저 물어보세요.' } })).headers.get('location').split('#comment-')[1];
  assert.equal((await request(thread + '/choose', { cookie: peer, data: { comment: suggestion } })).status, 403);
  assert.equal((await request(thread + '/choose', { cookie: maker, data: { comment: suggestion } })).status, 303);
  assert.match(await (await request(thread)).text(), /실행 중/);
  assert.equal((await request(thread + '/outcome', { cookie: maker, data: { result: '두 사용자에게 물어보고 건별 결제부터 시작했어요.' } })).status, 303);
  assert.match(await (await request(thread)).text(), /두 사용자에게 물어보고 건별 결제부터 시작했어요/);
  assert.match(await (await request('/makers?focus=resolved')).text(), /첫 결제 방식을 고민 중이에요/);
  await request('/account' + service + '/withdraw', { cookie: maker, data: {} });
  assert.doesNotMatch(await (await request(thread)).text(), /관련 서비스/);
  assert.match(await (await request(thread + '/edit', { cookie: maker })).text(), /여행 영수증 나누기 · 비공개/);
  assert.equal((await request(thread + '/edit', { cookie: maker, data: { ...form, description: '상황을 조금 더 설명했어요.' } })).status, 303);
  await request('/account' + service + '/restore', { cookie: maker, data: {} });
  assert.match(await (await request(thread)).text(), /관련 서비스[\s\S]*여행 영수증 나누기/);
  await request('/account' + thread + '/withdraw', { cookie: maker, data: {} });
  assert.doesNotMatch(await (await request(service)).text(), /첫 결제 방식을 고민 중이에요/);
  assert.equal((await request(thread)).status, 404);
});

test('activity informs the right makers and hides withdrawn or moderated content', async t => {
  const { request, admin, join } = await start(t, { access: 'invite' });
  const { cookie: maker } = await join('소식 받는 메이커');
  const { cookie: reviewer } = await join('소식 받는 동료');
  const { cookie: stranger } = await join('상관 없는 회원');
  const thread = (await request('/projects', { cookie: maker, data: {
    kind: 'lounge', title: '결제 실험', description: '결제 페이지 두 가지를 고민 중입니다.',
    category: 'business', question: '어떤 것을 먼저 볼까요?'
  }})).headers.get('location');
  const comment = (await request(thread + '/comments', { cookie: reviewer, data: { body: '먼저 하나로 시작해 보세요.' } })).headers.get('location');
  const commentId = comment.split('#comment-')[1];
  assert.equal((await request('/activity')).headers.get('location'), '/login?next=%2Factivity');
  assert.match(await (await request('/activity', { cookie: maker })).text(), /댓글이 달렸어요[\s\S]*결제 실험/);
  assert.doesNotMatch(await (await request('/activity', { cookie: stranger })).text(), /결제 실험/);
  await request(thread + '/choose', { cookie: maker, data: { comment: commentId } });
  await request(thread + '/choose', { cookie: maker, data: { comment: commentId } });
  const received = await (await request('/activity', { cookie: reviewer })).text();
  assert.equal(received.match(/내 제안이 선택됐어요/g).length, 1);
  assert.equal((await request('/activity/read', { cookie: reviewer, data: {} })).status, 303);
  assert.match(await (await request('/activity', { cookie: reviewer })).text(), /새 소식 0/);
  await request('/admin/comments/' + commentId + '/hide', { cookie: admin, data: {} });
  assert.doesNotMatch(await (await request('/activity', { cookie: maker })).text(), /결제 실험/);
  assert.equal((await request(thread + '/edit', { cookie: maker, data: {
    kind: 'lounge', title: '결제 실험 업데이트', description: '공개 질문을 닫았습니다.', category: 'business'
  }})).status, 303);
  assert.doesNotMatch(await (await request(thread)).text(), /id="maker-work"/);
  await request('/account' + thread + '/withdraw', { cookie: maker, data: {} });
  assert.doesNotMatch(await (await request('/activity', { cookie: reviewer })).text(), /결제 실험/);
});
