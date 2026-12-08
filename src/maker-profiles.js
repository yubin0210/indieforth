import { isSpace } from './catalog.js';
import { field, HttpError, readForm } from './inputs.js';
import { publicProject } from './projects.js';

export const profileSchema = `
  CREATE TABLE IF NOT EXISTS maker_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    bio TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    is_public INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0, 1))
  );
  CREATE TABLE IF NOT EXISTS maker_follows (
    profile_id INTEGER NOT NULL REFERENCES maker_profiles(user_id) ON DELETE CASCADE,
    follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (profile_id, follower_id),
    CHECK (profile_id <> follower_id)
  );
  CREATE INDEX IF NOT EXISTS maker_follows_by_follower ON maker_follows(follower_id);
`;

// Account deletion keeps the user record for existing foreign keys.
export function deleteMakerProfile(db, userId) {
  db.run('DELETE FROM maker_follows WHERE follower_id = ?', userId);
  db.run('DELETE FROM maker_profiles WHERE user_id = ?', userId);
}

function publicProfile(db, userId, actorId) {
  return db.get(`
    SELECT u.id, u.name, m.bio, m.website,
      (SELECT count(*) FROM maker_follows f WHERE f.profile_id = u.id) AS follower_count,
      EXISTS (SELECT 1 FROM maker_follows f WHERE f.profile_id = u.id AND f.follower_id = ?) AS following
    FROM maker_profiles m JOIN users u ON u.id = m.user_id
    WHERE u.id = ? AND m.is_public = 1 AND u.password <> ''
  `, actorId ?? null, userId);
}

function pagedPosts(db, query, matching, filters, extraColumns = '') {
  const { total } = db.get('SELECT count(*) AS total ' + matching, ...filters);
  const size = 12;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const currentPage = Math.max(1, Math.min(pageCount, Number.parseInt(query.get('page'), 10) || 1));
  const posts = db.all(
    'SELECT p.id, p.kind, p.title' + extraColumns + ' ' + matching + ' ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?',
    ...filters, size, (currentPage - 1) * size
  );
  return { posts, currentPage, pageCount };
}

function profilePosts(db, userId, query) {
  const selected = query.get('space');
  const space = isSpace(selected) ? selected : '';
  const matching = `FROM projects p WHERE p.author_id = ? AND ${publicProject} AND (? = '' OR p.kind = ?)`;
  return { ...pagedPosts(db, query, matching, [userId, space, space]), space };
}

function followingPosts(db, userId, query) {
  const matching = `
    FROM maker_follows f JOIN maker_profiles m ON m.user_id = f.profile_id
    JOIN users u ON u.id = m.user_id JOIN projects p ON p.author_id = u.id
    WHERE f.follower_id = ? AND m.is_public = 1 AND u.password <> '' AND ${publicProject}
  `;
  return pagedPosts(db, query, matching, [userId], ', u.id AS author_id, u.name');
}

async function editProfile({ request, db, post, actor, page, redirect, writeLimit, requireActiveSession, query }) {
  if (!actor) return redirect('/login?next=%2Faccount%2Fprofile');
  const current = db.get('SELECT bio, website, is_public FROM maker_profiles WHERE user_id = ?', actor.id) ??
    { bio: '', website: '', is_public: 0 };
  const published = Boolean(current.is_public);
  if (!post) return page('makerProfileEdit', { values: current, published, saved: query.has('saved') });

  writeLimit();
  const form = await readForm(request);
  const bio = field(form, 'bio').trim();
  const website = field(form, 'website').trim();
  const isPublic = Number(field(form, 'public') === 'yes');
  const values = { bio, website, is_public: isPublic };
  const invalid = error => page('makerProfileEdit', { values, published, error }, 422);
  if (bio.length > 280) return invalid('소개는 280자 이내로 적어주세요.');
  if (website) {
    try {
      const parsed = new URL(website);
      if (!/^https?:\/\//i.test(website) || parsed.username || parsed.password || parsed.href.length > 2048) throw new Error();
      values.website = parsed.href;
    } catch {
      return invalid('http:// 또는 https://로 시작하는 웹사이트 주소를 입력해주세요.');
    }
  }

  db.transaction(() => {
    requireActiveSession();
    db.run(`
      INSERT INTO maker_profiles(user_id, bio, website, is_public) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET bio = excluded.bio, website = excluded.website, is_public = excluded.is_public
    `, actor.id, values.bio, values.website, isPublic);
    if (!isPublic) db.run('DELETE FROM maker_follows WHERE profile_id = ?', actor.id);
  });
  return redirect('/account/profile?saved=1');
}

export async function routeMakerProfiles(context) {
  const { path, request, db, post, actor, page, redirect, writeLimit, requireActiveSession, query } = context;
  if (path === '/account/profile') return editProfile(context);
  if (path === '/following') {
    if (post) throw new HttpError(404, '페이지를 찾을 수 없어요.');
    if (!actor) return redirect('/login?next=%2Ffollowing');
    return page('followingFeed', followingPosts(db, actor.id, query));
  }

  const match = path.match(/^\/members\/([1-9]\d*)(\/follow)?$/);
  if (!match) return undefined;
  const [, userId, followPath] = match;
  if (post !== Boolean(followPath)) throw new HttpError(404, '페이지를 찾을 수 없어요.');
  const memberPath = '/members/' + userId;
  const getProfile = () => {
    const profile = publicProfile(db, userId, actor?.id);
    if (!profile) throw new HttpError(404, '공개 프로필을 찾을 수 없어요.');
    return profile;
  };
  if (!post) {
    const profile = getProfile();
    return page('makerProfile', { profile, ...profilePosts(db, profile.id, query) });
  }

  if (!actor) return redirect('/login?next=' + encodeURIComponent(memberPath));
  writeLimit();
  const action = field(await readForm(request), 'action');
  if (action !== 'follow' && action !== 'unfollow') throw new HttpError(422, '팔로우 또는 팔로우 취소를 선택해주세요.');
  db.transaction(() => {
    requireActiveSession();
    const profile = getProfile();
    if (profile.id === actor.id) throw new HttpError(403, '내 프로필은 팔로우할 수 없어요.');
    if (action === 'follow') {
      db.run('INSERT INTO maker_follows(profile_id, follower_id) VALUES (?, ?) ON CONFLICT DO NOTHING', profile.id, actor.id);
    } else {
      db.run('DELETE FROM maker_follows WHERE profile_id = ? AND follower_id = ?', profile.id, actor.id);
    }
  });
  return redirect(memberPath);
}
