const modes = {
  review: { name: '리뷰', icon: 'comment' },
  test: { name: '테스트', icon: 'briefcase' }
};

function status(trial) {
  if (trial.closed_at !== null) return '모집 마감';
  return trial.joined >= trial.slots ? '정원 마감' : '모집 중';
}

function progress(trial) {
  return '참여 ' + trial.joined + '/' + trial.slots + '명 · 완료 ' + trial.completed + '명';
}

function listPath(mode, pageNumber = 1) {
  const query = new URLSearchParams();
  if (mode) query.set('mode', mode);
  if (pageNumber > 1) query.set('page', pageNumber);
  return '/trials' + (query.size ? '?' + query.toString() : '');
}

function list({ actor, trials, mode, selectedPage, pageCount }, { escape, icon }) {
  const filters = [['', '전체'], ...Object.entries(modes).map(([key, value]) => [key, value.name])];
  return '<div class="wrap feed-page"><header class="space-head"><div><h1>리뷰·테스트 모집</h1>' +
    '<p>직접 써보고 의견을 남기거나, 제작자가 요청한 기능을 테스트해요.</p></div>' +
    (actor ? '<a class="button dark" href="/trials/new">' + icon('plus') + '모집 글 쓰기</a>' : '') + '</header>' +
    '<nav class="filters" aria-label="모집 유형">' + filters.map(([key, name]) => '<a href="' + escape(listPath(key)) + '"' +
      (key === mode ? ' class="selected" aria-current="page"' : '') + '>' + name + '</a>').join('') + '</nav>' +
    (trials.length ? '<div class="post-list full-post-list">' + trials.map(trial =>
      '<article class="community-post"><a href="/trials/' + trial.id + '"><span class="topic-icon" aria-hidden="true">' +
      icon(modes[trial.mode].icon) + '</span><div class="community-post-copy"><span class="post-topic">' + modes[trial.mode].name + ' · ' +
      status(trial) + '</span><h2 class="trial-title">' + escape(trial.title) + '</h2><p>' + escape(trial.task) + '</p><span class="post-by">' +
      escape(trial.service_title) + ' · ' + progress(trial) + '</span></div></a></article>').join('') + '</div>'
      : '<div class="empty"><strong>등록된 모집 글이 없어요.</strong></div>') +
    (pageCount > 1 ? '<nav class="pagination" aria-label="모집 글 목록 페이지">' +
      (selectedPage > 1 ? '<a class="button secondary compact" href="' + escape(listPath(mode, selectedPage - 1)) + '">이전</a>' : '') +
      '<span>' + selectedPage + ' / ' + pageCount + ' 페이지</span>' +
      (selectedPage < pageCount ? '<a class="button secondary compact" href="' + escape(listPath(mode, selectedPage + 1)) + '">다음</a>' : '') +
      '</nav>' : '') + '</div>';
}

function form({ service, services = [], values = {}, error }, { escape, icon }) {
  const serviceControl = service ? '<p>서비스 <strong>' + escape(service.title) + '</strong></p>' +
    '<input type="hidden" name="service" value="' + service.id + '">' :
    '<label>서비스<select name="service" required><option value="">공개 중인 내 서비스 선택</option>' +
    services.map(item => '<option value="' + item.id + '">' + escape(item.title) + '</option>').join('') + '</select></label>';
  return '<div class="wrap narrow compose-page"><a class="back" href="/trials">' + icon('back') + '모집 목록</a>' +
    '<section class="panel"><h1>리뷰·테스트 모집 글 쓰기</h1>' +
    (!service && !services.length ? '<p class="subtle">공개 중인 내 서비스가 있으면 리뷰나 테스트 참여자를 모집할 수 있어요.</p>' +
      '<a class="button dark" href="/projects/new?kind=showcase">서비스 소개 올리기</a>' :
      '<p class="subtle">참여자가 무엇을 해보고 어떤 의견을 남기면 좋을지 적어주세요.</p>' +
      (error ? '<p class="error-note" role="alert">' + escape(error) + '</p>' : '') +
      '<form method="post" action="/trials/new" class="stack">' + serviceControl +
      '<label>모집 유형<select name="mode" required><option value="">모집 유형 선택</option>' +
      Object.entries(modes).map(([key, value]) => '<option value="' + key + '"' + (values.mode === key ? ' selected' : '') + '>' +
        value.name + '</option>').join('') + '</select></label>' +
      '<label>제목<input type="text" name="title" required maxlength="80" value="' + escape(values.title) + '"></label>' +
      '<label>요청 내용<textarea name="task" rows="5" required maxlength="800">' + escape(values.task) + '</textarea></label>' +
      '<label>모집 인원<input type="number" name="slots" required min="1" max="30" value="' + escape(values.slots) + '"></label>' +
      '<label>별도 체험 링크 (선택)<input type="url" name="url" maxlength="2048" placeholder="https://" aria-describedby="trial-url-help" value="' +
      escape(values.url) + '"></label><p class="field-hint" id="trial-url-help">비워두면 서비스에 등록된 링크를 사용해요.</p>' +
      '<div class="form-actions"><a class="button secondary" href="/trials">취소</a>' +
      '<button type="submit" class="button dark">모집 글 올리기</button></div></form>') + '</section></div>';
}

function participation({ actor, trial, participant, offerServices, publicSignup }, owner, path, escape) {
  if (owner) {
    return '<form method="post" action="' + path + '/close"><input type="hidden" name="state" value="' +
      (trial.closed_at !== null ? 'open' : 'closed') + '"><button class="button secondary" type="submit">' +
      (trial.closed_at !== null ? '모집 다시 열기' : '모집 마감하기') + '</button></form>';
  }
  if (participant) {
    if (participant.completed_at !== null) {
      return '<p><strong>완료를 기록했어요.</strong></p>' +
        (!actor.admin && participant.reflection ? '<p class="detail-description">' + escape(participant.reflection) + '</p>' : '');
    }
    return '<form method="post" action="' + path + '/complete" class="stack">' +
      '<label>한 줄 소감 (선택)<textarea name="reflection" rows="3" maxlength="500" aria-describedby="reflection-help"></textarea></label>' +
      '<p class="field-hint" id="reflection-help">소감은 제작자와 운영자가 볼 수 있어요. 이름이나 연락처 같은 개인정보는 적지 마세요.</p>' +
      '<div><button class="button dark" type="submit">완료 기록하기</button></div></form>' +
      '<form method="post" action="' + path + '/leave"><button class="text-button" type="submit">참여 취소</button></form>';
  }
  if (trial.closed_at !== null || trial.joined >= trial.slots) return '';
  if (!actor) return '<a class="button dark" href="/login?next=' + encodeURIComponent(path) + '">로그인하고 참여하기</a>' +
    (publicSignup ? '<a class="text-link" href="/signup?next=' + encodeURIComponent(path) + '">회원가입</a>' : '');
  const offerPicker = offerServices.length ? '<label>상호 리뷰를 받을 내 서비스 (선택)<select name="offer_service_id" aria-describedby="offer-help">' +
    '<option value="">상호 리뷰 없이 참여</option>' + offerServices.map(service =>
      '<option value="' + service.id + '">' + escape(service.title) + '</option>').join('') + '</select></label>' +
    '<p class="field-hint" id="offer-help">선택한 서비스와 답장은 나와 모집 제작자만 볼 수 있어요. 리뷰를 완료하면 제작자가 답장을 남길 수 있어요.</p>' : '';
  return '<form method="post" action="' + path + '/join" class="stack">' + offerPicker +
    '<div><button type="submit" class="button dark">참여하기</button></div></form>';
}

function reciprocalReviews(offers, owner, path, escape) {
  if (!offers.length) return '';
  return '<div class="comment-list"><h3>상호 리뷰</h3>' + offers.map(offer => {
    let response;
    if (offer.returned_at !== null) {
      response = '<p class="detail-description">' + escape(offer.return_review) + '</p>';
    } else if (owner && offer.completed_at !== null) {
      response = '<form method="post" action="' + path + '/return-review" class="stack">' +
        '<input type="hidden" name="participant_id" value="' + offer.user_id + '">' +
        '<label>상호 리뷰 답장<textarea name="body" rows="3" maxlength="500" required></textarea></label>' +
        '<div><button type="submit" class="button dark compact">답장 남기기</button></div></form>';
    } else {
      response = '<p class="field-hint">' + (offer.completed_at === null ? '첫 리뷰 완료 대기 중' : '제작자 답장 대기 중') + '</p>';
    }
    return '<article class="comment-item"><a class="under-link" href="/projects/' + offer.service_id + '">' +
      escape(offer.title) + '</a>' + response + '</article>';
  }).join('') + '</div>';
}

function detail(model, { escape, icon }) {
  const { actor, trial, reflections, offers, reported } = model;
  const owner = actor?.id === trial.author_id;
  const path = '/trials/' + trial.id;
  const projectPath = '/projects/' + trial.project_id;
  const destination = trial.url || projectPath + '/try';
  return '<div class="wrap narrow compose-page trial-detail"><a class="back" href="/trials">' + icon('back') + '모집 목록</a>' +
    (reported ? '<p class="success-note" role="status">신고를 접수했어요.</p>' : '') +
    '<article class="panel detail"><span class="category">' + modes[trial.mode].name + ' · ' + status(trial) + '</span>' +
    '<h1>' + escape(trial.title) + '</h1><p class="detail-meta">서비스 <a class="text-link" href="' + projectPath + '">' +
    escape(trial.service_title) + '</a></p><div class="detail-copy"><h2>요청 내용</h2><p class="detail-description">' + escape(trial.task) + '</p></div>' +
    '<div class="trial-destination"><a class="button secondary compact" href="' + escape(destination) + '" target="_blank" rel="noopener noreferrer nofollow ugc">' +
    '체험 링크 열기 ' + icon('external') + '<span class="sr-only">(새 탭)</span></a>' +
    (trial.url ? '<span class="field-hint">' + escape(new URL(trial.url).hostname) + '</span>' : '') + '</div></article>' +
    '<section class="panel comments trial-participation"><h2>참여 현황</h2><p class="subtle">' + progress(trial) + '</p>' +
    '<p class="field-hint">완료 수는 참여자가 직접 남긴 기록이에요.</p>' + participation(model, owner, path, escape) +
    reciprocalReviews(offers, owner, path, escape) +
    (reflections.length ? '<div class="comment-list"><h3>완료 소감</h3>' + reflections.map(entry =>
      '<article class="comment-item"><strong>' + escape(entry.name) + '</strong><p>' +
      (entry.reflection ? escape(entry.reflection) : '완료를 기록했어요.') + '</p></article>').join('') + '</div>' : '') +
    (actor && !owner ? '<p class="field-hint"><a href="' + projectPath + '/report?trial=' + trial.id + '">모집 글 또는 체험 링크 신고</a></p>' : '') +
    '</section></div>';
}

export function renderTrials(view, model, helpers) {
  switch (view) {
    case 'trials': return list(model, helpers);
    case 'trialForm': return form(model, helpers);
    case 'trialDetail': return detail(model, helpers);
    default: throw new Error('Unknown trial view: ' + view);
  }
}
