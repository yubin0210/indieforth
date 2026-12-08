import { isSpace, servicePlatforms, serviceStages, spaces } from './catalog.js';

const imageLimit = 2 * 1024 * 1024;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function readForm(request, { withImage = false } = {}) {
  const type = request.headers['content-type'] ?? '';
  const multipart = withImage && /^multipart\/form-data\s*;/i.test(type);
  if (!multipart && !/^application\/x-www-form-urlencoded(?:;|$)/i.test(type)) {
    throw new HttpError(415, '지원하는 양식으로 다시 보내주세요.');
  }
  const limit = multipart ? imageLimit + 65536 : withImage ? 65536 : 16384;
  if (Number(request.headers['content-length']) > limit) {
    request.resume();
    throw new HttpError(413, multipart ? '이미지는 2MB까지 올릴 수 있어요.' : '입력 내용이 너무 깁니다.');
  }
  let total = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    if (total > limit) {
      request.resume();
      throw new HttpError(413, '입력 내용이 너무 깁니다.');
    }
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  if (!multipart) return new URLSearchParams(body.toString());
  try {
    return await new Response(body, { headers: { 'content-type': type } }).formData();
  } catch {
    throw new HttpError(422, '첨부 파일을 읽지 못했어요. 파일을 다시 골라주세요.');
  }
}

export function field(form, key) {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}

function imageType(buffer) {
  const known = [
    ['image/png', '89504e470d0a1a0a'],
    ['image/jpeg', 'ffd8ff']
  ];
  for (const [type, signature] of known) {
    if (buffer.subarray(0, signature.length / 2).toString('hex') === signature) return type;
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function projectFields(form, existingKind) {
  const requestedKind = existingKind ?? (field(form, 'kind') || 'showcase');
  const kind = isSpace(requestedKind) ? requestedKind : 'showcase';
  const title = field(form, 'title').trim();
  const description = field(form, 'description').trim();
  const useCase = kind === 'showcase' ? field(form, 'useCase').trim() : '';
  const category = field(form, 'category');
  const url = field(form, 'url').trim();
  const platform = kind === 'showcase' ? field(form, 'platform') : '';
  const stage = kind === 'showcase' ? field(form, 'stage') : '';
  const values = { title, description, use_case: useCase, category, url, kind, platform, stage };
  if ((platform && !Object.hasOwn(servicePlatforms, platform)) || (stage && !Object.hasOwn(serviceStages, stage))) {
    return { values, error: '사용 환경과 공개 단계는 목록에서 골라주세요.' };
  }
  if (!isSpace(requestedKind)) return { values, error: '글을 올릴 공간을 골라주세요.' };
  const length = kind === 'showcase' ? 600 : 4000;
  if (!title || title.length > 80 || !description || description.length > length) {
    return { values, error: '제목은 80자, 본문은 ' + length + '자 이내로 적어주세요.' };
  }
  if (kind === 'showcase' && (!useCase || useCase.length > 120)) return { values, error: '서비스를 써볼 만한 상황을 120자 이내로 알려주세요.' };
  if (!Object.hasOwn(spaces[kind].topics, category)) return { values, error: '글의 주제를 하나 골라주세요.' };
  if (url || kind !== 'lounge') {
    try {
      const parsed = new URL(url);
      if (!/^https?:\/\//i.test(url) || parsed.username || parsed.password || parsed.href.length > 2048) throw new Error();
      values.url = parsed.href;
    } catch {
      return { values, error: 'http:// 또는 https://로 시작하는 링크를 입력해주세요.' };
    }
  }
  const upload = form.get('image');
  if (!(upload instanceof Blob) || !upload.size) return { values, removeImage: field(form, 'removeImage') === 'yes' };
  if (upload.size > imageLimit) return { values, error: '첨부 이미지는 2MB 이하로 골라주세요.' };
  const image = Buffer.from(await upload.arrayBuffer());
  const type = imageType(image);
  if (!type) return { values, error: 'PNG, JPEG 또는 WebP 이미지를 올려주세요.' };
  return { values, image, type };
}

export const validName = name => /^[\p{L}\p{M}\p{N} ._-]{2,24}$/u.test(name);
export const validPassword = password => password.length >= 10 && password.length <= 128;
export const safeNext = value => /^(?:\/projects\/(?:new(?:\?kind=(?:showcase|news|lounge)(?:&service=[1-9]\d*)?)?|[1-9]\d*(?:#discussion)?)|\/account(?:\/profile)?|\/write|\/(?:following|activity)(?:\?page=[1-9]\d*)?|\/members\/[1-9]\d*|\/trials(?:\/(?:[1-9]\d*|new(?:\?service=[1-9]\d*)?))?)$/.test(value ?? '') ? value : '/';
