import { isSpace, servicePlatforms, serviceStages, spaces } from './catalog.js';

export const publicProject = 'p.hidden = 0 AND p.withdrawn = 0';

export function discovery(db, query, kind = '') {
  const category = query.get('category');
  const topics = isSpace(kind) ? [spaces[kind].topics] : Object.values(spaces).map(space => space.topics);
  const selection = topics.some(set => Object.hasOwn(set, category)) ? category : '';
  const search = (query.get('q') ?? '').trim().normalize('NFC').slice(0, 80);
  const requestedSort = query.get('sort');
  const sort = requestedSort === 'discussed' || (kind === 'showcase' && requestedSort === 'visited') ? requestedSort : '';
  const platform = kind === 'showcase' && Object.hasOwn(servicePlatforms, query.get('platform')) ? query.get('platform') : '';
  const stage = kind === 'showcase' && Object.hasOwn(serviceStages, query.get('stage')) ? query.get('stage') : '';
  const requestedFocus = query.get('focus');
  const focus = kind === 'lounge' && ['help', 'resolved'].includes(requestedFocus) ? requestedFocus : '';
  const focusClause = {
    help: "AND w.question <> '' AND w.result_at IS NULL",
    resolved: "AND w.result_at IS NOT NULL"
  }[focus] ?? '';
  const matching = `
    FROM projects p JOIN users u ON p.author_id = u.id
    LEFT JOIN maker_work w ON p.id = w.project_id
    WHERE ${publicProject} AND (? = '' OR p.kind = ?) AND (? = '' OR p.category = ?)
      AND (? = '' OR p.platform = ?) AND (? = '' OR p.stage = ?) ${focusClause} AND (
      ? = '' OR instr(fold_text(p.title || ' ' || p.description || ' ' || p.use_case || ' ' || u.name), fold_text(?)) > 0
    )
  `;
  const filters = [kind, kind, selection, selection, platform, platform, stage, stage, search, search];
  const total = db.get('SELECT count(*) AS total ' + matching, ...filters).total;
  const size = 12;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const requestedPage = Number.parseInt(query.get('page') ?? '', 10) || 1;
  const currentPage = Math.min(Math.max(1, requestedPage), pageCount);
  const sortOrder = { discussed: 'comment_count DESC, ', visited: 'open_count DESC, ' };
  const order = (sortOrder[sort] ?? '') + 'p.created_at DESC, p.id DESC';
  const projects = db.all(`
    SELECT p.*, u.name, w.question, w.result_at,
      (SELECT id FROM comments c WHERE c.id = w.chosen_comment_id AND c.hidden = 0) AS chosen_comment_id,
      EXISTS (SELECT 1 FROM project_images i WHERE i.project_id = p.id) AS has_image,
      (SELECT count(*) FROM visits v WHERE v.project_id = p.id) AS open_count,
      (SELECT count(*) FROM comments c WHERE c.project_id = p.id AND c.hidden = 0 AND c.parent_id IS NULL) AS comment_count
    ${matching} ORDER BY ${order} LIMIT ? OFFSET ?
  `, ...filters, size, (currentPage - 1) * size);
  return { projects, selection, search, sort, platform, stage, focus, total, currentPage, pageCount, kind };
}

export function getProject(db, id, viewerId = null) {
  return db.get(`
    SELECT p.*, u.name,
      EXISTS (SELECT 1 FROM maker_profiles m WHERE m.user_id = p.author_id AND m.is_public = 1) AS has_profile,
      EXISTS (SELECT 1 FROM project_images i WHERE i.project_id = p.id) AS has_image,
      (SELECT count(*) FROM visits v WHERE v.project_id = p.id) AS open_count,
      (SELECT count(*) FROM service_support s WHERE s.project_id = p.id) AS support_count,
      EXISTS (SELECT 1 FROM service_support s WHERE s.project_id = p.id AND s.user_id = ?) AS supported
    FROM projects p JOIN users u ON p.author_id = u.id
    WHERE p.id = ? AND ${publicProject}
  `, viewerId, id);
}

export function similarServices(db, project) {
  return db.all(`
    SELECT p.id, p.title, p.use_case FROM projects p
    WHERE p.kind = 'showcase' AND p.category = ? AND p.id <> ? AND ${publicProject}
    ORDER BY p.id DESC LIMIT 4
  `, project.category, project.id);
}

export function storeProjectImage(db, id, { image, type, removeImage }) {
  if (image) {
    db.run(`
      INSERT INTO project_images(project_id, type, image) VALUES (?, ?, ?)
      ON CONFLICT(project_id) DO UPDATE SET type = excluded.type, image = excluded.image
    `, id, type, image);
  } else if (removeImage) {
    db.run('DELETE FROM project_images WHERE project_id = ?', id);
  }
}
