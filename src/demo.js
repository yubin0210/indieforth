import { hashPassword, nameKey, token } from './database.js';

const samples = [
  ['민지', '친구랑 여행 경비, 한 번에 정산하기', '함께 쓴 돈을 기록하고 누가 누구에게 얼마를 보내면 되는지 확인하는 도구예요.', '여행 끝나고 친구들과 쓴 돈을 정리할 때', 'travel', 'https://www.splitwise.com/', 'receipt'],
  ['제이', '여행지 핀 찍다가 동선까지 정리했어요', '가보고 싶은 곳을 지도에 담고 날짜별로 이동 순서를 정리할 수 있어요.', '가고 싶은 곳은 많은데 동선을 짜기 막막할 때', 'travel', 'https://wanderlog.com/', 'map'],
  ['서연', '회의 아이디어를 손그림으로 설명하기', '도형과 화살표를 그려 생각을 공유할 수 있는 온라인 화이트보드예요.', '회의 전에 흐름이나 아이디어를 빠르게 그릴 때', 'work', 'https://excalidraw.com/', 'board'],
  ['현우', '코드 스니펫을 보기 좋은 이미지로', '보여주고 싶은 코드를 붙여넣고 문서나 블로그에 어울리는 이미지로 내보낼 수 있어요.', '발표 자료나 개발 블로그에 코드 예시를 넣을 때', 'work', 'https://carbon.now.sh/', 'code'],
  ['수빈', '설치 없이 브라우저에서 사진 편집하기', '간단한 자르기부터 레이어를 쓰는 편집까지 할 수 있는 사진 편집 도구예요.', '썸네일이나 동아리 홍보 포스터를 급히 만들 때', 'hobby', 'https://www.photopea.com/', 'photo'],
  ['도윤', '피아노 건반으로 멜로디 찍어보기', '브라우저에서 건반을 눌러 음을 확인하고 짧은 멜로디를 따라 쳐볼 수 있어요.', '악보를 읽거나 좋아하는 곡의 음을 찾아볼 때', 'hobby', 'https://www.musicca.com/piano', 'keys']
];

const communitySamples = [
  ['서연', 'AI가 외부 도구를 쓰는 방식, MCP 입문 문서', '에이전트를 만들다 보니 도구 연결부터 궁금해졌어요. MCP 공식 소개에서 어떻게 연결되는지 읽어볼 수 있어요.', 'news', 'insights', 'https://modelcontextprotocol.io/docs/getting-started/intro'],
  ['현우', 'GitHub에서 코드 작업을 맡기는 흐름 살펴보기', 'AI 코딩 도구를 쓸 때 어느 작업까지 위임할지 고민 중이라 GitHub 공식 문서를 공유해요.', 'news', 'tools', 'https://docs.github.com/en/copilot/concepts/copilot-surfaces/copilot-on-github'],
  ['수빈', 'LLM 기능에 평가를 붙이기 전에 읽어본 문서', '프롬프트를 바꾼 뒤 무엇이 좋아졌는지 확인하고 싶어서 평가 도구 문서를 찾아봤어요.', 'news', 'insights', 'https://developers.openai.com/api/docs/guides/evals'],
  ['제이', '첫 사용자는 어디에서 만나셨어요?', '주말마다 만든 도구를 드디어 공개하려고 해요. 비슷한 상황에서 처음으로 모르는 사람이 써보게 한 방법이 궁금합니다.', 'lounge', 'question', ''],
  ['도윤', '기능을 하나 지우고 첫 버전을 배포했어요', '작은 음악 연습 도구를 만들다 기능이 점점 커져서, 연습하는 데 꼭 필요한 기능 하나로 줄여 출시했어요. 다른 분들은 첫 버전 범위를 어떻게 잡으셨나요?', 'lounge', 'build', ''],
  ['민지', '혼자 운영할 때 피드백은 어디에 모으세요?', '메일과 DM에 흩어진 피드백을 다시 찾기 어렵네요. 적은 시간으로 유지하고 있는 기록 방식이 있으면 듣고 싶어요.', 'lounge', 'business', '']
];

function seedShowcase(db) {
  if (db.get('SELECT id FROM users WHERE name_key = ?', nameKey('구경꾼'))) return;
  const password = hashPassword(token());
  const names = ['구경꾼', ...samples.map(([name]) => name)];
  for (const name of names) {
    db.run('INSERT OR IGNORE INTO users(name, name_key, password) VALUES (?, ?, ?)', name, nameKey(name), password);
  }
  const visitor = db.get('SELECT id FROM users WHERE name_key = ?', nameKey('구경꾼'));
  const now = Date.now();
  for (const [index, [name, title, description, useCase, category, url, cover]] of samples.entries()) {
    if (db.get('SELECT 1 FROM projects WHERE cover = ?', cover)) continue;
    const author = db.get('SELECT id FROM users WHERE name_key = ?', nameKey(name));
    const project = db.run(`
      INSERT INTO projects(author_id, title, description, use_case, category, url, cover, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, author.id, title, description, useCase, category, url, cover, now - (index + 1) * 3600000);
    if (index === 0) {
      const comment = db.run(`
        INSERT INTO comments(project_id, author_id, body, created_at) VALUES (?, ?, ?, ?)
      `, project.lastInsertRowid, visitor.id, '이거 동아리 모임비 정리할 때도 괜찮겠어요.', now - 1800000);
      db.run(`
        INSERT INTO comments(project_id, author_id, parent_id, body, created_at) VALUES (?, ?, ?, ?, ?)
      `, project.lastInsertRowid, author.id, comment.lastInsertRowid, '좋네요! 모임에서도 한 번 써보세요.', now - 900000);
    }
  }
}

export function seedDemo(db) {
  db.transaction(() => {
    seedShowcase(db);
    if (db.get("SELECT 1 FROM settings WHERE key = 'demo_community_v1'")) return;
    for (const [index, [name, title, description, kind, category, url]] of communitySamples.entries()) {
      const author = db.get('SELECT id FROM users WHERE name_key = ?', nameKey(name));
      if (!author) continue;
      db.run(`
        INSERT INTO projects(author_id, title, description, use_case, kind, category, url, created_at, cover)
        VALUES (?, ?, ?, '', ?, ?, ?, ?, 'community-sample')
      `, author.id, title, description, kind, category, url, Date.now() - (index + 1) * 3600000);
    }
    db.run("INSERT INTO settings(key, value) VALUES ('demo_community_v1', '1')");
  });
}
