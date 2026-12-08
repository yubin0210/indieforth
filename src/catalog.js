export const brand = { name: 'IndieForth', korean: '인디포스' };

export const categories = {
  travel: { label: '여행 준비', icon: 'compass' },
  work: { label: '업무·공부', icon: 'briefcase' },
  hobby: { label: '취미 생활', icon: 'sparkle' },
  life: { label: '일상·살림', icon: 'home' },
  developer: { label: '개발 도구', icon: 'code' },
  other: { label: '기타', icon: 'dots' }
};

export const reportReasons = ['스팸·광고', '위험한 링크', '개인정보', '괴롭힘', '기타'];

export const spaces = {
  showcase: {
    path: '/services', name: '서비스', title: '서비스 둘러보기', write: '서비스 소개', icon: 'grid',
    description: '혼자 만든 웹, 앱, 오픈소스를 만나보고 직접 써보세요.',
    topics: categories
  },
  news: {
    path: '/ai', name: 'AI 소식', title: 'AI 소식', write: 'AI 소식 공유', icon: 'sparkle',
    description: '새 모델, 개발 도구, 읽어볼 만한 글을 원문과 함께 나눠요.',
    topics: {
      releases: { label: '모델·업데이트', icon: 'sparkle' },
      tools: { label: 'AI 도구', icon: 'grid' },
      insights: { label: '읽을거리', icon: 'link' }
    }
  },
  lounge: {
    path: '/makers', name: '메이커 라운지', title: '메이커 라운지', write: '메이커 라운지 글쓰기', icon: 'comment',
    description: '혼자 만드는 과정에서 얻은 경험, 막힌 문제, 첫 출시 이야기를 나눠요.',
    topics: {
      build: { label: '개발·출시기', icon: 'code' },
      question: { label: '질문', icon: 'comment' },
      feedback: { label: '피드백', icon: 'sparkle' },
      business: { label: '운영·성장', icon: 'briefcase' }
    }
  }
};

export const isSpace = kind => Object.hasOwn(spaces, kind);

export const servicePlatforms = { web: '웹', android: '안드로이드', ios: 'iOS', desktop: '데스크톱', repository: '오픈소스' };
export const serviceStages = { building: '개발 중', beta: '베타', live: '출시' };
export const feedbackKinds = { idea: '아이디어', bug: '버그 제보', question: '질문' };
