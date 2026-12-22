// Hình do MATLAB vẽ, tải dữ liệu, chép đường dẫn và đường sai số theo mức nhiễu.
const FILES = ['imu.csv', 'gps.csv', 'ground_truth.csv', 'metadata.json', 'estimate.csv'];

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// Mở hộp thoại; tự gỡ khi đóng.
function dialog(title, ...body) {
  const close = el('button', { type: 'button' }, 'Đóng');
  const box = el('dialog', { className: 'sim-dialog' }, el('h2', {}, title), ...body, close);
  box.setAttribute('aria-label', title);
  close.addEventListener('click', () => box.close());
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
  return box;
}

export const FIGURE_WAIT = 'MATLAB đang vẽ hình. Lần đầu sau khi mở mất khoảng 20 giây, các lần sau vài giây. Trong lúc đó thanh trượt phải chờ.';

// onBusy báo cho trang biết MATLAB còn đang vẽ, kể cả khi hộp thoại đã đóng.
export async function showFigure(params, onBusy = () => {}) {
  const status = el('p', {}, FIGURE_WAIT);
  onBusy(true);
  const box = dialog('Hình do MATLAB vẽ', status);
  try {
    const res = await fetch('/api/sim/figure', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ params }) });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'MATLAB chưa vẽ được hình.');
    const url = URL.createObjectURL(await res.blob());
    box.addEventListener('close', () => URL.revokeObjectURL(url));
    status.replaceWith(el('img', { src: url, alt: 'Đường đi, sai số theo thời gian và phổ tần số do MATLAB vẽ' }));
  } catch (err) {
    // Lỗi mạng của trình duyệt (kết nối bị đóng) là tiếng Anh; các lỗi có câu của máy chủ (429, 503...) giữ nguyên.
    status.textContent = err instanceof TypeError ? 'Không kết nối được tới máy chủ.' : err.message;
  } finally {
    onBusy(false);
  }
}

export async function showDownload(ctx, params) {
  try {
    const { run_id } = await ctx.api('/api/sim/download', { params });
    dialog('Tải dữ liệu', el('ul', {}, ...FILES.map((name) => el('li', {}, el('a', { href: `/api/baseline/files/${run_id}/${name}`, download: name }, name)))));
  } catch (err) {
    ctx.toast(err.message, true);
  }
}

export async function copyAddress(ctx) {
  try {
    await navigator.clipboard.writeText(location.href);
    ctx.toast('Đã chép đường dẫn.');
  } catch {
    dialog('Đường dẫn', el('input', { type: 'text', readOnly: true, value: location.href }));
  }
}

// Đường sai số theo mức nhiễu: gọi MATLAB từng phần, hỏi tiến độ, dừng được.
export function createSweep({ ctx, getParams, views }) {
  let id = null;
  let timer = null;
  let turn = 0;      // tăng khi bắt đầu hoặc dừng, để bỏ câu trả lời cũ
  const vary = el('select', {}, el('option', { value: 'gps' }, 'Đổi nhiễu GPS'), el('option', { value: 'imu' }, 'Đổi nhiễu IMU'));
  const seeds = el('select', {}, ...[10, 20, 50].map((n) => el('option', { value: String(n) }, `${n} lần chạy mỗi mức`)));
  vary.setAttribute('aria-label', 'Đổi nhiễu nào');
  seeds.setAttribute('aria-label', 'Số lần chạy mỗi mức');
  const start = el('button', { type: 'button' }, 'Tính đường sai số');
  const stop = el('button', { type: 'button', hidden: true }, 'Dừng');
  const bar = el('progress', { hidden: true, max: 1, value: 0 });
  const status = el('p', {});
  status.setAttribute('aria-live', 'polite');

  function finish(text) {
    clearTimeout(timer);
    id = null;
    bar.hidden = stop.hidden = true;
    start.disabled = false;
    status.textContent = text;
  }

  async function halt(text) {
    const running = id;
    turn++;
    finish(text);
    if (running !== null) await ctx.api(`/api/sim/sweep/${running}/stop`, {}).catch(() => {});
  }

  async function poll(mine, which) {
    try {
      const answer = await ctx.api(`/api/sim/sweep/${id}`);
      if (mine !== turn) return;
      bar.max = answer.total;
      bar.value = answer.done;
      views.setNoiseCurve(answer.levels, which);
      if (answer.state === 'failed') return finish(answer.error || 'MATLAB chưa tính xong đường sai số.');
      // Bị dừng từ nơi khác, ví dụ một thẻ trình duyệt khác bắt đầu phép so sánh mới.
      if (answer.state === 'stopped') return finish(answer.error || 'Phép so sánh đã bị dừng.');
      if (answer.state === 'done' || answer.done >= answer.total) return finish('Đã tính xong.');
      status.textContent = `Đã chạy ${answer.done} trên ${answer.total} lần.`;
      timer = setTimeout(() => poll(mine, which), 500);
    } catch (err) {
      if (mine === turn) finish(err.message);
    }
  }

  start.addEventListener('click', async () => {
    const mine = ++turn;
    start.disabled = true;
    bar.hidden = stop.hidden = false;
    bar.value = 0;
    status.textContent = 'Đang bắt đầu...';
    try {
      const answer = await ctx.api('/api/sim/sweep', { params: getParams(), vary: vary.value, seeds: Number(seeds.value) });
      if (mine !== turn) return ctx.api(`/api/sim/sweep/${answer.id}/stop`, {}).catch(() => {});
      id = answer.id;
      poll(mine, vary.value);
    } catch (err) {
      if (mine === turn) finish(err.message);
    }
  });
  stop.addEventListener('click', () => halt('Đã dừng.'));

  return {
    element: el('div', { className: 'sim-sweep' }, vary, seeds, start, stop, bar, status),
    lock(value) { start.disabled = value; },
    destroy() { halt(''); },
  };
}
