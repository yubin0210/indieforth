import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCommunity } from '../src/community.js';

const operatorPassword = 'test-password-for-admin';
const memberPassword = 'test-password-for-members';

async function start(t) {
  const app = createCommunity({
    database: ':memory:',
    access: 'invite',
    admin: { name: '운영자', password: operatorPassword }
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => app.server.close(resolve));
    app.close();
  });
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  async function request(path, cookie, data) {
    const headers = cookie ? { cookie } : {};
    if (data) headers.origin = origin;
    return fetch(origin + path, {
      method: data ? 'POST' : 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(5000),
      body: data ? new URLSearchParams(data) : undefined
    });
  }
  const cookieOf = response => response.headers.get('set-cookie')?.split(';')[0];
  const admin = cookieOf(await request('/login', null, { name: '운영자', password: operatorPassword }));
  async function join(name) {
    const issued = await request('/admin/invites', admin, {});
    assert.equal(issued.status, 303);
    const page = await request(issued.headers.get('location'), admin);
    const invite = (await page.text()).match(/\/join\/[0-9a-f]{64}/)[0];
    const response = await request(invite, null, { name, password: memberPassword });
    assert.equal(response.status, 303);
    return cookieOf(response);
  }
  return { request, join, admin };
}

async function publishProfile(request, member, values = {}) {
  const save = await request('/account/profile', member, { bio: '작은 도구를 만들어요.', public: 'yes', ...values });
  assert.equal(save.status, 303);
  const editor = await request(save.headers.get('location'), member);
  assert.equal(editor.status, 200);
  return (await editor.text()).match(/href="(\/members\/[1-9]\d*)"/)[1];
}

test('a maker profile becomes publicly visible only after opt-in and lists visible posts by space', async t => {
  const { request, join, admin } = await start(t);
  const member = await join('도구 제작자');
  const editor = await request('/account/profile', member);
  assert.equal(editor.status, 200);
  assert.doesNotMatch(await editor.text(), /href="\/members\//);
  assert.equal((await request('/members/2')).status, 404);
  assert.equal((await request('/account/profile', member, { public: 'yes', website: 'ftp://example.org/' })).status, 422);
  const memberPath = await publishProfile(request, member, { website: 'https://example.org/maker' });

  async function post(title, fields) {
    const result = await request('/projects', member, { title, description: '도구를 만든 경험을 공유합니다.', ...fields });
    assert.equal(result.status, 303);
    return result.headers.get('location');
  }
  const service = { kind: 'showcase', category: 'work', useCase: '일할 때', url: 'https://example.org/' };
  await post('보이는 작업 기록', service);
  await post('보이는 개발 이야기', { kind: 'lounge', category: 'build' });
  const withdrawn = await post('작성자가 숨긴 작업', service);
  const hidden = await post('운영자가 숨긴 작업', service);
  assert.equal((await request('/account' + withdrawn + '/withdraw', member, {})).status, 303);
  assert.equal((await request('/admin' + hidden + '/hide', admin, {})).status, 303);

  const profile = await request(memberPath);
  assert.equal(profile.status, 200);
  const html = await profile.text();
  assert.match(html, /도구 제작자/);
  assert.match(html, /작은 도구를 만들어요/);
  assert.match(html, /href="https:\/\/example\.org\/maker"/);
  assert.match(html, /보이는 작업 기록/);
  assert.match(html, /보이는 개발 이야기/);
  assert.doesNotMatch(html, /작성자가 숨긴 작업|운영자가 숨긴 작업/);
  const lounge = await (await request(memberPath + '?space=lounge')).text();
  assert.match(lounge, /보이는 개발 이야기/);
  assert.doesNotMatch(lounge, /보이는 작업 기록/);
});

test('follow is idempotent and counts are cleared when a profile goes private or a follower deletes their account', async t => {
  const { request, join } = await start(t);
  const maker = await join('공개 제작자');
  const follower = await join('팔로우 회원');
  const memberPath = await publishProfile(request, maker);

  const guest = await request(memberPath + '/follow', null, { action: 'follow' });
  assert.match(guest.headers.get('location'), /^\/login(?:\?|$)/);
  assert.equal((await request(memberPath + '/follow', maker, { action: 'follow' })).status, 403);
  assert.equal((await request(memberPath + '/follow', follower, { action: 'follow' })).status, 303);
  assert.equal((await request(memberPath + '/follow', follower, { action: 'follow' })).status, 303);
  async function expectCount(count) {
    assert.match(await (await request(memberPath)).text(), new RegExp('팔로워 ' + count + '명'));
  }
  await expectCount(1);
  assert.equal((await request(memberPath + '/follow', follower, { action: 'unfollow' })).status, 303);
  await expectCount(0);
  await request(memberPath + '/follow', follower, { action: 'follow' });
  assert.equal((await request('/account/profile', maker, { bio: '작은 도구를 만들어요.' })).status, 303);
  assert.equal((await request(memberPath)).status, 404);
  assert.equal((await request(memberPath + '/follow', follower, { action: 'follow' })).status, 404);
  assert.equal(await publishProfile(request, maker), memberPath);
  await expectCount(0);
  await request(memberPath + '/follow', follower, { action: 'follow' });
  assert.equal((await request('/account/delete', follower, { password: memberPassword, confirm: 'yes' })).status, 303);
  await expectCount(0);
  assert.equal((await request('/account/delete', maker, { password: memberPassword, confirm: 'yes' })).status, 303);
  assert.equal((await request(memberPath)).status, 404);
});

test('the following feed paginates recent public posts by followed makers', async t => {
  const { request, join, admin } = await start(t);
  const maker = await join('피드 제작자');
  const other = await join('다른 메이커');
  const reader = await join('피드 구독자');
  const profile = await publishProfile(request, maker);
  await publishProfile(request, other);

  const guest = await request('/following');
  assert.match(guest.headers.get('location'), /^\/login(?:\?|$)/);
  const empty = await request('/following', reader);
  assert.equal(empty.status, 200);
  assert.match(await empty.text(), /href="\/services"[^>]*>서비스 둘러보기/);
  assert.equal((await request(profile + '/follow', reader, { action: 'follow' })).status, 303);

  async function publish(cookie, title, fields = {}) {
    const created = await request('/projects', cookie, {
      title, description: '최근에 배운 작업 기록입니다.', kind: 'showcase', category: 'work',
      useCase: '일할 때', url: 'https://example.org/', ...fields
    });
    assert.equal(created.status, 303);
    return created.headers.get('location');
  }
  await publish(maker, '가장 오래된 공개 서비스');
  for (let index = 1; index <= 10; index++) await publish(maker, '공개 서비스 ' + index);
  await publish(maker, '새로운 AI 소식', { kind: 'news', category: 'releases' });
  await publish(maker, '최근 라운지 이야기', { kind: 'lounge', category: 'build' });
  await publish(other, '팔로우하지 않는 작성자 글');
  const hidden = await publish(maker, '숨겨진 팔로잉 글');
  const withdrawn = await publish(maker, '비공개 팔로잉 글');
  assert.equal((await request('/admin' + hidden + '/hide', admin, {})).status, 303);
  assert.equal((await request('/account' + withdrawn + '/withdraw', maker, {})).status, 303);

  const newest = await (await request('/following', reader)).text();
  assert.match(newest, /최근 라운지 이야기[\s\S]*새로운 AI 소식[\s\S]*공개 서비스 10/);
  assert.doesNotMatch(newest, /가장 오래된 공개 서비스|팔로우하지 않는 작성자 글|숨겨진 팔로잉 글|비공개 팔로잉 글/);
  assert.match(newest, /href="\/following\?page=2/);
  const oldest = await (await request('/following?page=2', reader)).text();
  assert.match(oldest, /가장 오래된 공개 서비스/);
  assert.doesNotMatch(oldest, /최근 라운지 이야기|숨겨진 팔로잉 글|비공개 팔로잉 글/);

  assert.equal((await request('/account/profile', maker, { bio: '작은 도구를 만들어요.' })).status, 303);
  const afterOptOut = await (await request('/following', reader)).text();
  assert.doesNotMatch(afterOptOut, /최근 라운지 이야기|공개 서비스/);
});
