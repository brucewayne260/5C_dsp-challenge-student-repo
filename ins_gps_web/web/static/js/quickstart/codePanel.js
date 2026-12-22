// Left panel of the Quickstart player: "Mã giả" (Gaddis pseudocode with Vietnamese comments)
// and "Code MATLAB". Uses textContent everywhere; scrolls only inside the panel container.

const MARKER_RE = /^\s*%\s*(>>>|<<<)\s+\S+\s*$/;

// Gaddis Pseudocode keywords to render slightly stronger (safe DOM tokenization, never innerHTML)
const KEYWORD_RE =
  /\b(End Function|End For|End If|For Each|Function|Read|From|For|In|To|Between|And|AND|Or|OR|Not|NOT|If|Then|Else|Do|While|Until|Return|Display|Is|Available)\b/g;

function appendHighlightedCode(el, text) {
  let last = 0;
  KEYWORD_RE.lastIndex = 0;
  let m;
  while ((m = KEYWORD_RE.exec(text)) !== null) {
    if (m.index > last) {
      el.appendChild(document.createTextNode(text.slice(last, m.index)));
    }
    const kw = document.createElement('span');
    kw.className = 'qs-kw';
    kw.textContent = m[0];
    el.appendChild(kw);
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    el.appendChild(document.createTextNode(text.slice(last)));
  }
}

function makePseudoLineEl(line) {
  const row = document.createElement('span');
  row.className = `qs-pseudo-line${line.kind === 'comment' ? ' qs-pseudo-comment' : ''}`;
  const indent = Number.isFinite(line.indent) ? line.indent : 0;
  row.style.setProperty('--qs-indent', String(indent));
  if (line.kind === 'comment') {
    row.textContent = line.text;
  } else {
    appendHighlightedCode(row, line.text);
  }
  return row;
}

export function createCodePanel(container, { stepsData, codeData, onSelectStep }) {
  let activeTab = 'pseudo'; // 'pseudo' | 'matlab'
  let currentStepId = null;
  let currentHasRestart = false;
  let currentMatlabFile = null;
  const matlabLineEls = new Map(); // 1-based line number -> DOM element

  const lines = Array.isArray(stepsData?.lines) ? stepsData.lines : [];
  const stepsById = Object.fromEntries(
    (Array.isArray(stepsData?.steps) ? stepsData.steps : []).map((s) => [s.id, s]),
  );

  container.replaceChildren();

  const tabsBar = document.createElement('div');
  tabsBar.className = 'qs-tabs';
  tabsBar.setAttribute('role', 'tablist');

  const btnPseudo = document.createElement('button');
  btnPseudo.type = 'button';
  btnPseudo.className = 'qs-tab qs-tab-active';
  btnPseudo.setAttribute('role', 'tab');
  btnPseudo.setAttribute('aria-selected', 'true');
  btnPseudo.textContent = 'Mã giả';

  const btnMatlab = document.createElement('button');
  btnMatlab.type = 'button';
  btnMatlab.className = 'qs-tab';
  btnMatlab.setAttribute('role', 'tab');
  btnMatlab.setAttribute('aria-selected', 'false');
  btnMatlab.textContent = 'Code MATLAB';

  tabsBar.append(btnPseudo, btnMatlab);

  const fileHeader = document.createElement('div');
  fileHeader.className = 'qs-code-file';
  fileHeader.hidden = true;

  const body = document.createElement('div');
  body.className = 'qs-code-body';

  const pseudoPane = document.createElement('div');
  pseudoPane.className = 'qs-pseudo-list';

  const matlabPane = document.createElement('div');
  matlabPane.className = 'qs-matlab-code';
  matlabPane.hidden = true;

  body.append(pseudoPane, matlabPane);
  container.append(tabsBar, fileHeader, body);

  // Group contiguous lines with the same non-null step id into ONE button-like group.
  // Lines with id === null render as non-interactive rows (softly lit via loopSteps / when:restart).
  const stepGroups = new Map(); // stepId -> button element
  const auxRows = []; // { line, row }

  let idx = 0;
  while (idx < lines.length) {
    const line = lines[idx];
    if (line.id) {
      const sid = line.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'qs-pseudo-group';
      btn.dataset.stepId = sid;
      const stepTitle = stepsById[sid]?.title || sid;
      btn.setAttribute('aria-label', `Chuyển tới bước: ${stepTitle}`);

      while (idx < lines.length && lines[idx].id === sid) {
        btn.appendChild(makePseudoLineEl(lines[idx]));
        idx += 1;
      }

      btn.addEventListener('click', () => {
        if (onSelectStep) onSelectStep(sid);
      });
      pseudoPane.appendChild(btn);
      stepGroups.set(sid, btn);
    } else {
      const row = document.createElement('div');
      row.className = 'qs-pseudo-aux';
      row.appendChild(makePseudoLineEl(line));
      pseudoPane.appendChild(row);
      auxRows.push({ line, row });
      idx += 1;
    }
  }

  function scrollGroupIntoViewInsideBody(el) {
    if (!el) return;
    const bodyRect = body.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const elTop = elRect.top - bodyRect.top + body.scrollTop;
    const elBottom = elTop + elRect.height;
    const viewTop = body.scrollTop;
    const viewBottom = viewTop + body.clientHeight;

    // Ensure the whole lit group is visible inside the panel, never scrolling the page
    if (elRect.height >= body.clientHeight) {
      body.scrollTop = Math.max(0, elTop - 8);
    } else if (elTop < viewTop + 8) {
      body.scrollTop = Math.max(0, elTop - 16);
    } else if (elBottom > viewBottom - 8) {
      body.scrollTop = Math.max(0, elBottom - body.clientHeight + 16);
    }
  }

  function renderMatlabForStep(stepId) {
    if (!codeData || !codeData.steps || !codeData.files) {
      fileHeader.hidden = false;
      fileHeader.textContent = 'Chưa tải được mã nguồn MATLAB từ máy chủ.';
      matlabPane.replaceChildren();
      return;
    }

    const info = codeData.steps[stepId];
    if (!info || !codeData.files[info.file]) {
      fileHeader.hidden = false;
      fileHeader.textContent = `Không tìm thấy đoạn mã cho bước "${stepId}".`;
      matlabPane.replaceChildren();
      return;
    }

    fileHeader.hidden = false;
    fileHeader.textContent = `${info.file} (dòng ${info.start}–${info.end})`;

    if (currentMatlabFile !== info.file) {
      currentMatlabFile = info.file;
      matlabLineEls.clear();
      const frag = document.createDocumentFragment();
      const mLines = codeData.files[info.file].split(/\r?\n/);

      for (let i = 0; i < mLines.length; i++) {
        const lineNo = i + 1;
        const rawText = mLines[i];
        if (MARKER_RE.test(rawText)) continue;

        const row = document.createElement('div');
        row.className = 'qs-m-line';

        const numEl = document.createElement('span');
        numEl.className = 'qs-m-num';
        numEl.textContent = String(lineNo);

        const textEl = document.createElement('span');
        textEl.className = 'qs-m-text';
        textEl.textContent = rawText.length > 0 ? rawText : ' ';

        row.append(numEl, textEl);
        frag.appendChild(row);
        matlabLineEls.set(lineNo, row);
      }
      matlabPane.replaceChildren(frag);
    }

    let firstHighlighted = null;
    for (const [lineNo, row] of matlabLineEls.entries()) {
      const isHit = lineNo >= info.start && lineNo <= info.end;
      row.classList.toggle('qs-code-line-active', isHit);
      if (isHit && !firstHighlighted) firstHighlighted = row;
    }

    if (activeTab === 'matlab' && firstHighlighted) {
      scrollGroupIntoViewInsideBody(firstHighlighted);
    }
  }

  function updatePseudoForStep(stepId, hasRestart) {
    let activeEl = null;
    for (const [sid, btn] of stepGroups.entries()) {
      const isHit = sid === stepId;
      btn.classList.toggle('qs-code-line-active', isHit);
      btn.setAttribute('aria-current', isHit ? 'step' : 'false');
      if (isHit) activeEl = btn;
    }

    for (const { line, row } of auxRows) {
      const inLoop = Array.isArray(line.loopSteps) && line.loopSteps.includes(stepId);
      const isRestartLit = line.when === 'restart' && stepId === 'dat-cham' && Boolean(hasRestart);
      row.classList.toggle('qs-code-line-loop', inLoop || isRestartLit);
    }

    if (activeTab === 'pseudo' && activeEl) {
      scrollGroupIntoViewInsideBody(activeEl);
    }
  }

  function setTab(tab) {
    activeTab = tab;
    const isPseudo = tab === 'pseudo';
    btnPseudo.classList.toggle('qs-tab-active', isPseudo);
    btnPseudo.setAttribute('aria-selected', String(isPseudo));
    btnMatlab.classList.toggle('qs-tab-active', !isPseudo);
    btnMatlab.setAttribute('aria-selected', String(!isPseudo));
    pseudoPane.hidden = !isPseudo;
    matlabPane.hidden = isPseudo;
    fileHeader.hidden = isPseudo;
    if (currentStepId) {
      if (isPseudo) updatePseudoForStep(currentStepId, currentHasRestart);
      else renderMatlabForStep(currentStepId);
    }
  }

  btnPseudo.addEventListener('click', () => setTab('pseudo'));
  btnMatlab.addEventListener('click', () => setTab('matlab'));

  return {
    setStep(stepId, hasRestart = false) {
      currentStepId = stepId;
      currentHasRestart = Boolean(hasRestart);
      updatePseudoForStep(stepId, currentHasRestart);
      if (activeTab === 'matlab') {
        renderMatlabForStep(stepId);
      }
    },
    setCodeData(newCodeData) {
      codeData = newCodeData;
      currentMatlabFile = null;
      if (currentStepId && activeTab === 'matlab') {
        renderMatlabForStep(currentStepId);
      }
    },
  };
}
