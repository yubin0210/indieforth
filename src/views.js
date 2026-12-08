import { brand, categories, feedbackKinds, isSpace, reportReasons, servicePlatforms, serviceStages, spaces } from './catalog.js';
import { renderMakerProfile } from './maker-profile-views.js';
import { makerWorkStatus } from './maker-work.js';
import { renderTrials } from './trial-views.js';

const icons = {
  logo: '<path d="m13 3-8 10h6l-1 8 9-11h-6l1-7Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  grid: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>',
  briefcase: '<rect x="3.5" y="7.5" width="17" height="12" rx="2"/><path d="M9 7.5V5h6v2.5m-11.5 5h17"/>',
  sparkle: '<path d="M12 3v4m0 10v4M3 12h4m10 0h4M6 6l3 3m6 6 3 3m0-12-3 3m-6 6-3 3"/>',
  dots: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  comment: '<path d="M5 17.5 3.5 21l5-1.5a9 9 0 1 0-3.5-2Z"/>',
  external: '<path d="M13 5h6v6m0-6-9 9m7 0v4H6V7h4"/>',
  back: '<path d="m13 5-7 7 7 7m-7-7h13"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  pin: '<path d="M19 9.5c0 5-7 11-7 11s-7-6-7-11a7 7 0 0 1 14 0Z"/><circle cx="12" cy="9.5" r="2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 4.5 4.5"/>',
  home: '<path d="m3.5 11 8.5-7.5 8.5 7.5M6.5 9.5V20h11V9.5M10 20v-6h4v6"/>',
  code: '<path d="m8.5 7-5 5 5 5m7-10 5 5-5 5m-2-12-3 14"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="m4 16 4.5-4.5 4 4 2.5-2.5 5 5"/><circle cx="15" cy="9" r="1.2"/>',
  link: '<path d="m9 15 6-6m-6-1 2.5-2.5a4 4 0 0 1 5.7 5.7l-2.4 2.4m-5.4-3.3L7 12.7a4 4 0 0 0 5.7 5.7l2.4-2.4"/>',
  flag: '<path d="M5 21V4m0 1c5-3.5 8 3 14 0v9c-6 3-9-3.5-14 0"/>',
  forward: '<path d="M5 12h14m-6-6 6 6-6 6"/>'
};

function icon(name) {
  return '<svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
}

function escape(value = '') {
  return String(value ?? '').replace(/[&<>"']/g, symbol => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[symbol]);
}

const date = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' });
const operationDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' });
const operationLabels = {
  'invite.created': '초대 링크 발급',
  'invite.revoked': '초대 링크 취소',
  'report.dismissed': '신고 검토 완료',
  'report.hidden': '신고 처리 · 콘텐츠 숨김',
  'project.hidden': '게시글 숨김',
  'project.restored': '게시글 숨김 해제',
  'comment.hidden': '댓글 숨김'
};
const spaceOf = kind => isSpace(kind) ? spaces[kind] : spaces.showcase;
const categoryOf = (category, kind) => spaceOf(kind).topics[category] ?? categories.other;

function options(labels, value, placeholder) {
  return '<option value="">' + placeholder + '</option>' + Object.entries(labels).map(([key, label]) =>
    '<option value="' + key + '"' + (value === key ? ' selected' : '') + '>' + label + '</option>').join('');
}

function authorName(author) {
  return author.has_profile ? '<a class="text-link" href="/members/' + author.author_id + '">' + escape(author.name) + '</a>' :
    '<strong>' + escape(author.name) + '</strong>';
}

function serviceLabels(project) {
  return [servicePlatforms[project.platform], serviceStages[project.stage]].filter(Boolean)
    .map(label => '<span class="service-label">' + escape(label) + '</span>').join('');
}

function logo() {
  return '<a class="brand" href="/" aria-label="' + brand.korean + ' 홈"><span class="brand-mark">' + icon('logo') +
    '</span><span lang="en">' + brand.name + '</span></a>';
}

function header({ actor, publicRead, publicSignup, kind, project, values, trialPage, unread }) {
  const active = kind || project?.kind || values?.kind;
  const nav = publicRead || actor ? '<nav class="space-nav" aria-label="주 메뉴">' +
    Object.entries(spaces).map(([key, space]) => '<a href="' + space.path + '"' + (active === key ? ' aria-current="page"' : '') + '>' +
      space.name + '</a>').join('') + '<a href="/trials"' + (trialPage ? ' aria-current="page"' : '') + '>테스터 모집</a></nav>' : '';
  const actions = '<nav class="top-nav" aria-label="계정 메뉴">' +
    (!actor ? '<a class="nav-login" href="/login">로그인</a>' : '') +
    (!actor && publicSignup ? '<a class="button compact dark" href="/signup">회원가입</a>' :
      publicRead || actor ? '<a class="button compact dark" href="/write">' + icon('plus') + '글쓰기</a>' : '') +
    (actor ? '<details class="account"><summary aria-label="계정 메뉴 · ' + escape(actor.name) +
    (unread ? ' · 새 소식 ' + unread : '') + '"><span class="avatar" aria-hidden="true">' + escape(Array.from(actor.name)[0]) +
    (unread ? '<span class="unread-dot"></span>' : '') + '</span><span class="account-name">' + escape(actor.name) + '</span>' + icon('chevron') + '</summary>' +
    '<div class="account-menu">' + (actor.admin ? '<a href="/admin">초대 및 운영</a>' : '') +
    '<a href="/account">내 글과 계정</a>' +
    '<a href="/account/profile">메이커 프로필</a>' +
    '<a href="/following">팔로우한 메이커</a>' +
    '<a href="/activity">알림' + (unread ? ' ' + unread : '') + '</a>' +
    '<form method="post" action="/logout"><button type="submit">로그아웃</button></form></div></details>' : '') + '</nav>';
  return '<header class="topbar"><div class="wrap topbar-inner">' + logo() + nav + actions + '</div></header>';
}

function layout(title, model, body) {
  const fullTitle = title ? title + ' · ' + brand.name : brand.name + ' · AI 메이커 커뮤니티';
  const description = model.project?.description ?? '직접 만든 서비스, 함께 읽을 AI 소식, 바이브코딩으로 혼자 만드는 사람들의 이야기.';
  const canonical = model.canonical && model.publicOrigin + model.canonical;
  const metadata = model.publicRead && canonical ? '<link rel="canonical" href="' + escape(canonical) +
    '"><meta property="og:site_name" content="' + brand.name + '"><meta property="og:url" content="' + escape(canonical) + '"><meta property="og:title" content="' + escape(fullTitle) +
    '"><meta property="og:description" content="' + escape(description.slice(0, 150)) + '"><meta property="og:image" content="' +
    escape(model.publicOrigin + (model.project?.has_image ? '/projects/' + model.project.id + '/image' : '/community.webp')) + '">' : '';
  return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + escape(fullTitle) + '</title><meta name="description" content="' + escape(description.slice(0, 150)) + '">' + metadata +
    '<meta name="theme-color" content="#ffffff"><link rel="icon" href="/favicon.svg" type="image/svg+xml">' +
    '<link rel="stylesheet" href="/style.css?v=4"><script defer src="/client.js"></script></head><body>' +
    '<a class="skip-link" href="#main">본문으로 바로가기</a>' + header(model) + '<main id="main" tabindex="-1">' + body + '</main>' +
    '<footer class="footer"><div class="wrap footer-inner"><div class="footer-brand">' + logo() +
    '</div><nav class="footer-nav" aria-label="서비스 정보">' +
    '<a href="/about">이용 안내</a><a href="/guidelines">게시 기준</a><a href="/privacy">개인정보 안내</a>' +
    (model.supportEmail ? '<a href="mailto:' + escape(model.supportEmail) + '">문의하기</a>' : '') + '</nav></div></footer></body></html>';
}

function notice(content) {
  return content ? '<p class="error-note" role="alert">' + escape(content) + '</p>' : '';
}

function success(content) {
  return content ? '<p class="success-note" role="status">' + escape(content) + '</p>' : '';
}

function auth(view, model) {
  const joining = view === 'join';
  const signingUp = view === 'signup';
  const registering = joining || signingUp;
  const recovering = view === 'recover';
  const freshPassword = registering || recovering;
  const name = joining ? '초대받으셨군요!' : signingUp ? '회원가입' : recovering ? '비밀번호 재설정' : '다시 만나 반가워요.';
  const subtitle = registering ? '닉네임과 비밀번호를 정하면 바로 참여할 수 있어요.' :
    recovering ? '저장해 둔 복구 코드와 새 비밀번호를 입력해주세요.' : '닉네임과 비밀번호로 로그인하세요.';
  const formPath = joining ? '/join/' + model.code : signingUp ? '/signup' : recovering ? '/recover' : '/login';
  const buttonLabel = joining ? '초대 수락하기' : signingUp ? '가입하기' : recovering ? '새 비밀번호 저장' : '로그인';
  const nextQuery = model.next && model.next !== '/' ? '?next=' + encodeURIComponent(model.next) : '';
  const feedback = model.recovered ? '비밀번호를 다시 설정했어요.' : model.closed ? '계정 탈퇴가 완료됐어요.' : '';
  return '<div class="wrap auth-layout"><div class="auth-art"><div class="auth-art-copy"><span>AI 메이커 커뮤니티</span><p>만드는 사람들의<br>다음 작업실.</p></div><img src="/community.webp" alt="" width="800" height="600"></div>' +
    '<section class="auth-card"><h1>' + name + '</h1><p class="subtle">' + subtitle + '</p>' + notice(model.error) + success(feedback) +
    '<form method="post" class="stack" action="' + formPath + '">' +
    (nextQuery ? '<input type="hidden" name="next" value="' + escape(model.next) + '">' : '') +
    '<label>닉네임<input name="name" maxlength="24" required autocomplete="username" value="' + escape(model.name) + '"></label>' +
    (recovering ? '<label>복구 코드<input name="code" required maxlength="64" autocomplete="off" spellcheck="false"></label>' : '') +
    '<label>' + (recovering ? '새 비밀번호' : '비밀번호') + '<input type="password" name="password" required maxlength="128"' +
    (freshPassword ? ' minlength="10" autocomplete="new-password" aria-describedby="password-hint"></label><p class="field-hint" id="password-hint">10자 이상으로 정해주세요.</p>' : ' autocomplete="current-password"></label>') +
    (registering ? '<p class="field-hint">가입하기 전에 <a href="/privacy">개인정보 안내</a>와 <a href="/guidelines">게시 기준</a>을 확인해주세요.</p>' : '') +
    '<button class="button dark" type="submit">' + buttonLabel + '</button></form>' +
    (freshPassword ? '<a class="under-link" href="/login' + nextQuery + '">' + (signingUp ? '이미 계정이 있나요? 로그인' : '로그인으로 돌아가기') + '</a>' :
      '<div class="auth-links"><a href="/recover">비밀번호를 잊었어요</a>' +
      (model.publicSignup ? '<a href="/signup' + nextQuery + '">회원가입</a>' : '') +
      (model.publicRead ? '<a href="/">홈 둘러보기</a>' : '') + '</div>') +
    '</section></div>';
}

const covers = {
  receipt: '<div class="cover-paper"><b>¥ <span>₩</span></b><i></i><i></i><i></i></div><span class="cover-spark">' + icon('sparkle') + '</span>',
  map: '<div class="cover-map"><i></i><i></i><i></i><span>' + icon('pin') + '</span><em>' + icon('pin') + '</em></div>',
  board: '<div class="cover-board"><i></i><i></i><i></i><b></b><b></b></div>',
  code: '<div class="cover-code"><b>• • •</b><i></i><i></i><i></i><i></i></div>',
  photo: '<div class="cover-photo"><i></i><b></b><em></em></div>',
  keys: '<div class="cover-keys"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>'
};

function cover(project, detail = false) {
  if (project.has_image) return '<div class="cover cover-upload"><img src="/projects/' + project.id + '/image" alt="' +
    (detail ? escape(project.title + ' 대표 이미지') : '') + '" loading="lazy"></div>';
  const known = Object.hasOwn(covers, project.cover);
  const kind = known ? project.cover : project.category;
  return '<div class="cover cover-' + escape(kind) + '" aria-hidden="true">' + (known ? covers[kind] : '<span class="cover-symbol">' + icon(categoryOf(project.category, project.kind).icon) + '</span>') + '</div>';
}

function card(project) {
  const label = categoryOf(project.category, project.kind).label;
  const titleId = 'post-title-' + project.id;
  return '<article class="project-card"><a class="card-link" href="/projects/' + project.id + '" aria-labelledby="' + titleId + '">' + cover(project) +
    '<div class="card-content"><div class="content-labels"><span class="category category-' + escape(project.category) + '">' + label + '</span>' +
    serviceLabels(project) + '</div><h3 id="' + titleId + '">' + escape(project.title) + '</h3>' +
    '<p class="card-use">' + escape(project.use_case) + '</p>' +
    '<div class="card-footer"><span class="card-by"><span class="avatar small" aria-hidden="true">' + escape(Array.from(project.name)[0]) + '</span>' + escape(project.name) + '</span><span class="card-count" aria-label="댓글 ' + project.comment_count + '개">' + icon('comment') + project.comment_count + '</span></div></div></a></article>';
}

function postRow(post) {
  const topic = categoryOf(post.category, post.kind);
  const titleId = 'post-title-' + post.id;
  const status = makerWorkStatus(post);
  return '<article class="community-post"><a href="/projects/' + post.id + '" aria-labelledby="' + titleId + '"><span class="topic-icon topic-' + post.kind + '">' +
    icon(topic.icon) + '</span><div class="community-post-copy"><span class="post-topic">' + topic.label + '</span>' +
    (status ? '<span class="work-status">' + status + '</span>' : '') + '<h3 id="' + titleId + '">' +
    escape(post.title) + '</h3><p>' + escape(post.description) + '</p><span class="post-by">' + escape(post.name) + ' · ' +
    date.format(post.created_at) + '</span></div><span class="card-count" aria-label="댓글 ' + post.comment_count +
    '개">' + icon('comment') + post.comment_count + '</span></a></article>';
}

function searchBox(search, placeholder) {
  return '<div class="search-box">' + icon('search') + '<label class="sr-only" for="community-search">게시글 검색</label>' +
    '<input type="search" id="community-search" name="q" value="' + escape(search) + '" maxlength="80" placeholder="' + placeholder +
    '"><button class="button compact" type="submit">검색</button></div>';
}

function emptySpace(kind) {
  const space = spaceOf(kind);
  const message = kind === 'lounge' ? '첫 이야기를 남겨보세요.' : '아직 올라온 글이 없어요.';
  return '<div class="empty"><strong>' + message + '</strong>' +
    '<a class="button secondary compact" href="/projects/new?kind=' + kind + '">' +
    space.write + '</a></div>';
}

function home({ groups }) {
  const [services, news, lounge] = groups;
  const section = (group, id, render, limit, panelClass) => {
    const space = spaces[group.kind];
    return '<section class="home-section ' + panelClass + '" aria-labelledby="' + id + '"><header class="section-head"><h2 id="' + id + '">' +
      space.title + '</h2><a class="section-link" href="' + space.path + '" aria-label="' + space.name + ' 전체 보기">전체 보기' + icon('forward') + '</a></header>' +
      (group.projects.length ? '<div class="' + (group.kind === 'showcase' ? 'card-grid' : 'post-list') + '">' +
      group.projects.slice(0, limit).map(render).join('') + '</div>' : emptySpace(group.kind)) + '</section>';
  };
  return '<div class="wrap community-home"><section class="community-hero" aria-labelledby="hero-title">' +
    '<img src="/community.webp" alt="" width="900" height="675" fetchpriority="high"><div class="community-hero-copy">' +
    '<p class="hero-label">바이브코딩 메이커 커뮤니티</p><h1 id="hero-title">혼자 만들고,<br><span>함께 키워요.</span></h1>' +
    '<p class="hero-description">혼자 개발하며 겪은 고민을 나누고, <br>서로의 서비스와 발견을 응원해요.</p>' +
    '<div class="hero-actions"><a class="button dark" href="/makers?focus=help">도움 요청 보기</a><a class="button hero-secondary" href="/services">서비스 둘러보기</a></div>' +
    '</div></section><form class="home-search" action="/" method="get">' + searchBox('', '서비스, AI 소식, 메이커 이야기 검색') + '</form>' +
    '<div class="community-columns">' + section(lounge, 'home-makers', postRow, 3, 'makers-section') +
    section(services, 'home-services', card, 2, 'services-section') +
    section(news, 'home-news', postRow, 3, 'news-section') + '</div></div>';
}

function feed({ projects, selection, search, sort, platform, stage, focus, total, currentPage, pageCount, kind }) {
  const space = isSpace(kind) ? spaces[kind] : null;
  const base = space?.path ?? '/';
  const filters = [['', { label: '전체' }], ...Object.entries(space?.topics ?? categories)];
  const link = (category, page = 1, workFilter = focus) => {
    const parameters = new URLSearchParams();
    if (category) parameters.set('category', category);
    if (search) parameters.set('q', search);
    if (sort) parameters.set('sort', sort);
    if (platform) parameters.set('platform', platform);
    if (stage) parameters.set('stage', stage);
    if (workFilter) parameters.set('focus', workFilter);
    if (page > 1) parameters.set('page', page);
    if (!space && !parameters.size) parameters.set('q', '');
    return escape(base + (parameters.size ? '?' + parameters : ''));
  };
  const title = search ? '검색 결과' : space?.title ?? '전체 글';
  const cards = kind === 'showcase';
  const sortControl = '<label><span class="sr-only">정렬 순서</span><select name="sort">' +
    options(cards ? { discussed: '댓글 많은 순', visited: '열기 많은 순' } : { discussed: '댓글 많은 순' }, sort, '최신순') + '</select></label>';
  const applyFilters = '<button type="submit" class="button secondary compact">적용</button>';
  return '<div class="wrap feed-page"><section class="feed" aria-labelledby="feed-title"><header class="space-head"><div>' +
    '<h1 id="feed-title">' + title + '</h1><p>' + (search ? '<strong>' + escape(search) + '</strong> 검색 결과 ' + total + '건' :
      space?.description ?? '서비스, AI 소식, 메이커 라운지를 한 번에 검색해요.') +
    '</p></div>' + (space ? '<a class="button dark" href="/projects/new?kind=' + kind + '">' + icon('plus') + space.write + '</a>' : '') + '</header>' +
    '<form class="discovery-form" action="' + base + '" method="get">' + (selection ? '<input type="hidden" name="category" value="' + selection + '">' : '') +
    (focus ? '<input type="hidden" name="focus" value="' + focus + '">' : '') +
    searchBox(search, '이 공간의 게시글 검색') +
    (cards ? '<div class="service-filters"><label><span class="sr-only">사용 환경</span><select name="platform">' + options(servicePlatforms, platform, '모든 환경') +
      '</select></label><label><span class="sr-only">공개 단계</span><select name="stage">' + options(serviceStages, stage, '모든 단계') +
      '</select></label>' + sortControl + applyFilters + '</div>' : '<div class="sort-control">' + sortControl + applyFilters + '</div>') + '</form>' +
    (kind === 'lounge' ? '<nav class="filters work-filters" aria-label="도움 요청 상태">' +
      Object.entries({ '': '모든 이야기', help: '도움 요청', resolved: '공개된 결과' }).map(([key, label]) => '<a href="' +
        link(selection, 1, key) + '"' + (focus === key ? ' class="selected" aria-current="true"' : '') + '>' + label + '</a>').join('') + '</nav>' : '') +
    (space || selection ? '<nav class="filters" aria-label="주제">' + filters.map(([key, value]) => '<a href="' + link(key) + '"' +
      (selection === key ? ' class="selected" aria-current="true"' : '') + '>' + value.label + '</a>').join('') + '</nav>' : '') +
    (projects.length ? '<div class="' + (cards ? 'card-grid' : 'post-list full-post-list') + '">' + projects.map(cards ? card : postRow).join('') + '</div>' :
      search || selection || platform || stage || focus ? '<div class="empty"><strong>조건에 맞는 글이 없어요.</strong><a class="button secondary compact" href="' + base +
        '">조건 초기화</a></div>' : emptySpace(kind || 'showcase')) +
    (pageCount > 1 ? '<nav class="pagination" aria-label="게시글 목록 페이지">' +
      (currentPage > 1 ? '<a class="button secondary compact" href="' + link(selection, currentPage - 1) + '">이전</a>' : '') +
      '<span aria-current="page">' + currentPage + ' / ' + pageCount + '</span>' +
      (currentPage < pageCount ? '<a class="button secondary compact" href="' + link(selection, currentPage + 1) + '">다음</a>' : '') + '</nav>' : '') +
    '</section></div>';
}

function write() {
  return '<div class="wrap compose-page"><a class="back" href="/">' + icon('back') + '홈으로</a>' +
    '<header class="space-head"><div><h1>어떤 글을 쓸까요?</h1></div></header><div class="write-grid">' +
    Object.entries(spaces).map(([kind, space]) => '<a class="panel write-choice" href="/projects/new?kind=' + kind +
      '"><span class="topic-icon topic-' + kind + '">' + icon(space.icon) + '</span><h2>' + space.write + '</h2><p>' +
      space.description + '</p><span class="write-arrow" aria-hidden="true">' + icon('forward') + '</span></a>').join('') + '</div></div>';
}

function projectForm({ values = {}, error, id, ownedServices }) {
  const kind = values.kind ?? 'showcase';
  const space = spaceOf(kind);
  const service = kind === 'showcase';
  const news = kind === 'news';
  const title = id ? '글 수정' : space.write;
  const action = id ? '/projects/' + id + '/edit' : '/projects';
  const back = id ? '/projects/' + id : '/write';
  const hint = service ? '무엇을 만들었고 언제 쓰면 좋을지 알려주세요.' : news ?
    '원문을 링크하고 무엇이 흥미로웠는지 적어주세요.' : '만들면서 겪은 일이나 함께 이야기해보고 싶은 주제를 적어주세요.';
  return '<div class="wrap narrow"><a class="back" href="' + back + '">' + icon('back') + (id ? '글로 돌아가기' : '글 유형 고르기') + '</a>' +
    '<section class="panel editorial-form"><h1>' + title + '</h1><p class="subtle">' + hint + '</p>' + notice(error) +
    '<form method="post" action="' + action + '" enctype="multipart/form-data" class="stack"><input type="hidden" name="kind" value="' + kind + '">' +
    '<label>' + (service ? '서비스 제목' : '제목') + '<input name="title" required maxlength="80" value="' + escape(values.title) + '"></label>' +
    '<label>' + (service ? '짧은 소개' : '본문') + '<textarea name="description" rows="' + (service ? 4 : 8) + '" required maxlength="' +
    (service ? 600 : 4000) + '">' + escape(values.description) + '</textarea></label>' +
    (service ? '<label>이런 상황에 써보세요<input name="useCase" required maxlength="120" placeholder="친구들과 여행 경비를 정산할 때" value="' + escape(values.use_case) + '"></label>' : '') +
    (service ? '<div class="form-pair"><label>사용 환경<select name="platform">' + options(servicePlatforms, values.platform, '선택 안 함') +
      '</select></label><label>공개 단계<select name="stage">' + options(serviceStages, values.stage, '선택 안 함') + '</select></label></div>' : '') +
    (kind === 'lounge' ? '<label>도움받고 싶은 질문 <span class="field-hint">선택 · 질문을 적으면 제안을 골라 실행 결과를 남길 수 있어요.</span>' +
      '<textarea name="question" rows="2" maxlength="240" placeholder="이번 주에 어떤 결정을 내리고 싶나요?">' + escape(values.question) + '</textarea></label>' : '') +
    (ownedServices.length ? '<label>관련 서비스<select name="service"><option value="">연결 안 함</option>' +
      ownedServices.map(item => '<option value="' + item.id + '"' + (String(values.service ?? '') === String(item.id) ? ' selected' : '') + '>' +
        escape(item.title) + (item.private ? ' · 비공개' : '') + '</option>').join('') + '</select></label>' : '') +
    '<label>' + (service ? '사용 상황' : '주제') + '<select name="category" required><option value="">선택해주세요</option>' + Object.entries(space.topics).map(([key, value]) =>
      '<option value="' + key + '"' + (values.category === key ? ' selected' : '') + '>' + value.label + '</option>').join('') + '</select></label>' +
    '<label>' + (service ? '체험 또는 저장소 링크' : news ? '원문 링크' : '참고 링크 (선택)') + '<input name="url" type="url"' + (kind === 'lounge' ? '' : ' required') +
    ' maxlength="2048" placeholder="https://" value="' + escape(values.url) + '"></label>' +
    '<div class="upload-box"><label>' + icon('image') + ' 대표 이미지 <span class="field-hint">선택</span><input name="image" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="image-help" data-cover-input></label>' +
    '<p class="field-hint" id="image-help">PNG, JPEG 또는 WebP · 최대 2MB</p><img class="upload-preview" alt="선택한 이미지 미리보기" data-cover-preview hidden>' +
    (values.has_image ? '<label class="checkbox"><input type="checkbox" name="removeImage" value="yes">현재 대표 이미지 제거</label>' : '') + '</div>' +
    '<div class="form-actions"><a class="button secondary" href="' + back + '">취소</a><button class="button dark" type="submit">' +
      (id ? '수정 저장' : '게시하기') + '</button></div></form></section></div>';
}

function commentForm(project, parent, model) {
  const reply = Boolean(parent);
  const active = String(parent ?? '') === String(model.replyParent ?? '');
  return '<form class="comment-form" method="post" action="/projects/' + project.id + '/comments">' +
    (reply ? '<input type="hidden" name="parent" value="' + parent + '">' : '') +
    (!reply && project.kind === 'showcase' ? '<label class="feedback-kind">피드백 유형<select name="feedback">' +
      options(feedbackKinds, model.commentFeedback, '일반 의견') + '</select></label>' : '') +
    (active ? notice(model.commentError) : '') + '<label><span class="sr-only">' + (reply ? '답글 내용' : '댓글 내용') +
    '</span><textarea name="body" required maxlength="600" rows="3" placeholder="' + (reply ? '답글을 남겨보세요.' :
      project.kind === 'showcase' ? '써보고 느낀 점이나 궁금한 점을 남겨보세요.' : '내 생각이나 경험을 나눠보세요.') + '">' +
    (active ? escape(model.commentBody) : '') + '</textarea></label><button class="button compact dark" type="submit">' + (reply ? '답글 등록' : '댓글 남기기') + '</button></form>';
}

function commentItem(comment, project, model) {
  const byAnotherMember = model.actor?.id === project.author_id && comment.author_id !== project.author_id && !comment.parent_id;
  const projectPath = '/projects/' + project.id;
  const work = model.work;
  return '<article class="comment-item" id="comment-' + comment.id + '"><div class="comment-by"><span class="avatar small" aria-hidden="true">' +
    escape(Array.from(comment.name)[0]) + '</span>' + authorName(comment) + (comment.author_id === project.author_id ?
      '<span class="author-tag">' + (project.kind === 'showcase' ? '제작자' : '글쓴이') + '</span>' : '') +
    '<time datetime="' + new Date(comment.created_at).toISOString() + '">' + date.format(comment.created_at) + '</time></div>' +
    (comment.feedback_kind ? '<span class="service-label">' + escape(feedbackKinds[comment.feedback_kind]) + '</span>' : '') +
    (comment.applied_at ? '<span class="work-status">반영했어요</span>' : '') +
    (work?.chosen_comment_id === comment.id ? '<span class="work-status">선택한 제안</span>' : '') + '<p>' + escape(comment.body) + '</p>' +
    (byAnotherMember && work?.question && !work.result_at && work.chosen_comment_id !== comment.id ?
      '<form class="inline comment-action" method="post" action="' + projectPath + '/choose"><button name="comment" value="' + comment.id +
      '" class="text-link" type="submit">이 제안 실행하기</button></form>' : '') +
    (byAnotherMember && project.kind === 'showcase' ?
      '<form class="inline comment-action" method="post" action="' + projectPath + '/feedback"><input type="hidden" name="comment" value="' +
      comment.id + '"><button name="applied" value="' + Number(!comment.applied_at) + '" class="text-link" type="submit">' +
      (comment.applied_at ? '반영 표시 취소' : '반영 표시') + '</button></form>' : '') +
    (model.actor?.admin ? '<form class="inline comment-action" method="post" action="/admin/comments/' + comment.id + '/hide"><button class="text-button" type="submit">댓글 숨기기</button></form>' :
      model.actor && model.actor.id !== comment.author_id ? '<a class="text-link comment-action" href="/projects/' + project.id + '/report/' + comment.id + '">신고</a>' : '') + '</article>';
}

function workPanel(work, path, owner) {
  if (!work?.question) return '';
  return '<section class="panel work-panel" id="maker-work"><div class="section-head"><h2>이번 주 해결할 일</h2><span class="work-status">' +
    makerWorkStatus(work) + '</span></div><p class="detail-description">' + escape(work.question) + '</p>' +
    (work.chosen_comment_id ? '<a class="text-link" href="#comment-' + work.chosen_comment_id + '">선택한 제안 보기</a>' : '') +
    (work.result_at ? '<h3>실행 결과</h3><p class="detail-description">' + escape(work.result) + '</p>' : '') +
    (owner && (work.chosen_comment_id || work.result_at) ?
      '<details' + (work.result_at ? '' : ' open') + '><summary>' + (work.result_at ? '결과 수정' : '실행한 일 기록하기') +
      '</summary><form method="post" action="' + path + '/outcome" class="stack"><label>무엇을 해봤고, 무엇을 배웠나요?<textarea name="result" rows="4" maxlength="1600" required>' +
      escape(work.result) + '</textarea></label><div><button class="button compact dark" type="submit">' +
      (work.result_at ? '결과 수정 저장' : '결과 공개하기') + '</button></div></form></details>' : '') + '</section>';
}

function serviceStory(project, related, similar, owner) {
  return (related.length || owner ? '<section class="panel work-panel"><div class="section-head"><h2>만들어 온 과정</h2>' +
    (owner ? '<a class="text-link" href="/projects/new?kind=lounge&amp;service=' + project.id + '">기록 남기기</a>' : '') +
    '</div>' + (related.length ? '<ul class="linked-list">' + related.map(entry => '<li><a href="/projects/' + entry.id + '">' +
    '<span class="service-label">' + (entry.result_at ? '실행 결과' : spaceOf(entry.kind).name) + '</span><strong>' +
    escape(entry.title) + '</strong></a></li>').join('') + '</ul>' : '<p class="subtle">공개한 개발 기록이 아직 없어요.</p>') + '</section>' : '') +
    (similar.length ? '<section class="panel work-panel"><h2>함께 볼 서비스</h2><ul class="linked-list">' + similar.map(entry =>
      '<li><a href="/projects/' + entry.id + '"><strong>' + escape(entry.title) + '</strong><span>' + escape(entry.use_case) +
      '</span></a></li>').join('') + '</ul></section>' : '');
}

function serviceTrials(project, trials, owner) {
  if (!trials.length && !owner) return '';
  return '<section class="panel work-panel"><div class="section-head"><h2>리뷰·테스트 모집</h2>' +
    (owner ? '<a class="text-link" href="/trials/new?service=' + project.id + '">모집 열기</a>' : '') +
    '</div>' + (trials.length ? '<ul class="linked-list">' + trials.map(trial => '<li><a href="/trials/' + trial.id + '">' +
    '<span class="service-label">' + (trial.mode === 'review' ? '리뷰' : '테스트') + '</span><strong>' + escape(trial.title) +
    '</strong><span>' + (trial.closed_at ? '모집 종료' : '참가 ' + trial.joined + '/' + trial.slots) + ' · 완료 ' + trial.completed +
    '</span></a></li>').join('') + '</ul>' : '<p class="subtle">해볼 일과 정원을 적어 참여자를 모아보세요.</p>') + '</section>';
}

function detail(model) {
  const { actor, project, comments, work, related, similar, trials } = model;
  const owner = actor?.id === project.author_id;
  const service = project.kind === 'showcase';
  const canReply = actor && (owner || !service);
  const space = spaceOf(project.kind);
  const category = categoryOf(project.category, project.kind);
  const projectPath = '/projects/' + project.id;
  const shareUrl = model.publicOrigin + projectPath;
  const roots = [];
  const repliesByParent = new Map();
  for (const comment of comments) {
    if (!comment.parent_id) {
      roots.push(comment);
    } else {
      if (!repliesByParent.has(comment.parent_id)) repliesByParent.set(comment.parent_id, []);
      repliesByParent.get(comment.parent_id).push(comment);
    }
  }
  return '<div class="wrap detail-page"><a class="back" href="' + space.path + '">' + icon('back') + space.title + '</a><div class="detail-grid"><article class="panel detail">' +
    '<div class="content-labels"><span class="category category-' + escape(project.category) + '">' + category.label + '</span>' +
    (service ? serviceLabels(project) : '') + '</div><h1>' + escape(project.title) + '</h1><div class="detail-meta">' +
    '<span class="avatar small" aria-hidden="true">' + escape(Array.from(project.name)[0]) + '</span>' + authorName(project) + '<time datetime="' +
    new Date(project.created_at).toISOString() + '">' + date.format(project.created_at) + '</time>' + (owner ? '<a class="under-link" href="/projects/' + project.id + '/edit">글 수정</a>' : '') + '</div>' +
    (service || project.has_image ? cover(project, true) : '') + '<div class="detail-copy">' + (service ? '<h2>서비스 소개</h2>' : '') +
    '<p class="detail-description">' + escape(project.description) + '</p></div></article>' + workPanel(work, projectPath, owner) +
    '<aside class="panel detail-sidebar" id="service-actions" aria-label="관련 링크와 공유">' +
    (service ? '<div class="usage"><strong>' + icon(category.icon) + ' 이런 상황에 써보세요</strong><p>' + escape(project.use_case) + '</p></div>' : '') +
    (work?.service_id ? '<div class="usage"><strong>관련 서비스</strong><a href="/projects/' + work.service_id + '">' +
      escape(work.service_title) + '</a></div>' : '') +
    (project.url ? '<a class="button dark" target="_blank" rel="noopener noreferrer nofollow ugc" href="' + projectPath + '/try">' +
      (service ? '서비스 써보기' : project.kind === 'news' ? '원문 보기' : '참고 링크 열기') + ' ' + icon('external') +
      '<span class="sr-only"> (새 탭)</span></a><span class="destination">' + escape(new URL(project.url).hostname) + '</span>' : '') +
    (service ? '<div class="service-actions"><p>응원 ' + project.support_count + ' · 회원 링크 열기 ' + project.open_count + '</p>' +
      (actor && !owner ? '<form method="post" action="' + projectPath + '/support"><button name="enabled" value="' +
        Number(!project.supported) + '" aria-pressed="' + Boolean(project.supported) + '" class="button secondary compact" type="submit">응원해요</button></form>' : '') + '</div>' : '') +
    (model.publicRead ? '<details class="share-box"><summary>' + icon('link') + '공유하기</summary><div class="copy-row"><input readonly aria-label="게시글 공유 주소" value="' +
      escape(shareUrl) + '"><button class="button secondary compact" type="button" data-copy="' + escape(shareUrl) + '">복사</button></div></details>' : '') +
    (actor?.admin ? '<form method="post" action="/admin/projects/' + project.id + '/hide"><button class="text-button" type="submit">게시물 숨기기</button></form>' :
      actor && !owner ? '<a class="text-link project-report" href="' + projectPath + '/report">' + icon('flag') + '게시물 신고</a>' : '') +
    '</aside>' +
    (service ? serviceTrials(project, trials, owner) : '') +
    '<section class="panel comments" id="discussion" aria-labelledby="comments-title"><h2 id="comments-title">' + (service ? '피드백' : '댓글') + ' <span>' + roots.length + '</span></h2>' +
    (model.reported ? success('신고를 접수했어요. 운영자가 내용을 확인할게요.') : '') +
    (actor ? commentForm(project, null, model) : '<div class="guest-comment"><p>로그인하면 대화에 참여할 수 있어요.</p>' +
      '<a class="button secondary compact" href="/login?next=' + encodeURIComponent(projectPath + (model.publicSignup ? '#discussion' : '')) +
      '">로그인하고 댓글 쓰기</a>' + (model.publicSignup ? '<a class="text-link" href="/signup?next=' +
      encodeURIComponent(projectPath + '#discussion') + '">회원가입</a>' : '') + '</div>') +
    (roots.length ? '<div class="comment-list">' + roots.map(comment => {
      const replies = repliesByParent.get(comment.id) ?? [];
      const open = String(comment.id) === String(model.replyParent);
      return '<div class="comment-thread">' + commentItem(comment, project, model) +
        (replies.length ? '<div class="replies">' + replies.map(reply => commentItem(reply, project, model)).join('') + '</div>' : '') +
        (canReply ? '<details class="reply-form"' + (open ? ' open' : '') + '><summary>답글 달기</summary>' + commentForm(project, comment.id, model) + '</details>' : '') + '</div>';
    }).join('') + '</div>' : '<p class="muted empty-comments">아직 댓글이 없어요.</p>') + '</section>' +
    (service ? serviceStory(project, related, similar, owner) : '') + '</div></div>';
}

function admin({ invites, stats, reports, operations, publicOrigin }) {
  return '<div class="wrap admin-page"><a class="back" href="/">' + icon('back') + '둘러보기</a><h1>초대 및 운영</h1><section class="panel admin-panel" id="reports"><div class="section-head"><h2>신고 검토</h2><span class="feed-count">대기 ' +
    reports.length + '건</span></div>' +
    (reports.length ? '<ul class="report-list">' + reports.map(report => '<li><div>' + (report.hidden || report.withdrawn ? '<strong>' + escape(report.title) +
      '</strong>' : '<a class="under-link" href="/projects/' + report.project_id + '">' + escape(report.title) + '</a>') +
      '<p><strong>' + escape(report.reason) + '</strong> · ' + escape(report.reporter) + ' · ' + date.format(report.created_at) + '</p>' +
      (report.description ? '<details class="report-context"><summary>프로젝트 정보 확인</summary><p>' + escape(report.description) + '</p><p>' +
        escape(report.use_case) + '</p><code>' + escape(report.url) + '</code>' + (report.has_image ? '<img src="/admin/reports/' + report.id +
          '/image" alt="신고된 프로젝트의 대표 이미지" loading="lazy">' : '') + '</details>' : '') +
      (report.comment_id ? '<blockquote>' + escape(report.comment_body) + '</blockquote>' : '') +
      (report.trial_id ? '<div class="report-context"><strong>모집 글 · ' + escape(report.trial_title) + '</strong><p>' +
        escape(report.trial_task) + '</p>' + (report.trial_url ? '<code>' + escape(report.trial_url) + '</code>' : '') + '</div>' : '') +
      (report.note ? '<p>' + escape(report.note) + '</p>' : '') + '</div><form class="report-actions" method="post" action="/admin/reports/' + report.id +
      '/resolve"><button class="button secondary compact" name="outcome" value="dismiss">검토 완료</button><button class="button dark compact" name="outcome" value="hide">콘텐츠 숨기기</button></form></li>').join('') +
      '</ul>' : '<p class="muted">검토할 신고가 없어요.</p>') + '</section><section class="panel admin-panel"><div class="section-head"><h2>초대 링크</h2>' +
    '<form method="post" action="/admin/invites"><button class="button dark compact" type="submit">' + icon('plus') + '초대 링크 만들기</button></form></div>' +
    '<p class="subtle">링크는 7일 동안 유효하며 한 명이 사용할 수 있어요.</p>' +
    (invites.length ? '<ul class="invite-list">' + invites.map(invite => {
      const url = escape(publicOrigin + '/join/' + invite.code);
      return '<li id="invite-' + invite.id + '"><label><span class="sr-only">초대 링크</span><input type="text" readonly value="' + url + '"></label>' +
        '<button class="button secondary compact" type="button" data-copy="' + url + '">복사</button><form method="post" action="/admin/invites/' +
        invite.id + '/revoke"><button class="text-button" type="submit">취소</button></form></li>';
    }).join('') + '</ul>' : '<p class="muted">사용할 수 있는 링크가 아직 없어요.</p>') + '</section>' +
    '<section class="panel admin-panel"><h2>게시글 반응</h2><p class="subtle">링크 열기는 로그인한 방문자별로 한 번 집계해요.</p>' +
    (stats.length ? '<div class="table-wrap"><table><thead><tr><th scope="col">게시글</th><th scope="col">링크 열기</th><th scope="col">댓글</th><th scope="col">답글</th><th scope="col">관리</th></tr></thead><tbody>' + stats.map(project =>
      '<tr><th scope="row">' + (project.hidden || project.withdrawn ? escape(project.title) : '<a href="/projects/' + project.id + '">' + escape(project.title) + '</a>') + '</th>' +
      '<td>' + project.opens + '</td><td>' + project.comments + '</td><td>' + project.replies + '</td><td>' + (project.hidden ? '<form method="post" action="/admin/projects/' +
        project.id + '/restore"><button class="text-link" type="submit">숨김 해제</button></form>' : project.withdrawn ? '비공개' :
        '<form method="post" action="/admin/projects/' + project.id + '/hide"><button class="text-button" type="submit">숨기기</button></form>') +
      '</td></tr>').join('') + '</tbody></table></div>' : '<p class="muted">올라온 글이 아직 없어요.</p>') + '</section>' +
    '<section class="panel admin-panel" id="operations"><h2>최근 운영 기록</h2><p class="subtle">최근 30건 · 한국 시간</p>' +
    (operations.length ? '<div class="table-wrap"><table><thead><tr><th scope="col">작업</th><th scope="col">대상 번호</th><th scope="col">운영자</th><th scope="col">일시</th></tr></thead><tbody>' +
      operations.map(event => '<tr><th scope="row">' + escape(operationLabels[event.action] ?? event.action) + '</th><td>#' +
        event.target_id + (event.project_id ? ' · 글 #' + event.project_id : '') + (event.comment_id ? ' · 댓글 #' + event.comment_id : '') +
        (event.trial_id ? ' · 모집 #' + event.trial_id : '') +
        '</td><td>' + escape(event.actor) + '</td><td><time datetime="' + new Date(event.created_at).toISOString() +
        '">' + operationDate.format(event.created_at) + '</time></td></tr>').join('') + '</tbody></table></div>' :
      '<p class="muted">운영 기록이 아직 없어요.</p>') + '</section></div>';
}

function account(model) {
  const { actor, projects, error, recoveryCode, welcome, changed } = model;
  const password = '<label>현재 비밀번호<input type="password" name="password" autocomplete="current-password" maxlength="128" required></label>';
  return '<div class="wrap account-page"><a class="back" href="/">' + icon('back') + '홈으로</a><h1>내 글과 계정</h1>' +
    (welcome ? success('가입을 마쳤어요. 비밀번호를 잊을 때 쓸 복구 코드를 먼저 저장할 수 있어요.') : '') +
    (changed ? success('비밀번호를 바꾸고 다른 기기에서 로그아웃했어요.') : '') + notice(error) +
    '<div class="account-grid"><section class="panel" id="my-projects"><div class="section-head"><h2>내가 쓴 글</h2><a class="button dark compact" href="/write">글쓰기</a></div>' +
    (projects.length ? '<ul class="owned-projects">' + projects.map(project => {
      const path = '/projects/' + project.id;
      const action = project.withdrawn ? 'restore' : 'withdraw';
      const status = project.hidden ? '운영자 숨김' : project.withdrawn ? '비공개' : '게시 중';
      return '<li><div><span class="category">' + spaceOf(project.kind).name + ' · ' + status + '</span><h3>' + (project.hidden || project.withdrawn ?
        escape(project.title) : '<a href="' + path + '">' + escape(project.title) + '</a>') + '</h3></div>' +
        (project.hidden ? '' : '<div class="owned-actions">' + (project.withdrawn ? '' : '<a class="text-link" href="' + path + '/edit">수정</a>') +
          '<form method="post" action="/account/projects/' + project.id + '/' + action + '"><button type="submit" class="text-link">' +
          (project.withdrawn ? '다시 공개' : '비공개 전환') + '</button></form></div>') + '</li>';
    }).join('') + '</ul>' : '<p class="subtle">아직 올린 글이 없어요.</p>') + '</section>' +
    '<section class="panel account-security"><h2>계정 보안</h2><p class="subtle">' + escape(actor.name) + '</p>' +
    (recoveryCode ? '<div class="recovery-code"><strong>복구 코드</strong><p>지금 한 번만 표시돼요. 비밀번호 관리자나 안전한 곳에 저장해주세요.</p><code>' +
      escape(recoveryCode) + '</code><button class="button secondary compact" type="button" data-copy="' + escape(recoveryCode) + '">복사</button></div>' : '') +
    '<details' + (welcome ? ' open' : '') + '><summary>복구 코드 발급</summary><p class="subtle">새 코드를 발급하면 이전 코드는 사용할 수 없어요.</p><form class="stack" method="post" action="/account/recovery">' +
    password + '<button type="submit" class="button dark compact">복구 코드 발급</button></form></details>' +
    '<details><summary>비밀번호 변경</summary><form class="stack" method="post" action="/account/password">' + password +
    '<label>새 비밀번호<input type="password" name="newPassword" autocomplete="new-password" minlength="10" maxlength="128" required></label>' +
    '<button type="submit" class="button secondary compact">비밀번호 변경</button></form></details>' +
    (!actor.admin ? '<details><summary>계정 탈퇴</summary><p class="subtle">내 게시글과 댓글이 사라져요. 탈퇴한 계정은 복구할 수 없어요.</p>' +
      '<form method="post" class="stack" action="/account/delete">' + password + '<label class="checkbox"><input type="checkbox" name="confirm" value="yes" required>삭제되는 내용을 확인했어요.</label>' +
      '<button type="submit" class="button danger compact">계정 탈퇴</button></form></details>' : '') + '</section></div></div>';
}

const activityLabels = {
  comment: '내 글에 댓글이 달렸어요',
  reply: '내 댓글에 답글이 달렸어요',
  chosen: '내 제안이 선택됐어요',
  'trial.joined': '리뷰·테스트에 새 참가자가 있어요',
  'trial.completed': '리뷰·테스트 완료 기록이 왔어요'
};

function activityPage({ activity, currentPage, pageCount, unread }) {
  return '<div class="wrap narrow"><a class="back" href="/">' + icon('back') + '홈으로</a>' +
    '<section class="panel"><div class="section-head"><div><h1>알림</h1><p class="subtle">새 소식 ' + unread + '건</p></div>' +
    (unread ? '<form method="post" action="/activity/read"><button class="button secondary compact" type="submit">모두 읽음</button></form>' : '') + '</div>' +
    (activity.length ? '<ul class="activity-list">' + activity.map(event => {
      const target = event.trial_id ? '/trials/' + event.trial_id : '/projects/' + event.project_id + (event.comment_id ? '#comment-' + event.comment_id : '');
      return '<li><a href="' + target + '"><div class="content-labels"><strong>' + escape(activityLabels[event.type]) + '</strong>' +
        (event.read_at ? '' : '<span class="work-status">새 소식</span>') + '</div><span>' + escape(event.title) + ' · ' +
        escape(event.name) + ' · <time datetime="' + new Date(event.created_at).toISOString() + '">' + date.format(event.created_at) +
        '</time></span></a></li>';
    }).join('') + '</ul>' : '<p class="muted">아직 받은 소식이 없어요.</p>') +
    (pageCount > 1 ? '<nav class="pagination" aria-label="알림 페이지">' +
      (currentPage > 1 ? '<a class="button secondary compact" href="/activity?page=' + (currentPage - 1) + '">이전</a>' : '') +
      '<span aria-current="page">' + currentPage + ' / ' + pageCount + '</span>' +
      (currentPage < pageCount ? '<a class="button secondary compact" href="/activity?page=' + (currentPage + 1) + '">다음</a>' : '') + '</nav>' : '') +
    '</section></div>';
}

function reportForm({ project, commentId, trial, reason, note, error }) {
  const path = '/projects/' + project.id;
  const target = trial ? '/trials/' + trial.id : path;
  const subject = trial ? '모집 글 신고' : commentId ? '댓글 신고' : '게시글 신고';
  return '<div class="wrap narrow"><a class="back" href="' + target + '">' + icon('back') + '글로 돌아가기</a><section class="panel editorial-form">' +
    '<h1>' + subject + '</h1><p class="subtle">' + escape(trial?.title ?? project.title) + '</p>' + notice(error) + '<form method="post" action="' + path +
    '/report' + (trial ? '?trial=' + trial.id : commentId ? '/' + commentId : '') + '" class="stack"><label>신고 사유<select name="reason" required><option value="">사유 선택</option>' +
    reportReasons.map(option => '<option' + (option === reason ? ' selected' : '') + '>' + option + '</option>').join('') +
    '</select></label><label>참고할 내용 <span class="field-hint">선택</span><textarea name="note" rows="4" maxlength="500">' + escape(note) +
    '</textarea></label><p class="field-hint">비밀번호나 연락처 같은 개인정보는 적지 말아주세요.</p><div class="form-actions"><a class="button secondary" href="' + target +
    '">취소</a><button class="button dark" type="submit">신고 보내기</button></div></form></section></div>';
}

function info(view, model) {
  const contact = model.supportEmail ? '<a href="mailto:' + escape(model.supportEmail) + '">' + escape(model.supportEmail) + '</a>' : '';
  const operator = model.operatorName ? '<p>운영 주체는 ' + escape(model.operatorName) + '입니다.</p>' : '';
  const pages = {
    about: ['이용 안내', '<p>' + brand.name + '(' + brand.korean + ')는 바이브코딩으로 1인 개발과 창업을 시작한 사람들이 고민과 경험을 나누고, 서로의 서비스를 응원하는 커뮤니티예요.</p>' +
      '<h2>세 공간 둘러보기</h2><p>서비스에서는 직접 만든 도구를, AI 소식에서는 원문과 의견을, 메이커 라운지에서는 홀로 개발하고 운영하는 이야기를 만날 수 있어요.</p>' +
      '<h2>글과 댓글로 참여하기</h2><p>글은 누구나 읽을 수 있어요. ' +
      (model.publicSignup ? '닉네임과 비밀번호로 가입하면 바로 글과 댓글을 남길 수 있어요.' : '초대 링크로 가입하면 글과 댓글을 남길 수 있어요.') +
      '</p><div class="form-actions"><a class="button secondary" href="/guidelines">게시 기준</a>' +
      (model.publicSignup && !model.actor ? '<a class="button dark" href="/signup">회원가입</a>' :
        '<a class="button dark" href="/">홈 둘러보기</a>') + '</div>'],
    guidelines: ['게시 기준', '<h2>서비스 소개에는 체험 링크를 함께 올려주세요</h2><p>직접 참여한 서비스가 해결하는 문제와 실제로 접속할 수 있는 주소를 올려주세요. 사진이나 이미지에는 공개할 권한이 있는 자료만 사용해주세요.</p>' +
      '<h2>AI 소식은 원문과 의견을 함께 나눠요</h2><p>발표나 문서의 원문 링크를 남기고, 어떤 점이 흥미로웠는지 자기 말로 설명해주세요.</p>' +
      '<h2>상대와 개인정보를 존중해주세요</h2><p>금전 요구, 사칭, 괴롭힘, 반복 광고, 위험한 링크, 동의 없이 공개한 개인정보는 운영자가 숨길 수 있어요.</p>' +
      '<h2>문제가 있는 글이나 댓글을 발견했다면</h2><p>회원은 게시물과 댓글에서 신고할 수 있어요. 운영자는 신고 내용을 확인해 필요하면 해당 콘텐츠를 숨깁니다.</p>' +
      (contact ? '<p>운영 관련 문의는 ' + contact + '로 보내주세요.</p>' : '')],
    privacy: ['개인정보 안내', operator +
      '<h2>계정과 서비스 이용에 쓰는 정보</h2><p>닉네임, 해시 처리한 비밀번호와 복구 코드, 로그인 세션을 계정 관리에 사용합니다. 글과 댓글을 올리면 닉네임과 작성 내용이 표시됩니다. 신고 사유와 내용은 운영자가 검토합니다.</p>' +
      '<h2>쿠키와 이용 기록</h2><p>로그인 유지에 필요한 세션 쿠키를 사용합니다. 로그인한 회원이 글에 있는 외부 링크를 열면 게시글 반응을 집계하는 데 사용합니다.</p>' +
      '<h2>프로필과 참여 기록</h2><p>프로필을 공개하면 소개와 웹사이트, 공개 게시글, 팔로워 수가 표시됩니다. 댓글, 제안 선택, 리뷰·테스트 참여와 완료는 관련 회원의 알림에 표시됩니다. 리뷰·테스트의 모집과 완료 인원은 공개되며 소감은 작성한 회원과 모집한 제작자, 운영자가 볼 수 있습니다. 맞리뷰를 요청하면 이어서 남기는 답 리뷰는 참여 회원과 모집한 제작자 사이에 표시됩니다.</p>' +
      '<h2>수정과 탈퇴</h2><p>내 글과 계정 화면에서 게시 상태, 비밀번호, 복구 코드를 관리할 수 있습니다. 탈퇴하면 로그인 정보와 본인이 작성한 공개 콘텐츠가 삭제되며 신고 처리 등 운영에 필요한 최소 기록은 개인 식별 정보를 지운 상태로 남을 수 있습니다.</p>' +
      (contact ? '<h2>개인정보 문의</h2><p>' + contact + '에 문의할 수 있습니다.</p>' : '')]
  };
  const [title, body] = pages[view];
  return layout(title, model, '<div class="wrap narrow"><a class="back" href="/">' + icon('back') +
    '둘러보기</a><article class="panel info-page"><h1>' + title + '</h1>' + body + '</article></div>');
}

export function renderPage(view, model) {
  switch (view) {
    case 'login': return layout('로그인', model, auth(view, model));
    case 'join': return layout('초대 수락', model, auth(view, model));
    case 'signup': return layout('회원가입', model, auth(view, model));
    case 'recover': return layout('비밀번호 재설정', model, auth(view, model));
    case 'home': return layout('', model, home(model));
    case 'feed': return layout(model.kind ? spaceOf(model.kind).title : '검색', model, feed(model));
    case 'write': return layout('글쓰기', model, write());
    case 'projectForm': return layout(model.id ? '글 수정' : spaceOf(model.values?.kind).write, model, projectForm(model));
    case 'detail': return layout(model.project.title, model, detail(model));
    case 'admin': return layout('초대 및 운영', model, admin(model));
    case 'account': return layout('내 글과 계정', model, account(model));
    case 'activity': return layout('알림', model, activityPage(model));
    case 'makerProfile': return layout(model.profile.name, model, renderMakerProfile(view, model, { escape, icon }));
    case 'makerProfileEdit': return layout('메이커 프로필 편집', model, renderMakerProfile(view, model, { escape, icon }));
    case 'followingFeed': return layout('팔로우한 메이커', model, renderMakerProfile(view, model, { escape, icon }));
    case 'trials':
    case 'trialForm':
    case 'trialDetail': {
      const title = view === 'trialDetail' ? model.trial.title : view === 'trialForm' ? '리뷰·테스트 모집 글 쓰기' : '리뷰·테스트 모집';
      return layout(title, { ...model, trialPage: true }, renderTrials(view, model, { escape, icon }));
    }
    case 'report': return layout('신고하기', model, reportForm(model));
    case 'about':
    case 'guidelines':
    case 'privacy': return info(view, model);
    case 'error': return layout('안내', model, '<div class="wrap narrow"><section class="panel error-page"><h1>' + escape(model.message) +
      '</h1><a class="button dark" href="' + (model.actor || model.publicRead ? '/">둘러보기' : '/login">로그인') + '</a></section></div>');
    default: throw new Error('Unknown view: ' + view);
  }
}
