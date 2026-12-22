// Thanh phát dùng chung cho tab 2D và 3D (mô-đun vẽ của hai tab có cùng các hàm thời gian).
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function createPlayback(views) {
  const play = el('button', { type: 'button' }, 'Phát');
  const time = el('input', { type: 'range', min: 0, max: 0, step: 0.01, value: 0 });
  time.setAttribute('aria-label', 'Thời gian');
  const clock = el('output', {}, '0.0 s');
  const speed = el('select', {}, ...[0.5, 1, 2, 4, 8].map((v) => el('option', { value: String(v), selected: v === 1 }, `${v}x`)));
  speed.setAttribute('aria-label', 'Tốc độ');
  let playing = false;
  const setPlaying = (value) => {
    playing = value;
    play.textContent = value ? 'Dừng' : 'Phát';
    if (value) views.play(Number(speed.value));
    else views.pause();
  };
  play.addEventListener('click', () => setPlaying(!playing));
  speed.addEventListener('change', () => playing && views.play(Number(speed.value)));
  time.addEventListener('input', () => {
    setPlaying(false);
    views.setTime(Number(time.value));
    clock.textContent = `${Number(time.value).toFixed(1)} s`;
  });
  views.onTime((t) => {
    time.value = t;
    clock.textContent = `${t.toFixed(1)} s`;
    if (playing && t >= Number(time.max)) setPlaying(false);
  });
  return {
    element: el('div', { className: 'sim-playback' }, play, time, clock, speed),
    setEnd(t) { time.max = t; },
  };
}
