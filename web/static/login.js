// Trang đăng nhập. Không tải gì từ bên ngoài; chỉ dùng chính tệp này.

// Địa chỉ quay lại sau đăng nhập (next), cùng luật với máy chủ (kế hoạch 10.13):
// tối đa 512 ký tự thô, chỉ các ký tự A-Z a-z 0-9 / - . _ ~ ? = & %, mỗi % kèm hai chữ số hex;
// sau khi giải mã một lần: bắt đầu bằng đúng một "/" (không "//", không "/\"), không có "\",
// không có ký tự điều khiển, không còn %2f hay %5c; cuối cùng phải cùng nguồn gốc với trang này.
export function safeNext(value, origin = typeof location !== 'undefined' ? location.origin : 'http://127.0.0.1') {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) return '/';
  if (!/^[A-Za-z0-9/\-._~?=&%]+$/.test(value)) return '/';
  if (/%(?![0-9A-Fa-f]{2})/.test(value)) return '/';
  let decoded;
  try { decoded = decodeURIComponent(value); } catch { return '/'; }
  if (!decoded.startsWith('/') || decoded.startsWith('//') || decoded.startsWith('/\\')) return '/';
  if (/[\\\u0000-\u001f\u007f-\u009f]/.test(decoded)) return '/';
  if (/%(2f|5c)/i.test(decoded)) return '/';
  try {
    if (new URL(decoded, origin).origin !== origin) return '/';
  } catch { return '/'; }
  // Quay lại chính trang đăng nhập thì vô nghĩa.
  if (decoded === '/dang-nhap' || decoded.startsWith('/dang-nhap?') || decoded.startsWith('/dang-nhap/')) return '/';
  return value;
}

const minutes = (seconds) => Math.max(1, Math.ceil(seconds / 60));

// Câu hiện cho người đọc: ưu tiên câu của máy chủ, nếu không có thì câu chung cho từng mã.
export function sentence(status, data, retryAfter) {
  const server = typeof data?.error === 'string' ? data.error : '';
  if (status === 423) {
    const wait = Number(data?.retry_after_s ?? retryAfter);
    return server || `Đăng nhập đang tạm đóng${Number.isFinite(wait) && wait > 0 ? ` khoảng ${minutes(wait)} phút` : ''}. Hãy thử lại sau.`;
  }
  if (server) return server;
  if (status === 401) return 'Mật khẩu chưa đúng.';
  if (status === 429) return 'Có quá nhiều lần thử. Hãy chờ vài giây rồi thử lại.';
  if (status === 503) return 'Hiện có quá nhiều người đang dùng. Hãy thử lại sau ít phút.';
  return `Máy chủ báo lỗi (${status}).`;
}

// Chỉ chạy trên trang đăng nhập (trang chính cũng nạp tệp này để dùng safeNext).
const form = typeof document !== 'undefined' ? document.getElementById('form') : null;
if (form) {
  const input = document.getElementById('password');
  const button = document.getElementById('submit');
  const message = document.getElementById('message');
  const next = safeNext(new URLSearchParams(location.search).get('next'));
  const show = (text) => { message.textContent = text; message.hidden = !text; };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    show('');
    button.disabled = true;
    try {
      const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: input.value }) });
      let data = null;
      try { data = await res.json(); } catch { /* không phải JSON */ }
      if (res.ok) {
        input.value = '';
        location.replace(decodeURIComponent(next));
        return;
      }
      show(sentence(res.status, data, Number(res.headers.get('Retry-After'))));
      input.value = '';
      input.focus();
    } catch {
      show('Không kết nối được tới máy chủ.');
    } finally {
      button.disabled = false;
    }
  });
  // Chỉ bật nút sau khi đã gắn xử lý gửi, nên mật khẩu không thể đi bằng cách nào khác ngoài POST tới /api/login.
  button.disabled = false;
  document.documentElement.setAttribute('data-ready', '1');
}
