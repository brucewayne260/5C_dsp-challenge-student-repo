// Quickstart page module: implements mount(root, ctx) and unmount().
// All server and file text is inserted via textContent, never innerHTML.

import {
  STEP_IDS,
  buildFrames,
  describeFrame,
  summarizeResult,
  explainImuDrift,
  chooseDominantResiduals,
  getStepFirstFrameIndex,
  formatNum,
  getFilterLabel,
} from './frames.js';
import {
  computeMapBounds,
  renderMapSvg,
  renderStripSvg,
  renderComparisonSvg,
} from './stage.js';
import { createCodePanel } from './codePanel.js';
import { STATIC, toUrl } from '../site.js';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB
const BASE_FRAME_MS = 1100;

let cleanupFns = [];

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}

function makeLegendItem(swatchClass, label) {
  const item = el('span', 'qs-legend-item');
  const swatch = el('span', `qs-swatch ${swatchClass}`);
  swatch.setAttribute('aria-hidden', 'true');
  item.append(swatch, el('span', '', label));
  return item;
}

export function unmount() {
  for (const fn of cleanupFns) {
    try {
      fn();
    } catch {
      // ignore cleanup errors
    }
  }
  cleanupFns = [];
}

export async function mount(root, ctx) {
  unmount();
  root.replaceChildren();

  let mounted = true;
  let statusTimer = null;
  let playTimer = null;
  let rafId = null;

  cleanupFns.push(() => {
    mounted = false;
    if (statusTimer !== null) clearTimeout(statusTimer);
    if (playTimer !== null) clearTimeout(playTimer);
    if (rafId !== null) cancelAnimationFrame(rafId);
  });

  // State
  let matlabState = 'off';
  let matlabError = '';
  let sampleAvailable = false;
  let stepsData = { lines: [], steps: [] };
  let stepsById = {};
  let codeData = null;

  let currentRun = null;
  let currentBounds = null;
  let frames = [];
  let stepFirstIdx = {};
  let frameIndex = 0;
  let isPlaying = false;
  let speed = 1;
  let isBusy = false;
  const runHistory = [];

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Main page container
  const page = el('div', 'qs-page');
  root.appendChild(page);

  // =========================================================================
  // 1. Header: title, two sentences, three numbered steps
  // =========================================================================
  const header = el('header', 'qs-header');
  const h1 = el('h1', 'qs-title', STATIC ? 'Quickstart: xem từng bước thuật toán' : 'Quickstart: chạy thử và xem từng bước thuật toán');
  h1.tabIndex = -1;
  const lead = el(
    'p',
    'qs-lead',
    STATIC
      ? 'Trang này phát lại một lần chạy đã lưu của thuật toán kết hợp IMU (50 lần/giây) và GPS (2 lần/giây) trên quỹ đạo 2D. Từng dòng thuật toán chạy song song với hình minh họa và số liệu thật của lần chạy đó.'
      : 'Trang này cho phép bạn chạy trực tiếp thuật toán kết hợp IMU (50 lần/giây) và GPS (2 lần/giây) trên quỹ đạo 2D. Bấm một nút để xem từng dòng thuật toán chạy song song với hình minh họa và số liệu thật của chính lượt chạy đó.',
  );

  const howList = el('ol', 'qs-how-list');
  const howItems = STATIC ? [
    ['1. Bấm Phát', 'Xem thuật toán đi qua 9 bước từ đọc dữ liệu đến tối ưu factor graph.'],
    ['2. Chọn một bước', 'Bấm tên bước, nút Lùi, Tiến hoặc kéo thanh trượt để dừng lại ở chỗ bạn muốn.'],
    ['3. Xem kết quả', 'So sánh sai số RMSE, xem quỹ đạo và tải các file của lần chạy.'],
  ] : [
    ['1. Chọn dữ liệu', 'Dùng dữ liệu mẫu với seed tùy chọn hoặc tải lên file CSV của bạn.'],
    ['2. Bấm chạy', 'Xem thuật toán đi qua 9 bước từ đọc dữ liệu đến tối ưu factor graph.'],
    ['3. Xem kết quả', 'So sánh sai số RMSE, xem quỹ đạo và tải file estimate.csv.'],
  ];
  for (const [label, desc] of howItems) {
    const li = el('li', 'qs-how-item');
    li.append(el('strong', 'qs-how-label', label), el('span', 'qs-how-desc', desc));
    howList.appendChild(li);
  }
  header.append(h1, lead, howList);
  page.appendChild(header);

  // =========================================================================
  // 2. Đầu vào
  // =========================================================================
  const inputSection = el('section', 'qs-section qs-input-section');
  inputSection.appendChild(el('h2', 'qs-section-title', 'Đầu vào'));

  const statusBanner = el('div', 'qs-status-banner');
  statusBanner.setAttribute('role', 'status');
  statusBanner.textContent = 'Đang kiểm tra trạng thái MATLAB...';
  inputSection.appendChild(statusBanner);

  const inputTabs = el('div', 'qs-tabs');
  inputTabs.setAttribute('role', 'tablist');
  const tabSampleBtn = el('button', 'qs-tab qs-tab-active', 'Dữ liệu mẫu');
  tabSampleBtn.type = 'button';
  tabSampleBtn.setAttribute('role', 'tab');
  tabSampleBtn.setAttribute('aria-selected', 'true');

  const tabUploadBtn = el('button', 'qs-tab', 'Dữ liệu của bạn');
  tabUploadBtn.type = 'button';
  tabUploadBtn.setAttribute('role', 'tab');
  tabUploadBtn.setAttribute('aria-selected', 'false');
  inputTabs.append(tabSampleBtn, tabUploadBtn);
  inputSection.appendChild(inputTabs);

  // --- Tab 1: Dữ liệu mẫu ---
  const samplePane = el('div', 'qs-input-pane');
  const sampleForm = el('form', 'qs-sample-form');

  // Seed field
  const seedField = el('div', 'qs-field');
  const seedLabel = el('label', 'qs-label', 'Số ngẫu nhiên (seed, 1–9999)');
  seedLabel.htmlFor = 'qs-seed-input';
  const seedRow = el('div', 'qs-seed-row');
  const seedInput = el('input', 'qs-input');
  seedInput.id = 'qs-seed-input';
  seedInput.type = 'number';
  seedInput.min = '1';
  seedInput.max = '9999';
  seedInput.step = '1';
  seedInput.value = '42';
  const randomSeedBtn = el('button', 'qs-btn qs-btn-secondary', 'Đổi seed');
  randomSeedBtn.type = 'button';
  seedRow.append(seedInput, randomSeedBtn);
  seedField.append(seedLabel, seedRow);

  // Filter type field
  const filterField = el('div', 'qs-field');
  const filterLabel = el('label', 'qs-label', 'Bộ lọc tín hiệu IMU');
  filterLabel.htmlFor = 'qs-filter-select';
  const filterSelect = el('select', 'qs-select');
  filterSelect.id = 'qs-filter-select';
  const filterOptions = [
    ['butterworth', 'Butterworth (thông thấp)'],
    ['fir', 'FIR (cửa sổ)'],
    ['moving_average', 'Trung bình trượt (moving average)'],
    ['none', 'Không lọc (none)'],
  ];
  for (const [val, text] of filterOptions) {
    const opt = el('option', '', text);
    opt.value = val;
    filterSelect.appendChild(opt);
  }
  filterField.append(filterLabel, filterSelect);

  // Cutoff field (1..20 Hz)
  const cutoffField = el('div', 'qs-field');
  const cutoffLabel = el('label', 'qs-label', 'Tần số cắt (1–20 Hz)');
  cutoffLabel.htmlFor = 'qs-cutoff-input';
  const cutoffInput = el('input', 'qs-input');
  cutoffInput.id = 'qs-cutoff-input';
  cutoffInput.type = 'number';
  cutoffInput.min = '1';
  cutoffInput.max = '20';
  cutoffInput.step = '0.5';
  cutoffInput.value = '5';
  cutoffField.append(cutoffLabel, cutoffInput);

  // Window field (3..25 odd)
  const windowField = el('div', 'qs-field');
  windowField.hidden = true;
  const windowLabel = el('label', 'qs-label', 'Độ rộng cửa sổ (số lẻ 3–25)');
  windowLabel.htmlFor = 'qs-window-input';
  const windowInput = el('input', 'qs-input');
  windowInput.id = 'qs-window-input';
  windowInput.type = 'number';
  windowInput.min = '3';
  windowInput.max = '25';
  windowInput.step = '2';
  windowInput.value = '5';
  windowField.append(windowLabel, windowInput);

  // Run button
  const runField = el('div', 'qs-field qs-field-action');
  const runSampleBtn = el('button', 'qs-btn qs-btn-primary', 'Chạy');
  runSampleBtn.type = 'submit';
  runField.appendChild(runSampleBtn);

  sampleForm.append(seedField, filterField, cutoffField, windowField, runField);
  samplePane.appendChild(sampleForm);

  // --- Tab 2: Dữ liệu của bạn ---
  const uploadPane = el('div', 'qs-input-pane');
  uploadPane.hidden = true;

  const uploadHint = el(
    'p',
    'qs-hint',
    'Tải lên file dữ liệu của bạn (tổng dung lượng tối đa 20 MB). Hai file imu.csv và gps.csv là bắt buộc; ground_truth.csv và metadata.json là tùy chọn.',
  );
  const uploadForm = el('form', 'qs-upload-form');

  const uploadSpecs = [
    { key: 'imu', label: 'imu.csv (bắt buộc)', cols: 'Cột: t, ax, ay, gyro', accept: '.csv,text/csv', required: true },
    { key: 'gps', label: 'gps.csv (bắt buộc)', cols: 'Cột: t, x, y', accept: '.csv,text/csv', required: true },
    { key: 'ground_truth', label: 'ground_truth.csv (tùy chọn)', cols: 'Cột: t, x, y, vx, vy, theta, omega', accept: '.csv,text/csv', required: false },
    { key: 'metadata', label: 'metadata.json (tùy chọn)', cols: 'JSON: sampling_rate, noise, trajectory', accept: '.json,application/json', required: false },
  ];

  const fileInputs = {};
  const uploadGrid = el('div', 'qs-upload-grid');
  for (const spec of uploadSpecs) {
    const box = el('div', 'qs-upload-box');
    const lbl = el('label', 'qs-label', spec.label);
    lbl.htmlFor = `qs-file-${spec.key}`;
    const colsNote = el('div', 'qs-cols-note', spec.cols);
    const inp = el('input', 'qs-file-input');
    inp.id = `qs-file-${spec.key}`;
    inp.type = 'file';
    inp.accept = spec.accept;
    fileInputs[spec.key] = inp;

    const sampleLink = el('a', 'qs-sample-link', `Tải mẫu ${spec.key === 'metadata' ? 'metadata.json' : `${spec.key}.csv`}`);
    sampleLink.href = toUrl(`/api/baseline/files/sample/${spec.key === 'metadata' ? 'metadata.json' : `${spec.key}.csv`}`);
    sampleLink.setAttribute('download', '');

    box.append(lbl, colsNote, inp, sampleLink);
    uploadGrid.appendChild(box);
  }

  const uploadActions = el('div', 'qs-upload-actions');
  const runUploadBtn = el('button', 'qs-btn qs-btn-primary', 'Chạy dữ liệu của bạn');
  runUploadBtn.type = 'submit';
  const uploadStatus = el('span', 'qs-upload-status');
  uploadActions.append(runUploadBtn, uploadStatus);

  uploadForm.append(uploadGrid, uploadActions);
  uploadPane.append(uploadHint, uploadForm);

  inputSection.append(samplePane, uploadPane);
  // Bản tĩnh không có MATLAB: chỉ còn câu nói dữ liệu nào đang được phát lại.
  if (STATIC) inputTabs.hidden = samplePane.hidden = uploadPane.hidden = true;
  page.appendChild(inputSection);

  // =========================================================================
  // 3. Trình phát (Player)
  // =========================================================================
  const playerSection = el('section', 'qs-section qs-player-section');
  playerSection.tabIndex = -1;

  const playerHead = el('div', 'qs-player-head');
  playerHead.appendChild(el('h2', 'qs-section-title', 'Trình phát từng bước'));
  const runMetaBadge = el('span', 'qs-run-meta', 'Chưa nạp lượt chạy');
  playerHead.appendChild(runMetaBadge);
  playerSection.appendChild(playerHead);

  // Warnings box (for run.warnings and converged: false)
  const warningsBox = el('div', 'qs-warnings');
  warningsBox.setAttribute('role', 'alert');
  warningsBox.hidden = true;
  playerSection.appendChild(warningsBox);

  // Split view: left code panel, right stage
  const split = el('div', 'qs-split');
  const codePanelHost = el('div', 'qs-code-panel');
  const stageHost = el('div', 'qs-stage-panel');

  const mapLegend = el('div', 'qs-legend');
  mapLegend.append(
    makeLegendItem('qs-swatch-fused', 'Kết hợp IMU + GPS'),
    makeLegendItem('qs-swatch-gps', 'GPS'),
    makeLegendItem('qs-swatch-imu', 'IMU'),
    makeLegendItem('qs-swatch-truth', 'Đường thật'),
  );
  const mapWrap = el('div', 'qs-map-wrap');
  const stripWrap = el('div', 'qs-strip-wrap');
  const topResidualsBox = el('div', 'qs-top-residuals');
  topResidualsBox.hidden = true;

  stageHost.append(mapLegend, mapWrap, stripWrap, topResidualsBox);
  split.append(codePanelHost, stageHost);
  playerSection.appendChild(split);

  // Explanation box (aria-live="polite")
  const explainBox = el('div', 'qs-explain');
  explainBox.setAttribute('aria-live', 'polite');
  const explainHead = el('div', 'qs-explain-head');
  const explainTitle = el('strong', 'qs-explain-title', 'Đang tải dữ liệu...');
  const explainBadge = el('span', 'qs-explain-badge');
  explainHead.append(explainTitle, explainBadge);
  const explainText = el('p', 'qs-explain-text', '');
  explainBox.append(explainHead, explainText);
  playerSection.appendChild(explainBox);

  // Controls bar
  const controls = el('div', 'qs-controls');
  const btnRow = el('div', 'qs-controls-buttons');

  const btnReset = el('button', 'qs-btn qs-btn-secondary', 'Về đầu');
  btnReset.type = 'button';
  const btnPrev = el('button', 'qs-btn qs-btn-secondary', 'Lùi');
  btnPrev.type = 'button';
  const btnPlay = el('button', 'qs-btn qs-btn-primary', 'Phát');
  btnPlay.type = 'button';
  const btnNext = el('button', 'qs-btn qs-btn-secondary', 'Tiến');
  btnNext.type = 'button';

  const speedGroup = el('div', 'qs-speed-group');
  speedGroup.setAttribute('role', 'group');
  speedGroup.setAttribute('aria-label', 'Tốc độ phát');
  const speedButtons = new Map();
  for (const sp of [0.5, 1, 2, 4]) {
    const b = el('button', `qs-btn qs-btn-speed${sp === 1 ? ' qs-btn-speed-active' : ''}`, `${sp}x`);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(sp === 1));
    b.addEventListener('click', () => {
      speed = sp;
      for (const [val, btn] of speedButtons.entries()) {
        btn.classList.toggle('qs-btn-speed-active', val === sp);
        btn.setAttribute('aria-pressed', String(val === sp));
      }
      if (isPlaying) {
        scheduleNextTick();
      }
    });
    speedButtons.set(sp, b);
    speedGroup.appendChild(b);
  }

  btnRow.append(btnReset, btnPrev, btnPlay, btnNext, speedGroup);

  const sliderRow = el('div', 'qs-slider-row');
  const sliderLabel = el('label', 'qs-sr-only', 'Chọn khung hình');
  sliderLabel.htmlFor = 'qs-frame-slider';
  const frameSlider = el('input', 'qs-slider');
  frameSlider.id = 'qs-frame-slider';
  frameSlider.type = 'range';
  frameSlider.min = '0';
  frameSlider.max = '0';
  frameSlider.value = '0';
  const frameCounter = el('span', 'qs-frame-counter', '0 / 0');
  sliderRow.append(sliderLabel, frameSlider, frameCounter);

  // 9-step jump list
  const stepNav = el('div', 'qs-step-nav');
  stepNav.setAttribute('aria-label', 'Chuyển nhanh tới từng bước');
  const stepJumpBtns = new Map();

  controls.append(btnRow, sliderRow, stepNav);
  playerSection.appendChild(controls);
  page.appendChild(playerSection);

  // =========================================================================
  // 4. Đầu ra (Output)
  // =========================================================================
  const outputSection = el('section', 'qs-section qs-output-section');
  outputSection.appendChild(el('h2', 'qs-section-title', 'Đầu ra'));

  const summarySentenceEl = el('p', 'qs-summary-sentence', '');
  const cardsGrid = el('div', 'qs-cards-grid');
  const imuDriftNoteEl = el('p', 'qs-imu-drift-note', '');
  const noTruthBanner = el('div', 'qs-no-truth');
  noTruthBanner.hidden = true;

  const compareWrap = el('div', 'qs-compare-wrap');
  const compareLegend = el('div', 'qs-legend');
  compareLegend.append(
    makeLegendItem('qs-swatch-truth', 'Đường thật (nét liền)'),
    makeLegendItem('qs-swatch-fused', 'Kết hợp IMU + GPS (nét liền có chấm)'),
    makeLegendItem('qs-swatch-gps', 'GPS (chấm rời)'),
    makeLegendItem('qs-swatch-imu-dashed', 'Chỉ dùng IMU (nét đứt, đi ra ngoài khung hình)'),
  );
  const compareSvgHost = el('div', 'qs-compare-svg-host');
  const compareCaption = el(
    'p',
    'qs-compare-caption',
    'Khung bản đồ căn theo đường thật, GPS và kết quả kết hợp; đường nét đứt "Chỉ dùng IMU" trôi xa nên đi ra ngoài mép khung hình.',
  );
  compareWrap.append(compareLegend, compareSvgHost, compareCaption);

  const downloadBar = el('div', 'qs-downloads');

  outputSection.append(
    summarySentenceEl,
    noTruthBanner,
    cardsGrid,
    imuDriftNoteEl,
    compareWrap,
    downloadBar,
  );
  page.appendChild(outputSection);

  // =========================================================================
  // 5. Thử tiếp (Try next + session run history table)
  // =========================================================================
  const nextSection = el('section', 'qs-section qs-next-section');
  nextSection.appendChild(el('h2', 'qs-section-title', 'Thử tiếp'));

  const expGrid = el('div', 'qs-exp-grid');

  // Experiment 1: switch filter off and compare
  const exp1 = el('div', 'qs-exp-card');
  exp1.append(
    el('h3', 'qs-exp-title', '1. Tắt bộ lọc và so sánh'),
    el('p', 'qs-exp-desc', 'Chạy lại cùng seed với bộ lọc tắt để kiểm chứng vì sao lọc tín hiệu ít làm đổi vị trí cuối cùng.'),
  );
  const exp1Btn = el('button', 'qs-btn qs-btn-secondary', 'Chạy không lọc');
  exp1Btn.type = 'button';
  exp1.appendChild(exp1Btn);

  // Experiment 2: try another seed
  const exp2 = el('div', 'qs-exp-card');
  exp2.append(
    el('h3', 'qs-exp-title', '2. Thử một seed khác'),
    el('p', 'qs-exp-desc', 'Đổi sang một bộ nhiễu ngẫu nhiên mới để xem độ ổn định của bộ giải qua nhiều lần chạy.'),
  );
  const exp2Btn = el('button', 'qs-btn qs-btn-secondary', 'Thử seed ngẫu nhiên');
  exp2Btn.type = 'button';
  exp2.appendChild(exp2Btn);

  // Experiment 3: open glossary
  const exp3 = el('div', 'qs-exp-card');
  exp3.append(
    el('h3', 'qs-exp-title', '3. Tra cứu thuật ngữ'),
    el('p', 'qs-exp-desc', 'Mở bảng thuật ngữ để xem giải thích ngắn gọn về RMSE, factor graph hoặc bộ lọc Butterworth.'),
  );
  const exp3Links = el('div', 'qs-exp-links');
  const glossaryTargets = [
    ['/glossary#rmse', 'RMSE'],
    ['/glossary#factor-graph', 'Factor graph'],
    ['/glossary#butterworth', 'Butterworth'],
  ];
  for (const [href, text] of glossaryTargets) {
    const a = el('a', 'qs-btn qs-btn-link', text);
    a.href = toUrl(href);
    a.addEventListener('click', (ev) => {
      ev.preventDefault();
      if (ctx && typeof ctx.navigate === 'function') {
        ctx.navigate(href);
      } else {
        window.location.href = href;
      }
    });
    exp3Links.appendChild(a);
  }
  exp3.appendChild(exp3Links);

  // Experiment 4: open interactive Simulation page
  const exp4 = el('div', 'qs-exp-card');
  exp4.append(
    el('h3', 'qs-exp-title', '4. Tự chỉnh tham số mô phỏng'),
    el('p', 'qs-exp-desc', 'Mở trang Mô phỏng để đổi quỹ đạo, mức nhiễu IMU/GPS, bộ lọc và xem bản đồ 2D, hình 3D cùng 6 biểu đồ trực tiếp.'),
  );
  const simLink = el('a', 'qs-btn qs-btn-link', 'Mở trang Mô phỏng');
  simLink.href = toUrl('/mo-phong');
  simLink.addEventListener('click', (ev) => {
    ev.preventDefault();
    if (ctx && typeof ctx.navigate === 'function') {
      ctx.navigate('/mo-phong');
    } else {
      window.location.href = '/mo-phong';
    }
  });
  exp4.appendChild(simLink);

  if (STATIC) {
    exp3.querySelector('.qs-exp-title').textContent = 'Tra cứu thuật ngữ';
    exp4.querySelector('.qs-exp-title').textContent = 'Xem các tình huống khác';
    exp4.querySelector('.qs-exp-desc').textContent = 'Mở trang Mô phỏng để xem kết quả khi GPS nhiễu mạnh, IMU bị lệch, mất GPS, và bản 3D.';
    expGrid.append(exp3, exp4);
  } else expGrid.append(exp1, exp2, exp3, exp4);
  nextSection.appendChild(expGrid);

  // Session run history table
  const historyWrap = el('div', 'qs-history-wrap');
  historyWrap.appendChild(el('h3', 'qs-history-title', 'Bảng các lượt chạy trong phiên này'));
  const tableScroll = el('div', 'qs-table-scroll');
  const historyTable = el('table', 'qs-history-table');
  const thead = document.createElement('thead');
  const headTr = document.createElement('tr');
  for (const col of ['#', 'Nguồn / Seed', 'Bộ lọc', 'RMSE kết hợp (m)', 'RMSE GPS (m)', 'Hội tụ']) {
    headTr.appendChild(el('th', '', col));
  }
  thead.appendChild(headTr);
  const historyTbody = document.createElement('tbody');
  historyTable.append(thead, historyTbody);
  tableScroll.appendChild(historyTable);
  historyWrap.appendChild(tableScroll);
  if (!STATIC) nextSection.appendChild(historyWrap);

  page.appendChild(nextSection);

  // =========================================================================
  // Helper logic: rendering with requestAnimationFrame only when dirty
  // =========================================================================
  let codePanel = null;

  function scheduleRender() {
    if (rafId !== null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (!mounted) return;
      drawCurrentFrame();
    });
  }

  function stopPlayback() {
    isPlaying = false;
    if (playTimer !== null) {
      clearTimeout(playTimer);
      playTimer = null;
    }
    btnPlay.textContent = 'Phát';
    btnPlay.setAttribute('aria-pressed', 'false');
  }

  function scheduleNextTick() {
    if (playTimer !== null) {
      clearTimeout(playTimer);
      playTimer = null;
    }
    if (!isPlaying || !mounted) return;
    const delay = Math.max(120, Math.round(BASE_FRAME_MS / speed));
    playTimer = setTimeout(() => {
      playTimer = null;
      if (!isPlaying || !mounted) return;
      if (frameIndex < frames.length - 1) {
        frameIndex += 1;
        scheduleRender();
        scheduleNextTick();
      } else {
        stopPlayback();
      }
    }, delay);
  }

  function startPlayback() {
    if (frames.length === 0) return;
    if (frameIndex >= frames.length - 1) {
      frameIndex = 0;
    }
    isPlaying = true;
    btnPlay.textContent = 'Dừng';
    btnPlay.setAttribute('aria-pressed', 'true');
    scheduleRender();
    scheduleNextTick();
  }

  function goToFrame(idx) {
    if (frames.length === 0) return;
    const clamped = Math.max(0, Math.min(frames.length - 1, idx));
    frameIndex = clamped;
    scheduleRender();
  }

  function jumpToStep(stepId) {
    const idx = stepFirstIdx[stepId];
    if (idx !== undefined) {
      stopPlayback();
      goToFrame(idx);
    }
  }

  function drawCurrentFrame() {
    if (!currentRun || frames.length === 0) return;
    const frame = frames[frameIndex] || frames[0];

    // Update code panel (passes whether run.restart is active so restart lines light softly on dat-cham)
    if (codePanel) {
      codePanel.setStep(frame.step, Boolean(currentRun.restart));
    }

    // Hide map legend during loc-nhieu (the filter chart has its own in-chart legend)
    mapLegend.hidden = frame.step === 'loc-nhieu';

    // Draw stage map (or filter chart) & bottom strip
    renderMapSvg(mapWrap, currentRun, frame, currentBounds);
    renderStripSvg(stripWrap, currentRun, frame);

    // Top 3 largest residuals of the dominant link type (IMU vs GPS) during tinh-do-lech
    if (frame.step === 'tinh-do-lech') {
      const iterations = Array.isArray(currentRun.iterations) ? currentRun.iterations : [];
      const prevIdx = Number.isFinite(frame.prevIteration) ? frame.prevIteration : 0;
      const iterState = iterations[prevIdx] || iterations[0];
      const analysis = chooseDominantResiduals(iterState, currentRun);
      topResidualsBox.replaceChildren();
      if (analysis.dominant === 'imu' && analysis.imu.top3.length > 0) {
        topResidualsBox.hidden = false;
        topResidualsBox.appendChild(el('strong', 'qs-top-res-title', '3 dây IMU lệch lớn nhất: '));
        const list = el('span', 'qs-top-res-list');
        analysis.imu.top3.forEach((item, i) => {
          const pill = el(
            'span',
            'qs-top-res-pill',
            `${i + 1}. Dây ${item.label} (chấm ${item.fromLabel}–${item.toLabel}): ${formatNum(item.dist, 2)} m`,
          );
          list.appendChild(pill);
        });
        topResidualsBox.appendChild(list);
      } else if (analysis.gps.top3.length > 0) {
        topResidualsBox.hidden = false;
        topResidualsBox.appendChild(el('strong', 'qs-top-res-title', '3 dây GPS lệch lớn nhất: '));
        const list = el('span', 'qs-top-res-list');
        analysis.gps.top3.forEach((item, i) => {
          const pill = el(
            'span',
            'qs-top-res-pill',
            `${i + 1}. Chấm ${item.label} (t=${formatNum(item.time, 1)} s): ${formatNum(item.dist, 2)} m`,
          );
          list.appendChild(pill);
        });
        topResidualsBox.appendChild(list);
      } else {
        topResidualsBox.hidden = true;
      }
    } else {
      topResidualsBox.hidden = true;
    }

    // Update explanation
    const desc = describeFrame(frame, currentRun, stepsById, currentBounds?.span || 100);
    explainTitle.textContent = desc.title;
    explainBadge.textContent = desc.badge;
    explainBadge.hidden = !desc.badge;
    explainText.textContent = desc.text;

    // Update controls
    frameSlider.max = String(Math.max(0, frames.length - 1));
    frameSlider.value = String(frameIndex);
    frameCounter.textContent = `${frameIndex + 1} / ${frames.length}`;
    btnPrev.disabled = frameIndex <= 0;
    btnNext.disabled = frameIndex >= frames.length - 1;

    // Update 9-step jump bar active state
    for (const [sid, btn] of stepJumpBtns.entries()) {
      const isActive = sid === frame.step;
      btn.classList.toggle('qs-step-btn-active', isActive);
      btn.setAttribute('aria-current', isActive ? 'step' : 'false');
    }

    // Highlight output cards on cham-diem
    cardsGrid.classList.toggle('qs-cards-highlight', frame.step === 'cham-diem');
  }

  function renderOutput(run) {
    summarySentenceEl.textContent = summarizeResult(run);
    imuDriftNoteEl.textContent = explainImuDrift(run);
    cardsGrid.replaceChildren();

    if (!run.metrics || !run.metrics.fused) {
      noTruthBanner.hidden = false;
      noTruthBanner.textContent =
        'Dữ liệu này không kèm đường thật (ground_truth.csv) nên không thể chấm điểm RMSE hay sai số trung bình.';
    } else {
      noTruthBanner.hidden = true;
      const cardDefs = [
        { key: 'fused', title: 'Kết hợp IMU + GPS', cls: 'qs-card-fused' },
        { key: 'gps_only', title: 'GPS', cls: 'qs-card-gps' },
        { key: 'imu_only', title: 'Chỉ dùng IMU', cls: 'qs-card-imu' },
      ];
      for (const def of cardDefs) {
        const m = run.metrics[def.key];
        const card = el('div', `qs-metric-card ${def.cls}`);
        card.appendChild(el('div', 'qs-card-label', def.title));
        const rmseVal = el('div', 'qs-card-rmse', `${formatNum(m?.rmse, 2)} m`);
        const sub = el(
          'div',
          'qs-card-sub',
          `RMSE • Sai số trung bình: ${formatNum(m?.mean, 2)} m`,
        );
        card.append(rmseVal, sub);
        cardsGrid.appendChild(card);
      }
    }

    renderComparisonSvg(compareSvgHost, run);

    // Download links
    downloadBar.replaceChildren();
    downloadBar.appendChild(el('span', 'qs-dl-label', 'Tải tệp của lượt chạy này:'));
    const runId = encodeURIComponent(run.run_id || 'sample');
    const filesToDownload = [
      { name: 'estimate.csv', primary: true },
      { name: 'imu.csv', primary: false },
      { name: 'gps.csv', primary: false },
      ...(run.truth ? [{ name: 'ground_truth.csv', primary: false }] : []),
      { name: 'metadata.json', primary: false },
    ];
    for (const f of filesToDownload) {
      const a = el(
        'a',
        f.primary ? 'qs-btn qs-btn-primary qs-dl-btn' : 'qs-btn qs-btn-secondary qs-dl-btn',
        f.name,
      );
      a.href = toUrl(`/api/baseline/files/${runId}/${f.name}`);
      a.setAttribute('download', f.name);
      downloadBar.appendChild(a);
    }
  }

  function renderHistoryTable() {
    historyTbody.replaceChildren();
    if (runHistory.length === 0) {
      const tr = document.createElement('tr');
      const td = el('td', 'qs-history-empty', 'Chưa có lượt chạy nào trong phiên này.');
      td.colSpan = 6;
      tr.appendChild(td);
      historyTbody.appendChild(tr);
      return;
    }
    runHistory.forEach((entry, idx) => {
      const tr = document.createElement('tr');
      tr.append(
        el('td', '', String(idx + 1)),
        el('td', '', entry.label),
        el('td', '', entry.filterLabel),
        el('td', '', entry.fusedRmse),
        el('td', '', entry.gpsRmse),
        el('td', '', entry.converged ? 'Có' : 'Chưa'),
      );
      historyTbody.appendChild(tr);
    });
  }

  function applyRun(run, recordInHistory = true) {
    stopPlayback();
    currentRun = run;
    currentBounds = computeMapBounds(run, false);
    frames = buildFrames(run);
    stepFirstIdx = getStepFirstFrameIndex(frames);
    frameIndex = 0;

    // Run meta badge
    const seed = run.meta?.seed;
    const srcText = run.source === 'sample' ? 'Bản mẫu lưu sẵn' : 'Chạy mới bằng MATLAB';
    const seedText = Number.isFinite(seed) ? ` • Seed ${seed}` : '';
    const filterText = ` • ${getFilterLabel(run.options?.filter)}`;
    runMetaBadge.textContent = `${srcText}${seedText}${filterText}`;

    // Warnings (run.warnings + converged === false)
    const allWarnings = Array.isArray(run.warnings) ? [...run.warnings] : [];
    if (run.converged === false) {
      allWarnings.push('Cảnh báo: bộ giải chưa hội tụ trong số vòng lặp cho phép.');
    }
    if (allWarnings.length > 0) {
      warningsBox.hidden = false;
      warningsBox.replaceChildren();
      for (const w of allWarnings) {
        warningsBox.appendChild(el('div', 'qs-warning-line', w));
      }
    } else {
      warningsBox.hidden = true;
    }

    renderOutput(run);

    if (recordInHistory) {
      const label =
        run.source === 'sample'
          ? `Mẫu sẵn (seed ${Number.isFinite(seed) ? seed : '—'})`
          : Number.isFinite(seed)
            ? `Seed ${seed}`
            : 'Dữ liệu tải lên';
      runHistory.push({
        label,
        filterLabel: getFilterLabel(run.options?.filter),
        fusedRmse: run.metrics?.fused ? formatNum(run.metrics.fused.rmse, 2) : '—',
        gpsRmse: run.metrics?.gps_only ? formatNum(run.metrics.gps_only.rmse, 2) : '—',
        converged: run.converged !== false,
      });
      renderHistoryTable();
    }

    scheduleRender();
  }

  function updateFilterFieldsVisibility() {
    const type = filterSelect.value;
    cutoffField.hidden = type === 'none' || type === 'moving_average';
    windowField.hidden = type !== 'moving_average';
  }

  function getSelectedFilterOptions() {
    const type = filterSelect.value;
    let cutoff = parseFloat(cutoffInput.value);
    if (!Number.isFinite(cutoff)) cutoff = 5;
    cutoff = Math.max(1, Math.min(20, cutoff));

    let win = parseInt(windowInput.value, 10);
    if (!Number.isFinite(win)) win = 5;
    win = Math.max(3, Math.min(25, win));
    if (win % 2 === 0) win = Math.min(25, win + 1);

    return { type, cutoff_hz: cutoff, window: win };
  }

  function updateMatlabControlsState() {
    const canRunMatlab = matlabState === 'ready';
    const isStarting = matlabState === 'starting';

    // When MATLAB is off or unavailable, disable inputs that cannot apply
    const disableCustom = !canRunMatlab;
    seedInput.disabled = disableCustom || isBusy;
    randomSeedBtn.disabled = disableCustom || isBusy;
    filterSelect.disabled = disableCustom || isBusy;
    cutoffInput.disabled = disableCustom || isBusy;
    windowInput.disabled = disableCustom || isBusy;

    for (const inp of Object.values(fileInputs)) {
      inp.disabled = disableCustom || isBusy;
    }
    runUploadBtn.disabled = disableCustom || isBusy;
    exp1Btn.disabled = disableCustom || isBusy;
    exp2Btn.disabled = disableCustom || isBusy;

    // "Chạy" still works when MATLAB is off/unavailable (loads stored sample run)
    runSampleBtn.disabled = isBusy || isStarting;

    statusBanner.classList.remove('qs-status-ready', 'qs-status-starting', 'qs-status-off');
    if (canRunMatlab) {
      statusBanner.classList.add('qs-status-ready');
      statusBanner.textContent = 'MATLAB đã sẵn sàng: bạn có thể đổi seed, đổi bộ lọc hoặc tải dữ liệu riêng để chạy trực tiếp.';
    } else if (isStarting) {
      statusBanner.classList.add('qs-status-starting');
      statusBanner.textContent = 'MATLAB đang khởi động (khoảng 6–20 giây). Trong lúc chờ, bạn vẫn có thể xem bản mẫu bên dưới.';
    } else if (STATIC) {
      statusBanner.textContent = 'Dữ liệu mẫu: seed 42, bộ lọc Butterworth 5 Hz. Muốn đổi seed, đổi bộ lọc hoặc chạy file của bạn, hãy chạy bản đầy đủ trên máy có MATLAB.';
    } else {
      statusBanner.classList.add('qs-status-off');
      const reason = matlabError ? ` (${matlabError})` : '';
      statusBanner.textContent = `MATLAB đang tắt hoặc chưa sẵn sàng${reason}: nút "Chạy" sẽ nạp kết quả mẫu lưu sẵn, nên các tùy chọn seed, bộ lọc và tải file tạm thời bị khóa.`;
    }
  }

  async function pollStatus() {
    if (!mounted) return;
    try {
      const st = await ctx.api('/api/status');
      if (!mounted) return;
      matlabState = st.matlab || 'off';
      matlabError = st.matlab_error || '';
      sampleAvailable = Boolean(st.sample);
      updateMatlabControlsState();
      if (matlabState === 'starting') {
        statusTimer = setTimeout(pollStatus, 2000);
      }
    } catch (err) {
      if (!mounted) return;
      matlabState = 'unavailable';
      matlabError = err?.message || 'không kết nối được máy chủ';
      updateMatlabControlsState();
    }
  }

  async function loadSampleRun(recordInHistory = true) {
    isBusy = true;
    updateMatlabControlsState();
    try {
      const run = await ctx.api('/api/baseline/sample');
      if (!mounted) return;
      applyRun(run, recordInHistory);
    } catch (err) {
      if (!mounted) return;
      explainTitle.textContent = 'Chưa có dữ liệu mẫu';
      explainText.textContent =
        err?.message || 'Máy chủ chưa có kết quả mẫu lưu sẵn. Hãy kiểm tra lại khi dữ liệu mẫu sẵn sàng.';
      if (ctx.toast) ctx.toast(explainText.textContent, true);
    } finally {
      isBusy = false;
      if (mounted) updateMatlabControlsState();
    }
  }

  async function runWithSampleOptions() {
    if (matlabState !== 'ready') {
      await loadSampleRun(true);
      return;
    }

    let seed = parseInt(seedInput.value, 10);
    if (!Number.isFinite(seed) || seed < 1 || seed > 9999) {
      if (ctx.toast) ctx.toast('Seed phải là số nguyên từ 1 đến 9999.', true);
      return;
    }
    const filter = getSelectedFilterOptions();

    isBusy = true;
    runSampleBtn.textContent = 'Đang chạy...';
    updateMatlabControlsState();
    try {
      const run = await ctx.api('/api/baseline/run', { seed, filter });
      if (!mounted) return;
      applyRun(run, true);
      if (ctx.toast) ctx.toast(`Đã chạy xong seed ${seed}.`, false);
    } catch (err) {
      if (!mounted) return;
      const msg = err?.message || 'Không thể chạy thuật toán trên máy chủ.';
      if (ctx.toast) ctx.toast(msg, true);
    } finally {
      isBusy = false;
      runSampleBtn.textContent = 'Chạy';
      if (mounted) updateMatlabControlsState();
    }
  }

  async function runWithUploadedFiles() {
    if (matlabState !== 'ready') {
      if (ctx.toast) ctx.toast('Cần MATLAB đang bật để chạy dữ liệu tải lên.', true);
      return;
    }
    const imuFile = fileInputs.imu.files?.[0];
    const gpsFile = fileInputs.gps.files?.[0];
    const gtFile = fileInputs.ground_truth.files?.[0] || null;
    const metaFile = fileInputs.metadata.files?.[0] || null;

    if (!imuFile || !gpsFile) {
      uploadStatus.textContent = 'Vui lòng chọn đủ cả hai file bắt buộc: imu.csv và gps.csv.';
      if (ctx.toast) ctx.toast(uploadStatus.textContent, true);
      return;
    }

    const totalSize =
      imuFile.size + gpsFile.size + (gtFile ? gtFile.size : 0) + (metaFile ? metaFile.size : 0);
    if (totalSize > MAX_UPLOAD_BYTES) {
      uploadStatus.textContent = `Tổng dung lượng vượt quá giới hạn 20 MB (${formatNum(totalSize / (1024 * 1024), 1)} MB).`;
      if (ctx.toast) ctx.toast(uploadStatus.textContent, true);
      return;
    }

    isBusy = true;
    uploadStatus.textContent = 'Đang đọc file và gửi lên máy chủ...';
    updateMatlabControlsState();
    try {
      const [imuText, gpsText, gtText, metaText] = await Promise.all([
        imuFile.text(),
        gpsFile.text(),
        gtFile ? gtFile.text() : Promise.resolve(null),
        metaFile ? metaFile.text() : Promise.resolve(null),
      ]);
      const filter = getSelectedFilterOptions();
      const run = await ctx.api('/api/baseline/run-files', {
        imu: imuText,
        gps: gpsText,
        ground_truth: gtText,
        metadata: metaText,
        filter,
      });
      if (!mounted) return;
      uploadStatus.textContent = 'Đã chạy xong dữ liệu của bạn.';
      applyRun(run, true);
      if (ctx.toast) ctx.toast('Đã chạy xong dữ liệu tải lên.', false);
    } catch (err) {
      if (!mounted) return;
      const msg = err?.message || 'Lỗi khi chạy dữ liệu tải lên.';
      uploadStatus.textContent = msg;
      if (ctx.toast) ctx.toast(msg, true);
    } finally {
      isBusy = false;
      if (mounted) updateMatlabControlsState();
    }
  }

  // =========================================================================
  // Wire up UI events
  // =========================================================================
  tabSampleBtn.addEventListener('click', () => {
    tabSampleBtn.classList.add('qs-tab-active');
    tabSampleBtn.setAttribute('aria-selected', 'true');
    tabUploadBtn.classList.remove('qs-tab-active');
    tabUploadBtn.setAttribute('aria-selected', 'false');
    samplePane.hidden = false;
    uploadPane.hidden = true;
  });

  tabUploadBtn.addEventListener('click', () => {
    tabUploadBtn.classList.add('qs-tab-active');
    tabUploadBtn.setAttribute('aria-selected', 'true');
    tabSampleBtn.classList.remove('qs-tab-active');
    tabSampleBtn.setAttribute('aria-selected', 'false');
    samplePane.hidden = true;
    uploadPane.hidden = false;
  });

  filterSelect.addEventListener('change', updateFilterFieldsVisibility);

  randomSeedBtn.addEventListener('click', () => {
    const nextSeed = Math.floor(Math.random() * 9999) + 1;
    seedInput.value = String(nextSeed);
  });

  sampleForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    runWithSampleOptions();
  });

  uploadForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    runWithUploadedFiles();
  });

  btnPlay.addEventListener('click', () => {
    if (isPlaying) stopPlayback();
    else startPlayback();
  });

  btnPrev.addEventListener('click', () => {
    stopPlayback();
    goToFrame(frameIndex - 1);
  });

  btnNext.addEventListener('click', () => {
    stopPlayback();
    goToFrame(frameIndex + 1);
  });

  btnReset.addEventListener('click', () => {
    stopPlayback();
    goToFrame(0);
  });

  frameSlider.addEventListener('input', () => {
    stopPlayback();
    goToFrame(parseInt(frameSlider.value, 10) || 0);
  });

  // Keyboard shortcuts when focus is inside playerSection and not in a text input/select
  const onPlayerKeyDown = (ev) => {
    const tag = ev.target?.tagName;
    if (tag === 'INPUT' && ev.target.type !== 'range') return;
    if (tag === 'SELECT' || tag === 'TEXTAREA') return;

    if (ev.code === 'Space' || ev.key === ' ') {
      if (tag === 'BUTTON' || tag === 'A') return;
      ev.preventDefault();
      if (isPlaying) stopPlayback();
      else startPlayback();
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      stopPlayback();
      goToFrame(frameIndex - 1);
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      stopPlayback();
      goToFrame(frameIndex + 1);
    }
  };
  playerSection.addEventListener('keydown', onPlayerKeyDown);
  cleanupFns.push(() => playerSection.removeEventListener('keydown', onPlayerKeyDown));

  // Experiment buttons
  exp1Btn.addEventListener('click', () => {
    filterSelect.value = 'none';
    updateFilterFieldsVisibility();
    runWithSampleOptions();
  });

  exp2Btn.addEventListener('click', () => {
    const nextSeed = Math.floor(Math.random() * 9999) + 1;
    seedInput.value = String(nextSeed);
    runWithSampleOptions();
  });

  // =========================================================================
  // Initial data loading (steps.json, /api/code, /api/status, /api/baseline/sample)
  // =========================================================================
  updateFilterFieldsVisibility();
  renderHistoryTable();

  // Load steps.json ({lines, steps}) first so pseudocode and step jump buttons are ready immediately
  try {
    const resp = await fetch('/content/quickstart/steps.json');
    if (resp.ok) {
      const parsed = await resp.json();
      if (parsed && Array.isArray(parsed.lines) && Array.isArray(parsed.steps)) {
        stepsData = parsed;
      }
    }
  } catch {
    stepsData = { lines: [], steps: [] };
  }
  if (!mounted) return;

  stepsById = Object.fromEntries(stepsData.steps.map((s) => [s.id, s]));

  // Populate 9-step jump buttons
  STEP_IDS.forEach((sid, idx) => {
    const title = stepsById[sid]?.title || sid;
    const btn = el('button', 'qs-step-btn', `${idx + 1}. ${title}`);
    btn.type = 'button';
    btn.addEventListener('click', () => jumpToStep(sid));
    stepJumpBtns.set(sid, btn);
    stepNav.appendChild(btn);
  });

  codePanel = createCodePanel(codePanelHost, {
    stepsData,
    codeData,
    onSelectStep: (sid) => jumpToStep(sid),
  });

  // Fetch /api/code in parallel with status & stored sample run
  const codePromise = ctx
    .api('/api/code')
    .then((data) => {
      if (!mounted) return;
      codeData = data;
      if (codePanel) codePanel.setCodeData(codeData);
    })
    .catch(() => {
      // Code MATLAB tab will display a clear fallback message
    });

  await Promise.all([pollStatus(), codePromise, loadSampleRun(true)]);

  // Respect prefers-reduced-motion: never auto-play on load
  if (prefersReducedMotion) {
    stopPlayback();
  }
}
