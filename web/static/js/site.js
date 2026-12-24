// Trang đang chạy ở đâu: trên máy (có máy chủ Python, gốc "/") hay là bản tĩnh (chỉ có file, có thể nằm trong thư mục con).
// Bản tĩnh do web/tools/build_static.py tạo; nó ghi globalThis.__site vào index.html. Không có __site thì mọi hàm ở đây giữ nguyên địa chỉ.
const site = globalThis.__site ?? {};
export const STATIC = site.static === true;
export const BASE = typeof site.base === 'string' ? site.base : '/';
export const REPO = typeof site.repo === 'string' ? site.repo : null;

export const NO_SERVER = 'Bản web này chỉ có kết quả đã tính sẵn, không chạy được phép tính mới.';

// Địa chỉ trong web ("/mo-phong?x#y") thành địa chỉ thật; base luôn kết thúc bằng "/".
export const toUrl = (path, base = BASE) => (/^\/(?!\/)/.test(path) ? base + path.slice(1) : path);

// Ngược lại, chỉ nhận phần đường dẫn (location.pathname).
export function toRoute(pathname, base = BASE) {
  if (`${pathname}/` === base) return '/';
  return pathname.startsWith(base) ? `/${pathname.slice(base.length)}` : pathname;
}

// Câu trả lời của máy chủ được lưu thành file: /api/sim/samples -> api/sim/samples.json.
export function dataUrl(path, base = BASE) {
  const name = path.split(/[?#]/)[0];
  if (!name.startsWith('/api/')) return toUrl(path, base);
  return toUrl(/\.(csv|json)$/.test(name) ? name : `${name}.json`, base);
}

// fetch của bản tĩnh: yêu cầu GET đọc file đã lưu, yêu cầu gửi lên máy chủ bị từ chối ngay tại chỗ.
export function staticFetch(realFetch, base = BASE) {
  return (input, init) => {
    if (typeof input !== 'string') return realFetch(input, init);
    const method = String(init?.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && input.startsWith('/api/')) {
      return Promise.resolve(new Response(JSON.stringify({ error: NO_SERVER }), { status: 501, headers: { 'Content-Type': 'application/json' } }));
    }
    return realFetch(dataUrl(input, base), init);
  };
}

// Trang Mô phỏng của bản tĩnh mở bằng ảnh; live=1 là phần phát lại chuyển động.
export const isLive = (search) => !STATIC || new URLSearchParams(search).has('live');
export const keepLive = (query, isStatic = STATIC) => (isStatic ? `${query}${query.includes('?') ? '&' : '?'}live=1` : query);
