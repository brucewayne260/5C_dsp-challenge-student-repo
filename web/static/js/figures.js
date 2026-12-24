// Các hình vẽ bằng Plotly từ lần chạy đã lưu. Ở bản tĩnh, hình là ảnh đã chụp sẵn nên không cần Plotly.
import { STATIC, toUrl } from './site.js';
import { stillIndex, stillUrl } from './still.js';

const C = { fused: '#d9660a', gps: '#2a78d6', imu: '#7b4fc9', truth: '#2f3b4c', raw: '#aab3c2' };

let plotly = null;
function loadPlotly() {
  if (globalThis.__boot?.loadScript) {
    plotly ??= globalThis.__boot.loadScript(toUrl('/static/vendor/plotly.min.js')).then(() => window.Plotly, () => { plotly = null; throw new Error('Plotly'); });
    return plotly;
  }
  plotly ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = toUrl('/static/vendor/plotly.min.js');
    s.onload = () => resolve(window.Plotly);
    s.onerror = () => { plotly = null; reject(new Error('Plotly')); };
    document.head.append(s);
  });
  return plotly;
}

const line = (name, x, y, color, extra = {}) => ({ name, x, y, type: 'scatter', mode: 'lines', line: { color, width: 2 }, ...extra });
const dashed = (color) => ({ line: { color, width: 2, dash: 'dash' } });
const base = () => ({
  margin: { l: 52, r: 8, t: 8, b: 44 },
  font: { family: '"Segoe UI", system-ui, sans-serif', color: '#1d2433', size: 12 },
  legend: { orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom' },
  hovermode: 'closest',
});

export function mapRange(run, margin = 0.15) {
  const range = (key) => {
    const all = [...(run.truth?.[key] ?? []), ...run.gps[key]];
    const lo = Math.min(...all), hi = Math.max(...all);
    const pad = (hi - lo) * margin || 1;
    return [lo - pad, hi + pad];
  };
  return { x: range('x'), y: range('y') };
}

function leavesFrame(run) {
  const r = mapRange(run);
  const outside = (v, [lo, hi]) => v < lo || v > hi;
  return run.imu_only.x.some((v, i) => outside(v, r.x) || outside(run.imu_only.y[i], r.y));
}

// Đếm theo dữ liệu: bao nhiêu lần phải giải lại và bao nhiêu lần không hội tụ.
export function sweepNotes(sweep) {
  const levels = sweep.sweeps.flatMap((v) => v.levels.map((l) => ({ ...l, name: `${v.vary === 'gps' ? 'GPS' : 'IMU'} nhiễu gấp ${l.factor}` })));
  const list = (field) => levels.filter((l) => l[field] > 0).map((l) => `${l.name}: ${l[field]} trên ${l.runs} lần`).join('; ');
  let note = '';
  const outside = levels.some((l) => [l.fused, l.gps_only].some((m) => m && (m.mean > m.p90 || m.mean < m.p10)));
  if (outside) note += ' Đường trung bình nằm ngoài dải khi có vài lần chạy sai rất lớn.';
  if (levels.some((l) => typeof l.restarted !== 'number')) note += ' Chưa có số liệu về số lần phải giải lại từ hướng khác.';
  else {
    const again = list('restarted');
    note += again ? ` Số lần bộ giải phải giải lại từ hướng khác (${again}).` : ' Không lần nào phải giải lại từ hướng khác.';
  }
  const bad = list('not_converged');
  note += bad ? ` Số lần không hội tụ (${bad}); các lần đó vẫn được tính.` : ' Mọi lần chạy đều hội tụ.';
  return note;
}

function sweepFigure(sweep) {
  const data = [];
  const layout = base();
  const titles = { gps: 'nhiễu GPS gấp mấy lần', imu: 'nhiễu IMU gấp mấy lần' };
  sweep.sweeps.forEach((s, row) => {
    const axis = row ? { xaxis: 'x2', yaxis: 'y2' } : {};
    const x = s.levels.map((l) => l.factor);
    for (const [key, name, color, band] of [['gps_only', 'Chỉ dùng GPS', C.gps, 'rgba(42,120,214,.18)'], ['fused', 'Kết hợp IMU + GPS', C.fused, 'rgba(217,102,10,.2)']]) {
      const common = { ...axis, x, type: 'scatter', legendgroup: key, showlegend: false, hoverinfo: 'skip' };
      data.push({ ...common, y: s.levels.map((l) => l[key].p10), mode: 'lines', line: { width: 0 } });
      data.push({ ...common, y: s.levels.map((l) => l[key].p90), mode: 'lines', line: { width: 0 }, fill: 'tonexty', fillcolor: band });
      data.push({ ...common, name, showlegend: row === 0, hoverinfo: 'all', y: s.levels.map((l) => l[key].mean), mode: 'lines+markers', line: { color, width: 2, dash: key === 'gps_only' ? 'dot' : 'solid' }, marker: { color, size: 6 } });
    }
    const suffix = row ? '2' : '';
    layout['xaxis' + suffix] = { type: 'log', title: { text: titles[s.vary] }, tickvals: x, ticktext: x.map(String), anchor: 'y' + suffix };
    const ticks = [0.1, 0.3, 1, 3, 10, 30];
    layout['yaxis' + suffix] = { type: 'log', tickvals: ticks, ticktext: ticks.map(String), title: { text: 'RMSE (m)' }, domain: row ? [0, 0.38] : [0.62, 1], anchor: 'x' + suffix };
  });
  return { data, layout };
}

export const FIGURES = {
  'sai-so-theo-muc-nhieu': {
    tall: true,
    height: () => 700,
    load: async () => {
      const res = await fetch('/api/noise-sweep');
      if (!res.ok) throw new Error('noise-sweep');
      return res.json();
    },
    note: sweepNotes,
    text: 'Sai số vị trí khi nhiễu tăng, hai trục theo thang log. Ô trên đổi nhiễu GPS, ô dưới đổi nhiễu IMU. Đường là trung bình nhiều lần chạy, dải mờ chứa 80 phần trăm số lần ở giữa. Đường cam: kết hợp IMU + GPS. Đường chấm xanh: chỉ dùng GPS.',
    build: sweepFigure,
  },
  'ban-do': {
    // Chiều cao theo tỉ lệ của khung bản đồ, để màn hình hẹp không có khoảng trống.
    height: (run, width) => {
      const { x, y } = mapRange(run);
      return Math.round(Math.min(420, Math.max(260, (width - 70) * (y[1] - y[0]) / (x[1] - x[0]) + 130)));
    },
    note: (run) => (leavesFrame(run) ? ' Đường chỉ dùng IMU sai nhiều nên chạy ra ngoài khung hình.' : ''),
    text: 'Bản đồ nhìn từ trên xuống: đường thật (nét liền), các lần đo GPS (chấm rời), đường chỉ dùng IMU (nét đứt) và đường kết hợp IMU + GPS (nét liền có chấm).',
    build(run) {
      const data = [];
      if (run.truth) data.push(line('Đường thật', run.truth.x, run.truth.y, C.truth));
      data.push({ name: 'GPS', x: run.gps.x, y: run.gps.y, type: 'scatter', mode: 'markers', marker: { color: C.gps, size: 5 } });
      data.push(line('Chỉ dùng IMU', run.imu_only.x, run.imu_only.y, C.imu, dashed(C.imu)));
      data.push(line('Kết hợp IMU + GPS', run.estimate.x, run.estimate.y, C.fused, { mode: 'lines+markers', marker: { color: C.fused, size: 4 } }));
      const layout = base();
      // Khung hình theo đường thật và GPS; đường chỉ dùng IMU được phép chạy ra ngoài.
      const { x, y } = mapRange(run);
      layout.xaxis = { title: { text: 'x, hướng Đông (m)' }, range: x, constrain: 'domain' };
      layout.yaxis = { title: { text: 'y, hướng Bắc (m)' }, range: y, constrain: 'domain', scaleanchor: 'x', scaleratio: 1 };
      return { data, layout };
    },
  },
  'tin-hieu-imu': {
    tall: true,
    text: 'Ba tín hiệu IMU trong 10 giây đầu: gia tốc hướng trước, gia tốc sang trái và tốc độ quay. Mỗi ô có giá trị đo được, giá trị sau lọc (nét đứt) và giá trị thật.',
    build(run) {
      const imu = run.imu;
      const n = imu.t.filter((t) => t <= imu.t[0] + 10).length;
      const t = imu.t.slice(0, n);
      const data = [];
      ['ax', 'ay', 'gyro'].forEach((key, row) => {
        const add = (name, values, style) => values && data.push({
          name, x: t, y: values.slice(0, n), type: 'scatter', mode: 'lines', line: style,
          yaxis: row ? `y${row + 1}` : 'y', legendgroup: name, showlegend: row === 0,
        });
        add('Đo được', imu[key], { color: C.raw, width: 1 });
        add('Sau lọc', imu[`${key}_used`], { color: C.imu, width: 2, dash: 'dash' });
        add('Giá trị thật', imu[`${key}_true`], { color: C.truth, width: 1.5 });
      });
      const layout = base();
      layout.xaxis = { title: { text: 'thời gian (s)' }, anchor: 'y3' };
      layout.yaxis = { title: { text: 'ax (m/s²)' }, domain: [0.70, 1] };
      layout.yaxis2 = { title: { text: 'ay (m/s²)' }, domain: [0.35, 0.65] };
      layout.yaxis3 = { title: { text: 'quay (rad/s)' }, domain: [0, 0.30] };
      return { data, layout };
    },
  },
  'sai-so-theo-thoi-gian': {
    needsTruth: true,
    text: 'Khoảng cách tới đường thật theo thời gian, tính tại các thời điểm có GPS: chỉ GPS (chấm rời), chỉ dùng IMU (nét đứt) và kết hợp (nét liền).',
    build(run) {
      const e = run.errors;
      const data = [
        { name: 'GPS', x: e.t, y: e.gps_only, type: 'scatter', mode: 'markers', marker: { color: C.gps, size: 5 } },
        line('Chỉ dùng IMU', e.t, e.imu_only, C.imu, dashed(C.imu)),
        line('Kết hợp IMU + GPS', e.t, e.fused, C.fused),
      ];
      const layout = base();
      layout.xaxis = { title: { text: 'thời gian (s)' } };
      layout.yaxis = { title: { text: 'sai số vị trí (m)' }, rangemode: 'tozero' };
      return { data, layout };
    },
  },
};

export async function drawFigure(host, name, run) {
  const figure = FIGURES[name];
  const box = document.createElement('div');
  host.append(box);
  const missing = (text) => { box.className = 'plot plot-missing'; box.textContent = text; };
  if (!figure) return missing(`Không có hình tên “${name}”.`);
  let source = run;
  if (figure.load) {
    try { source = await figure.load(); } catch { source = null; }
  }
  if (!source || (figure.needsTruth && !source.errors)) return missing('Chưa có số liệu để vẽ hình này.');
  box.className = figure.tall ? 'plot tall' : 'plot';
  box.setAttribute('role', 'img');
  const text = figure.text + (figure.note?.(source) ?? '');
  box.setAttribute('aria-label', text);
  const caption = document.createElement('figcaption');
  caption.textContent = text;
  host.append(caption);
  if (STATIC) {
    try {
      const { wide, narrow } = (await stillIndex()).figures[name];
      const picture = document.createElement('picture');
      const small = Object.assign(document.createElement('source'), { media: '(max-width: 600px)', srcset: stillUrl(narrow.file), width: narrow.w, height: narrow.h });
      picture.append(small, Object.assign(document.createElement('img'), { src: stillUrl(wide.file), width: wide.w, height: wide.h, alt: '', loading: 'lazy' }));
      box.className = 'plot still';
      box.replaceChildren(picture);
    } catch (err) {
      console.error(err);
      missing('Không mở được hình này.');
    }
    return;
  }
  try {
    const Plotly = await loadPlotly();
    await new Promise((r) => requestAnimationFrame(r));
    if (!box.isConnected) return;
    if (figure.height) box.style.height = `${figure.height(source, box.clientWidth)}px`;
    const { data, layout } = figure.build(source);
    await Plotly.newPlot(box, data, layout, { responsive: true, displaylogo: false, displayModeBar: false });
  } catch (err) {
    console.error(err);
    missing('Không vẽ được hình này.');
  }
}
