import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCommunity } from '../src/community.js';

const password = 'tests-with-valid-password';
const service = {
  title: '여행 비용 정산기',
  description: '친구들과 비용을 정산합니다.',
  useCase: '여행 뒤에 쓴 돈을 정리할 때',
  category: 'travel',
  url: 'https://example.org/travel'
};
const requestFields = {
  mode: 'test',
  title: '모바일 정산 기능 테스트',
  task: '휴대폰에서 참가자 세 명의 비용을 정산해 주세요.',
  slots: '1'
};

async function start(t, options = {}) {
  const app = createCommunity({ database: ':memory:', admin: { name: '운영자', password }, access: 'invite', ...options });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => app.server.close(resolve));
    app.close();
  });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  function visit(path, cookie, form) {
    return fetch(base + path, {
      method: form ? 'POST' : 'GET',
      body: form ? new URLSearchParams(form) : undefined,
      headers: { ...(cookie ? { cookie } : {}), ...(form ? { origin: base } : {}) },
      redirect: 'manual'
    });
  }
  function cookieOf(res) {
    return res.headers.get('set-cookie')?.split(';')[0];
  }
  const admin = cookieOf(await visit('/login', null, { name: '운영자', password }));
  assert.ok(admin);
  async function member(name) {
    const issued = await visit('/admin/invites', admin, {});
    const invites = await visit(issued.headers.get('location'), admin);
    const path = (await invites.text()).match(/\/join\/[a-f0-9]{64}/)?.[0];
    assert.ok(path);
    const signedUp = await visit(path, null, { name, password });
    assert.equal(signedUp.status, 303);
    return cookieOf(signedUp);
  }
  async function publish(maker, fields = service) {
    const made = await visit('/projects', maker, fields);
    assert.equal(made.status, 303);
    return made.headers.get('location');
  }
  return { admin, member, publish, visit };
}

test('review and test requests are discoverable and tied to an active service owned by the creator', async t => {
  const { member, publish, visit } = await start(t);
  const maker = await member('여행제작자');
  const reader = await member('여행독자');
  const project = await publish(maker);
  const id = project.split('/').pop();
  assert.equal((await visit('/trials')).status, 200);
  assert.equal((await visit('/trials/new?service=' + id, reader)).status, 403);
  assert.equal((await visit('/trials/new', reader, { ...requestFields, service: id })).status, 403);
  assert.equal((await visit('/trials/new?service=' + id, maker)).status, 200);
  assert.equal((await visit('/trials/new', maker, { ...requestFields, service: id, slots: '31' })).status, 422);
  assert.equal((await visit('/trials/new', maker, { ...requestFields, service: id, url: 'ftp://example.org/travel' })).status, 422);
  const made = await visit('/trials/new', maker, { ...requestFields, service: id });
  assert.equal(made.status, 303);
  const request = made.headers.get('location');
  const detail = await (await visit(request)).text();
  assert.match(detail, /모바일 정산 기능 테스트/);
  assert.match(detail, new RegExp(project + '/try'));
  const serviceDetail = await (await visit(project)).text();
  assert.match(serviceDetail, /모바일 정산 기능 테스트/);
  assert.ok(serviceDetail.includes('href="' + request + '"'));
  assert.match(await (await visit('/trials?mode=test')).text(), /모바일 정산 기능 테스트/);
  assert.doesNotMatch(await (await visit('/trials?mode=review')).text(), /모바일 정산 기능 테스트/);
  const review = await visit('/trials/new', maker, {
    ...requestFields, service: id, mode: 'review', title: '첫인상 리뷰', url: 'https://example.org/review'
  });
  assert.equal(review.status, 303);
  assert.match(await (await visit(review.headers.get('location'))).text(), /https:\/\/example\.org\/review/);
  assert.match(await (await visit('/trials?mode=review')).text(), /첫인상 리뷰/);
});

test('participants reserve one place, complete once, and share reflections with the maker and operator', async t => {
  const { admin, member, publish, visit } = await start(t);
  const maker = await member('테스트제작자');
  const first = await member('테스트첫사람');
  const second = await member('테스트다음사람');
  const project = await publish(maker);
  const created = await visit('/trials/new', maker, { ...requestFields, service: project.split('/').pop() });
  assert.equal(created.status, 303);
  const request = created.headers.get('location');
  assert.equal((await visit(request + '/complete', first, { reflection: '먼저 참여해야 합니다.' })).status, 403);
  assert.equal((await visit(request + '/join', maker, {})).status, 403);
  const results = await Promise.all([visit(request + '/join', first, {}), visit(request + '/join', second, {})]);
  assert.deepEqual(results.map(result => result.status).sort(), [303, 409]);
  const [accepted, rejected] = results[0].status === 303 ? [first, second] : [second, first];
  assert.equal((await visit(request + '/join', accepted, {})).status, 303);
  const reflection = '모바일에서 <합계>가 잘 보였어요.';
  assert.equal((await visit(request + '/complete', accepted, { reflection })).status, 303);
  assert.equal((await visit(request + '/complete', accepted, { reflection: '두 번째 기록' })).status, 303);
  const activity = await (await visit('/activity', maker)).text();
  assert.equal((activity.match(/리뷰·테스트에 새 참가자가 있어요/g) ?? []).length, 1);
  assert.equal((activity.match(/리뷰·테스트 완료 기록이 왔어요/g) ?? []).length, 1);
  assert.ok(activity.includes('href="' + request + '"'));
  for (const cookie of [maker, accepted, admin]) {
    const page = await (await visit(request, cookie)).text();
    assert.match(page, /모바일에서 &lt;합계&gt;가 잘 보였어요/);
    assert.doesNotMatch(page, /두 번째 기록/);
  }
  for (const cookie of [null, rejected]) {
    const page = await (await visit(request, cookie)).text();
    assert.match(page, /완료 1명/);
    assert.doesNotMatch(page, /모바일에서/);
  }
});

test('closing pauses intake, and withdrawing the parent blocks every request action', async t => {
  const { member, publish, visit } = await start(t);
  const maker = await member('모집제작자');
  const participant = await member('모집참여자');
  const other = await member('모집방문자');
  const project = await publish(maker);
  const id = project.split('/').pop();
  const created = await visit('/trials/new', maker, { ...requestFields, service: id, slots: '2' });
  assert.equal(created.status, 303);
  const request = created.headers.get('location');
  assert.equal((await visit(request + '/join', participant, {})).status, 303);
  assert.equal((await visit(request + '/close', other, { state: 'closed' })).status, 403);
  assert.equal((await visit(request + '/close', maker, { state: 'closed' })).status, 303);
  assert.equal((await visit(request + '/join', other, {})).status, 409);
  assert.equal((await visit(request + '/complete', participant, { reflection: '마감 전에 참여했어요.' })).status, 303);
  assert.equal((await visit(request + '/leave', participant, {})).status, 409);
  assert.equal((await visit(request + '/close', maker, { state: 'open' })).status, 303);
  assert.equal((await visit(request + '/join', other, {})).status, 303);
  assert.equal((await visit('/account/projects/' + id + '/withdraw', maker, {})).status, 303);
  assert.equal((await visit(request)).status, 404);
  assert.equal((await visit(request + '/join', participant, {})).status, 404);
  assert.equal((await visit(request + '/complete', other, { reflection: '비공개 이후 기록' })).status, 404);
  assert.equal((await visit(request + '/leave', other, {})).status, 404);
  assert.equal((await visit(request + '/close', maker, { state: 'closed' })).status, 404);
  assert.equal((await visit('/trials/new', maker, { ...requestFields, service: id })).status, 404);
  assert.doesNotMatch(await (await visit('/trials')).text(), /모바일 정산 기능 테스트/);
});

test('participants can give up an unfinished place after sign-ups close', async t => {
  const { member, publish, visit } = await start(t);
  const maker = await member('취소테스트제작자');
  const participant = await member('참여를취소할회원');
  const other = await member('기다리던회원');
  const project = await publish(maker);
  const created = await visit('/trials/new', maker, { ...requestFields, service: project.split('/').pop() });
  assert.equal(created.status, 303);
  const request = created.headers.get('location');
  assert.equal((await visit(request + '/join', participant, {})).status, 303);
  assert.equal((await visit(request + '/close', maker, { state: 'closed' })).status, 303);
  assert.equal((await visit(request + '/leave', other, {})).status, 403);
  const detail = await (await visit(request, participant)).text();
  assert.match(detail, /참여 취소/);
  assert.equal((await visit(request + '/leave', participant, {})).status, 303);
  assert.match(await (await visit(request)).text(), /참여 0\/1명 · 완료 0명/);
  assert.equal((await visit(request + '/complete', participant, {})).status, 403);
  assert.equal((await visit(request + '/join', other, {})).status, 409);
  assert.equal((await visit(request + '/close', maker, { state: 'open' })).status, 303);
  assert.equal((await visit(request + '/join', participant, {})).status, 303);
  const activity = await (await visit('/activity', maker)).text();
  assert.equal((activity.match(/리뷰·테스트에 새 참가자가 있어요/g) ?? []).length, 1);
  assert.equal((await visit(request + '/leave', participant, {})).status, 303);
  assert.equal((await visit(request + '/join', other, {})).status, 303);
});

test('deleting a member removes their trial records and frees their reserved place', async t => {
  const { member, publish, visit } = await start(t);
  const maker = await member('삭제테스트제작자');
  const participant = await member('삭제할참여자');
  const replacement = await member('새로운참여자');
  const project = await publish(maker);
  const created = await visit('/trials/new', maker, { ...requestFields, service: project.split('/').pop() });
  assert.equal(created.status, 303);
  const request = created.headers.get('location');
  assert.equal((await visit(request + '/join', participant, {})).status, 303);
  assert.equal((await visit(request + '/complete', participant, { reflection: '나중에 지워질 소감' })).status, 303);
  assert.equal((await visit('/account/delete', participant, { password, confirm: 'yes' })).status, 303);
  const afterDelete = await (await visit(request, maker)).text();
  assert.doesNotMatch(afterDelete, /나중에 지워질 소감/);
  assert.match(afterDelete, /참여 0\/1명 · 완료 0명/);
  assert.equal((await visit(request + '/join', replacement, {})).status, 303);
  assert.equal((await visit('/account/delete', maker, { password, confirm: 'yes' })).status, 303);
  assert.equal((await visit(request)).status, 404);
});

test('moderating a reported trial hides only that trial and its participation actions', async t => {
  const { admin, member, publish, visit } = await start(t);
  const maker = await member('신고테스트제작자');
  const reporter = await member('신고테스트방문자');
  const project = await publish(maker);
  const anotherProject = await publish(maker, { ...service, title: '별도 서비스' });
  const id = project.split('/').pop();
  const created = await visit('/trials/new', maker, { ...requestFields, service: id });
  const unaffected = await visit('/trials/new', maker, { ...requestFields, service: id, title: '정상 모집' });
  assert.equal(created.status, 303);
  assert.equal(unaffected.status, 303);
  const trial = created.headers.get('location');
  const trialId = trial.split('/').pop();
  const reportPath = project + '/report?trial=' + trialId;
  assert.ok((await (await visit(trial, reporter)).text()).includes('href="' + reportPath + '"'));
  const report = await visit(reportPath, reporter);
  assert.equal(report.status, 200);
  const form = await report.text();
  assert.match(form, /모바일 정산 기능 테스트/);
  assert.ok(form.includes('action="' + reportPath + '"'));
  assert.equal((await visit(anotherProject + '/report?trial=' + trialId, reporter, { reason: '위험한 링크' })).status, 404);
  assert.equal((await visit(trial + '/join', reporter, {})).status, 303);
  const submitted = await visit(reportPath, reporter, { reason: '위험한 링크' });
  assert.equal(submitted.status, 303);
  assert.equal(submitted.headers.get('location'), trial + '?reported=1');
  assert.match(await (await visit(submitted.headers.get('location'), reporter)).text(), /신고를 접수했어요\./);
  const notice = await (await visit('/admin', admin)).text();
  assert.match(notice, /모바일 정산 기능 테스트/);
  const resolve = notice.match(/\/admin\/reports\/\d+\/resolve/)?.[0];
  assert.ok(resolve);
  assert.equal((await visit(resolve, admin, { outcome: 'hide' })).status, 303);
  assert.equal((await visit(trial)).status, 404);
  assert.equal((await visit(trial + '/complete', reporter, { reflection: '숨겨진 모집에 남기려는 소감' })).status, 404);
  assert.equal((await visit(reportPath, reporter)).status, 404);
  const serviceDetail = await visit(project);
  assert.equal(serviceDetail.status, 200);
  const details = await serviceDetail.text();
  assert.doesNotMatch(details, /모바일 정산 기능 테스트/);
  assert.match(details, /정상 모집/);
  assert.equal((await visit(unaffected.headers.get('location'))).status, 200);
  assert.doesNotMatch(await (await visit('/trials')).text(), /모바일 정산 기능 테스트/);
  assert.doesNotMatch(await (await visit('/activity', maker)).text(), /리뷰·테스트에 새 참가자가 있어요/);
});

test('reciprocal reviews are private, available after completion, and depend on the offered service staying public', async t => {
  const { admin, member, publish, visit } = await start(t);
  const maker = await member('서로리뷰제작자');
  const participant = await member('서로리뷰참여자');
  const other = await member('서로리뷰방문자');
  const project = await publish(maker);
  const offer = await publish(participant, { ...service, title: '상호 리뷰용 계산기' });
  const serviceId = project.split('/').pop();
  const offerId = offer.split('/').pop();
  const created = await visit('/trials/new', maker, { ...requestFields, service: serviceId, mode: 'review', slots: '2' });
  assert.equal(created.status, 303);
  const trial = created.headers.get('location');
  const offered = { offer_service_id: offerId };
  assert.match(await (await visit(trial, participant)).text(), /name="offer_service_id"/);
  assert.equal((await visit(trial + '/join', other, offered)).status, 422);
  assert.equal((await visit(trial + '/join', participant, offered)).status, 303);
  const pending = await (await visit(trial, maker)).text();
  assert.match(pending, /상호 리뷰용 계산기/);
  assert.doesNotMatch(pending, /name="participant_id"/);
  assert.equal((await visit(trial + '/complete', participant, { reflection: '첫 리뷰를 남겼어요.' })).status, 303);
  const ready = await (await visit(trial, maker)).text();
  const participantId = ready.match(/name="participant_id" value="(\d+)"/)?.[1];
  assert.ok(participantId);
  const feedback = { participant_id: participantId, body: '계산 결과를 복사하기 편했어요. <좋아요>' };
  assert.equal((await visit(trial + '/return-review', other, feedback)).status, 403);
  assert.equal((await visit(trial + '/return-review', participant, feedback)).status, 403);
  assert.equal((await visit('/account/projects/' + offerId + '/withdraw', participant, {})).status, 303);
  assert.equal((await visit(trial + '/return-review', maker, feedback)).status, 404);
  assert.doesNotMatch(await (await visit(trial, maker)).text(), /상호 리뷰용 계산기/);
  assert.equal((await visit('/account/projects/' + offerId + '/restore', participant, {})).status, 303);
  assert.equal((await visit(trial + '/return-review', maker, { ...feedback, body: '   ' })).status, 422);
  assert.equal((await visit(trial + '/return-review', maker, feedback)).status, 303);
  assert.equal((await visit(trial + '/return-review', maker, { ...feedback, body: '중복 답변 내용' })).status, 303);
  const activity = await (await visit('/activity', participant)).text();
  assert.equal((activity.match(/리뷰·테스트 완료 기록이 왔어요/g) ?? []).length, 1);
  assert.ok(activity.includes('href="' + trial + '"'));
  assert.doesNotMatch(activity, /계산 결과를 복사하기 편했어요/);
  for (const reader of [maker, participant]) {
    const detail = await (await visit(trial, reader)).text();
    assert.match(detail, /상호 리뷰용 계산기/);
    assert.match(detail, /계산 결과를 복사하기 편했어요\. &lt;좋아요&gt;/);
    assert.doesNotMatch(detail, /중복 답변 내용/);
  }
  for (const reader of [null, other, admin]) {
    const detail = await (await visit(trial, reader)).text();
    assert.doesNotMatch(detail, /상호 리뷰용 계산기|계산 결과를 복사하기/);
  }
  assert.equal((await visit('/account/projects/' + offerId + '/withdraw', participant, {})).status, 303);
  assert.doesNotMatch(await (await visit(trial, participant)).text(), /상호 리뷰용 계산기|계산 결과를 복사하기/);
});

test('tester recruitment rejects reciprocal review offers', async t => {
  const { member, publish, visit } = await start(t);
  const maker = await member('기능점검제작자');
  const participant = await member('기능점검참여자');
  const project = await publish(maker);
  const offer = await publish(participant);
  const created = await visit('/trials/new', maker, { ...requestFields, service: project.split('/').pop() });
  assert.equal(created.status, 303);
  const trial = created.headers.get('location');
  assert.doesNotMatch(await (await visit(trial, participant)).text(), /name="offer_service_id"/);
  assert.equal((await visit(trial + '/join', participant, { offer_service_id: offer.split('/').pop() })).status, 422);
  assert.equal((await visit(trial + '/join', participant, {})).status, 303);
});
