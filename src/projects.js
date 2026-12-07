import { isSpace, spaces } from './catalog.js';

export const publicProject = 'p.hidden = 0 AND p.withdrawn = 0';

export function discovery(db, query, kind = '') {
  const category = query.get('category');
  const topics = isSpace(kind) ? [spaces[kind].topics] : Object.values(spaces).map(space => space.topics);
  const selection = topics.some(set => Object.hasOwn(set, category)) ? category : '';
  const search = (query.get('q') ?? '').trim().normalize('NFC').slice(0, 80);
  const sort = query.get('sort') === 'discussed' ? 'discussed' : '';
  const matching = `
    FROM projects p JOIN users u ON p.author_id = u.id
    WHERE ${publicProject} AND (? = '' OR p.kind = ?) AND (? = '' OR p.category = ?) AND (
      ? = '' OR instr(fold_text(p.title || ' ' || p.description || ' ' || p.use_case || ' ' || u.name), fold_text(?)) > 0
    )
  `;
  const filters = [kind, kind, selection, selection, search, search];
  const total = db.get('SELECT count(*) AS total ' + matching, ...filters).total;
  const size = 12;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const requestedPage = Number.parseInt(query.get('page') ?? '', 10) || 1;
  const currentPage = Math.min(Math.max(1, requestedPage), pageCount);
  const order = sort ? 'comment_count DESC, p.created_at DESC, p.id DESC' : 'p.created_at DESC, p.id DESC';
  const projects = db.all(`
    SELECT p.*, u.name,
      EXISTS (SELECT 1 FROM project_images i WHERE i.project_id = p.id) AS has_image,
      (SELECT count(*) FROM comments c WHERE c.project_id = p.id AND c.hidden = 0 AND c.parent_id IS NULL) AS comment_count
    ${matching} ORDER BY ${order} LIMIT ? OFFSET ?
  `, ...filters, size, (currentPage - 1) * size);
  return { projects, selection, search, sort, total, currentPage, pageCount, kind };
}

export function getProject(db, id) {
  return db.get(`
    SELECT p.*, u.name, EXISTS (SELECT 1 FROM project_images i WHERE i.project_id = p.id) AS has_image
    FROM projects p JOIN users u ON p.author_id = u.id
    WHERE p.id = ? AND ${publicProject}
  `, id);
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
