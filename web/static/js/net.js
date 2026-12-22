// Xử lý chung các mã trả lời của chế độ công khai cho mọi luồng yêu cầu của trang chính.
// Thuần hàm (nhận fetch từ ngoài), kiểm thử bằng Node; app.js gắn vào api() và vào window.fetch.
import { safeNext } from '../login.js';

export const LOGIN = '/dang-nhap';

// Địa chỉ đăng nhập kèm đường dẫn hiện tại để quay lại sau; chỉ khi đường dẫn qua được luật của kế hoạch 10.13.
export function loginUrl(path) {
  const ok = safeNext(typeof path === 'string' ? path : '');
  return ok === '/' ? LOGIN : `${LOGIN}?next=${encodeURIComponent(ok)}`;
}

const FALLBACK = {
  413: 'Dữ liệu gửi lên quá lớn.',
  423: 'Đăng nhập đang tạm đóng. Hãy thử lại sau.',
  429: 'Bạn thao tác quá nhanh. Hãy chờ vài giây rồi thử lại.',
  503: 'Máy chủ đang bận vì nhiều người dùng cùng lúc. Hãy thử lại sau vài giây.',
};

// Lỗi cho người đọc: câu của máy chủ nếu có, và thêm thời gian chờ nếu máy chủ nêu.
export function explain(status, data, retryAfter) {
  const own = typeof data?.error === 'string' && data.error ? data.error : (FALLBACK[status] ?? `Máy chủ báo lỗi (${status}).`);
  const wait = Number(retryAfter);
  const hint = [429, 503].includes(status) && Number.isFinite(wait) && wait > 0 && !/\d+\s*giây/.test(own) ? ` Hãy thử lại sau khoảng ${Math.ceil(wait)} giây.` : '';
  return own + hint;
}

// 409: việc đang chờ của mình bị việc mới hơn của cùng phiên thay; không báo lỗi.
export const isReplaced = (error) => error?.status === 409;

// Kiểm tra trước khi gửi: thân quá giới hạn thì máy chủ đóng kết nối không đọc, trình duyệt chỉ báo lỗi mạng.
// Giới hạn lấy từ máy chủ (/api/status limits.body_bytes), không gõ hai lần.
export const bodyBytes = (object) => new TextEncoder().encode(JSON.stringify(object)).length;

export function uploadTooLarge(bytes, limit) {
  if (!Number.isFinite(limit) || limit <= 0 || bytes <= limit) return null;
  const mb = (n) => (n / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
  return `Dữ liệu tải lên là ${mb(bytes)} MB, vượt giới hạn ${mb(limit)} MB của máy chủ này. Hãy cắt bớt dòng hoặc chọn file nhỏ hơn.`;
}

const sameSite = (url) => typeof url === 'string' ? url.startsWith('/') && !url.startsWith('//') : false;

// fetch bọc lại: mã 401 ở bất kỳ yêu cầu nào của trang này (trừ đăng nhập) đưa người đọc về trang đăng nhập.
export function gateFetch(realFetch, onLogin) {
  return async (input, init) => {
    const res = await realFetch(input, init);
    const url = typeof input === 'string' ? input : input?.url;
    if (res.status === 401 && sameSite(url) && !url.startsWith('/api/login') && !url.startsWith(LOGIN)) onLogin();
    return res;
  };
}

// Một yêu cầu JSON của trang: gửi, đọc, và đổi mã lỗi thành câu cho người đọc.
export async function request(fetchFn, path, body, { limit, onLogin = () => {} } = {}) {
  let init;
  if (body !== undefined) {
    const text = JSON.stringify(body);
    const tooLarge = uploadTooLarge(new TextEncoder().encode(text).length, limit);
    if (tooLarge) throw Object.assign(new Error(tooLarge), { key: null, status: 413, local: true });
    init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text };
  }
  let res;
  try {
    res = await fetchFn(path, init);
  } catch {
    throw new Error('Không kết nối được tới máy chủ.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* trả lời không phải JSON */ }
  if (res.status === 401) {
    onLogin();
    throw Object.assign(new Error('Phiên đã hết. Đang chuyển tới trang đăng nhập.'), { key: null, status: 401 });
  }
  if (!res.ok || data === null) {
    throw Object.assign(new Error(explain(res.status, data, res.headers?.get?.('Retry-After'))), { key: data?.key ?? null, status: res.status, retryAfter: Number(res.headers?.get?.('Retry-After')) || data?.retry_after_s || null });
  }
  return data;
}
