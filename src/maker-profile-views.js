import { isSpace, spaces } from './catalog.js';

function pagination({ currentPage, pageCount }, href) {
  if (pageCount < 2) return '';
  return '<nav class="pagination" aria-label="게시글 목록 페이지">' +
    (currentPage > 1 ? '<a class="button secondary compact" href="' + href(currentPage - 1) + '">이전</a>' : '') +
    '<span aria-current="page">' + currentPage + ' / ' + pageCount + '</span>' +
    (currentPage < pageCount ? '<a class="button secondary compact" href="' + href(currentPage + 1) + '">다음</a>' : '') + '</nav>';
}

function profilePage({ profile, actor, posts, space, currentPage, pageCount }, { escape, icon }) {
  const memberPath = '/members/' + profile.id;
  function postListPath(kind, page = 1) {
    const parameters = new URLSearchParams();
    if (kind) parameters.set('space', kind);
    if (page > 1) parameters.set('page', page);
    return escape(memberPath + (parameters.size ? '?' + parameters : '') + '#member-posts');
  }

  const groups = Object.entries(spaces).map(([kind, section]) => ({
    section,
    posts: posts.filter(post => post.kind === kind)
  })).filter(group => group.posts.length);
  const followAction = profile.following ? 'unfollow' : 'follow';
  const followText = profile.following ? '팔로우 취소' : '팔로우';
  const action = profile.id === actor?.id
    ? '<a class="button secondary compact" href="/account/profile">프로필 수정</a>'
    : actor
      ? '<form method="post" action="' + memberPath + '/follow"><button class="button compact ' + (profile.following ? 'secondary' : 'dark') +
        '" type="submit" name="action" value="' + followAction + '">' + followText + '</button></form>'
      : '<a class="button secondary compact" href="/login?next=' + encodeURIComponent(memberPath) + '">로그인하고 팔로우</a>';
  const sections = groups.map(group => {
    const items = group.posts.map(post => '<li><a class="under-link" href="/projects/' + post.id + '">' + escape(post.title) + '</a></li>');
    return '<section><h3>' + escape(group.section.name) + '</h3><ul class="owned-projects">' + items.join('') + '</ul></section>';
  }).join('');
  const tab = (kind, label) => '<a href="' + postListPath(kind) + '"' + (kind === space ? ' class="selected" aria-current="page"' : '') + '>' + escape(label) + '</a>';

  return '<div class="wrap narrow account-page"><a class="back" href="/">' + icon('back') + '홈으로</a>' +
    '<div class="panel detail"><div class="section-head"><div class="maker-profile-heading"><span class="avatar" aria-hidden="true">' +
    escape(Array.from(profile.name)[0]) + '</span><h1>' + escape(profile.name) + '</h1></div>' + action + '</div>' +
    '<p class="feed-count">팔로워 ' + profile.follower_count + '명</p>' +
    (profile.bio ? '<p class="detail-description">' + escape(profile.bio) + '</p>' : '') +
    (profile.website ? '<a class="under-link" href="' + escape(profile.website) + '" rel="ugc noopener noreferrer">' + icon('external') + '웹사이트 방문</a>' : '') +
    '</div><section class="feed" id="member-posts" aria-labelledby="member-post-title"><div class="section-head"><h2 id="member-post-title">공개 게시글</h2></div>' +
    '<nav class="filters" aria-label="작성한 글의 공간">' + tab('', '전체') + Object.entries(spaces).map(([kind, section]) => tab(kind, section.name)).join('') + '</nav>' +
    (sections || '<p class="subtle">' + (space ? '이 공간에 공개된 글이 없어요.' : '아직 공개한 글이 없어요.') + '</p>') +
    pagination({ currentPage, pageCount }, page => postListPath(space, page)) +
    '</section></div>';
}

function profileEditor({ actor, values, published, saved, error }, { escape, icon }) {
  const preview = published ? '<a class="button secondary" href="/members/' + actor.id + '">공개 프로필 보기</a>' : '';
  return '<div class="wrap narrow"><a class="back" href="/account">' + icon('back') + '내 글과 계정</a>' +
    '<section class="panel editorial-form"><h1>메이커 프로필</h1><p class="subtle">' + escape(actor.name) + '</p>' +
    (saved ? '<p class="success-note" role="status">프로필을 저장했어요.</p>' : '') +
    (error ? '<p class="error-note" role="alert">' + escape(error) + '</p>' : '') +
    '<form class="stack" method="post" action="/account/profile">' +
    '<label>짧은 소개 <span class="field-hint">선택</span><textarea name="bio" rows="4" maxlength="280">' + escape(values.bio) + '</textarea></label>' +
    '<label>웹사이트 <span class="field-hint">선택</span><input name="website" type="url" autocomplete="url" maxlength="2048" placeholder="https://" value="' + escape(values.website) + '"></label>' +
    '<label class="checkbox"><input name="public" type="checkbox" value="yes" aria-describedby="profile-visibility"' + (values.is_public ? ' checked' : '') + '>프로필 공개</label>' +
    '<p class="field-hint" id="profile-visibility">공개하면 누구나 소개, 웹사이트, 공개 게시글을 볼 수 있어요. 다시 비공개로 바꾸면 기존 팔로워가 모두 해제돼요.</p>' +
    '<div class="form-actions">' + preview + '<button type="submit" class="button dark">저장</button></div></form></section></div>';
}

function followingFeed({ posts, currentPage, pageCount }, { escape, icon }) {
  const entries = posts.map(post => '<li><div>' +
    (isSpace(post.kind) ? '<span class="category">' + escape(spaces[post.kind].name) + '</span>' : '') +
    '<h3><a class="under-link" href="/projects/' + post.id + '">' + escape(post.title) + '</a></h3></div>' +
    '<a class="text-link" href="/members/' + post.author_id + '">' + escape(post.name) + '</a></li>');
  const body = entries.length ? '<ul class="owned-projects">' + entries.join('') + '</ul>' +
    pagination({ currentPage, pageCount }, page => page > 1 ? '/following?page=' + page : '/following') :
    '<div class="empty"><p>팔로우한 메이커의 공개 글이 아직 없어요.</p><a class="button secondary" href="/services">서비스 둘러보기</a></div>';
  return '<div class="wrap narrow account-page"><a class="back" href="/">' + icon('back') + '홈으로</a>' +
    '<section class="panel"><h1>팔로우한 메이커의 글</h1>' + body + '</section></div>';
}

export function renderMakerProfile(view, model, helpers) {
  if (view === 'makerProfileEdit') return profileEditor(model, helpers);
  if (view === 'followingFeed') return followingFeed(model, helpers);
  return profilePage(model, helpers);
}
