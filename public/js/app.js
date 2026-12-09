(() => {
const { PR_CODE_LINES, CATEGORIES, TRAPS_DATA, REFACTORED_FILES, INTERVIEW_QA, initSimulators } = window.SB2026;

// 安全 HTML 跳脫 + 輕量 Java 語法高亮（完整保留泛型 < > 符號）
function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function highlightJavaLine(rawLine) {
  const trimmed = rawLine.trim();
  if (trimmed.startsWith('//')) {
    return `<span class="tok-cmt">${escapeHtml(rawLine)}</span>`;
  }

  // 以單次正規表達式切分字串、註解、Annotation、關鍵字與數字，避免二次替換污染 HTML 標籤
  const tokenRegex = /(\/\/.*$)|("(?:\\.|[^"\\])*")|(@[A-Za-z_][\w.]*)|\b(package|import|public|private|protected|class|interface|record|enum|final|static|void|boolean|int|double|long|return|new|if|for|throws|throw|synchronized|this|true|false|null)\b|\b(\d+)\b/g;

  let result = '';
  let lastIndex = 0;
  let match;

  while ((match = tokenRegex.exec(rawLine)) !== null) {
    if (match.index > lastIndex) {
      result += escapeHtml(rawLine.slice(lastIndex, match.index));
    }
    const [full, comment, strLit, annotation, keyword, num] = match;
    if (comment) {
      result += `<span class="tok-cmt">${escapeHtml(comment)}</span>`;
    } else if (strLit) {
      result += `<span class="tok-str">${escapeHtml(strLit)}</span>`;
    } else if (annotation) {
      result += `<span class="tok-ann">${escapeHtml(annotation)}</span>`;
    } else if (keyword) {
      result += `<span class="tok-kw">${escapeHtml(keyword)}</span>`;
    } else if (num) {
      result += `<span class="tok-num">${escapeHtml(num)}</span>`;
    } else {
      result += escapeHtml(full);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < rawLine.length) {
    result += escapeHtml(rawLine.slice(lastIndex));
  }
  return result || ' ';
}

// 建立行號 -> 陷阱清單映射（包含精確行與鄰近陳述式區塊容錯）
const LINE_TO_TRAPS = new Map();
TRAPS_DATA.forEach((trap) => {
  trap.lines.forEach((ln) => {
    if (!LINE_TO_TRAPS.has(ln)) LINE_TO_TRAPS.set(ln, []);
    LINE_TO_TRAPS.get(ln).push(trap);
  });
});

// 擴充挑戰模式友善點擊區段（讓使用者點在同一邏輯區塊內的相鄰行也能順利命中）
const CHALLENGE_RANGE_EXTRAS = [
  { start: 25, end: 29, trapIds: [8, 11, 13] },
  { start: 32, end: 37, trapIds: [7, 8] },
  { start: 46, end: 53, trapIds: [14] },
  { start: 55, end: 56, trapIds: [6] },
  { start: 58, end: 60, trapIds: [9] },
  { start: 62, end: 66, trapIds: [1, 5] },
  { start: 68, end: 80, trapIds: [1, 2, 5, 8] },
  { start: 81, end: 85, trapIds: [6, 8, 13] },
  { start: 86, end: 93, trapIds: [8, 13, 14] },
  { start: 94, end: 105, trapIds: [2, 3, 9, 12] },
  { start: 106, end: 108, trapIds: [4] },
  { start: 112, end: 124, trapIds: [7, 10, 14] },
  { start: 130, end: 148, trapIds: [8, 9, 11, 13] }
];

function getTrapsForChallengeClick(lineNumber) {
  const foundMap = new Map();
  (LINE_TO_TRAPS.get(lineNumber) || []).forEach((t) => foundMap.set(t.id, t));
  CHALLENGE_RANGE_EXTRAS.forEach((rng) => {
    if (lineNumber >= rng.start && lineNumber <= rng.end) {
      rng.trapIds.forEach((id) => {
        const trap = TRAPS_DATA.find((t) => t.id === id);
        if (trap) foundMap.set(id, trap);
      });
    }
  });
  return Array.from(foundMap.values());
}

// 狀態管理
const STORAGE_KEY = 'sb_cr_2026_state_v1';
let state = {
  mode: 'challenge', // 'challenge' | 'solution'
  discoveredTrapIds: new Set(),
  flaggedHitLines: new Set(),
  flaggedMissLines: new Set(),
  activeCategory: 'all',
  activeSeverity: 'all',
  searchQuery: '',
  activeRefactoredId: REFACTORED_FILES[0].id
};

function loadSavedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.discoveredTrapIds)) {
        state.discoveredTrapIds = new Set(parsed.discoveredTrapIds);
      }
      if (Array.isArray(parsed.flaggedHitLines)) {
        state.flaggedHitLines = new Set(parsed.flaggedHitLines);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function saveState() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        discoveredTrapIds: Array.from(state.discoveredTrapIds),
        flaggedHitLines: Array.from(state.flaggedHitLines)
      })
    );
  } catch {
    // Ignore storage errors
  }
}

// DOM 元素參考
const prCodeContainer = document.getElementById('prCodeContainer');
const foundCountText = document.getElementById('foundCountText');
const navScoreValue = document.getElementById('navScoreValue');
const progressPercentText = document.getElementById('progressPercentText');
const progressBarFill = document.getElementById('progressBarFill');
const workbenchFeedback = document.getElementById('workbenchFeedback');
const discoveredChips = document.getElementById('discoveredChips');
const challengeToolbar = document.getElementById('challengeToolbar');
const solutionLegend = document.getElementById('solutionLegend');

function highestSeverity(traps) {
  if (traps.some((t) => t.severity === 'critical')) return 'critical';
  if (traps.some((t) => t.severity === 'high')) return 'high';
  return 'medium';
}

function scrollToTrapCard(trapId) {
  // 若目前篩選器隱藏了該卡片，先重置篩選條件以確保可見
  const cardId = `trap-card-${trapId}`;
  let card = document.getElementById(cardId);
  if (!card) {
    state.activeCategory = 'all';
    state.activeSeverity = 'all';
    state.searchQuery = '';
    document.getElementById('severityFilter').value = 'all';
    document.getElementById('trapSearchInput').value = '';
    renderCategoryPills();
    renderTrapCards();
    card = document.getElementById(cardId);
  }
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.remove('flash-target');
    void card.offsetWidth;
    card.classList.add('flash-target');
    setTimeout(() => card.classList.remove('flash-target'), 2200);
  }
}

function updateProgressUI() {
  const count = state.discoveredTrapIds.size;
  const total = TRAPS_DATA.length;
  const pct = Math.round((count / total) * 100);

  foundCountText.textContent = String(count);
  navScoreValue.textContent = `${count} / ${total}`;
  progressPercentText.textContent = `${pct}%`;
  progressBarFill.style.width = `${pct}%`;

  // 渲染已解鎖徽章
  const sortedIds = Array.from(state.discoveredTrapIds).sort((a, b) => a - b);
  discoveredChips.innerHTML = sortedIds
    .map((id) => {
      const t = TRAPS_DATA.find((x) => x.id === id);
      return `<button type="button" class="trap-chip" data-jump-trap="${t.id}" title="點擊跳轉至深度解析">✅ #${t.id} ${escapeHtml(t.title.slice(0, 18))}…</button>`;
    })
    .join('');

  discoveredChips.querySelectorAll('[data-jump-trap]').forEach((btn) => {
    btn.addEventListener('click', () => scrollToTrapCard(Number(btn.dataset.jumpTrap)));
  });
}

function renderPRCode() {
  const isSolution = state.mode === 'solution';
  challengeToolbar.hidden = isSolution;
  discoveredChips.hidden = isSolution;
  solutionLegend.hidden = !isSolution;

  const html = PR_CODE_LINES.map((rawLine, idx) => {
    const lineNum = idx + 1;
    const exactTraps = LINE_TO_TRAPS.get(lineNum) || [];
    let rowClass = 'code-line';
    let flagIcon = '';
    let badgesHtml = '';

    if (isSolution) {
      if (exactTraps.length > 0) {
        const sev = highestSeverity(exactTraps);
        rowClass += ` sol-${sev}`;
        flagIcon = '⚠️';
        badgesHtml = exactTraps
          .map(
            (t) =>
              `<span class="inline-trap-tag ${t.severity}" data-jump-id="${t.id}" title="${escapeHtml(t.title)}">#${t.id} ${escapeHtml(t.categoryLabel)}</span>`
          )
          .join('');
      }
    } else {
      if (state.flaggedHitLines.has(lineNum)) {
        rowClass += ' flagged-hit';
        flagIcon = '🚩';
      } else if (state.flaggedMissLines.has(lineNum)) {
        rowClass += ' flagged-miss';
        flagIcon = '❔';
      }
    }

    return `
      <div class="${rowClass}" data-line="${lineNum}" id="pr-line-${lineNum}">
        <span class="line-num">${lineNum}</span>
        <span class="line-flag">${flagIcon}</span>
        <span class="line-text">${highlightJavaLine(rawLine)}</span>
        <span class="line-badges">${badgesHtml}</span>
      </div>
    `;
  }).join('');

  prCodeContainer.innerHTML = html;

  prCodeContainer.querySelectorAll('.code-line').forEach((row) => {
    row.addEventListener('click', (e) => {
      const lineNum = Number(row.dataset.line);
      if (state.mode === 'solution') {
        const jumpTag = e.target.closest('[data-jump-id]');
        if (jumpTag) {
          scrollToTrapCard(Number(jumpTag.dataset.jumpId));
          return;
        }
        const exactTraps = LINE_TO_TRAPS.get(lineNum) || [];
        if (exactTraps.length > 0) {
          scrollToTrapCard(exactTraps[0].id);
        }
      } else {
        handleChallengeLineClick(lineNum);
      }
    });
  });
}

function handleChallengeLineClick(lineNum) {
  const matchedTraps = getTrapsForChallengeClick(lineNum);
  if (matchedTraps.length > 0) {
    state.flaggedHitLines.add(lineNum);
    const newlyFound = [];
    matchedTraps.forEach((t) => {
      if (!state.discoveredTrapIds.has(t.id)) {
        state.discoveredTrapIds.add(t.id);
        newlyFound.push(t);
      }
    });
    saveState();
    updateProgressUI();
    renderPRCode();

    workbenchFeedback.className = 'feedback-banner is-hit';
    if (newlyFound.length > 0) {
      const names = newlyFound.map((t) => `<strong>#${t.id} ${escapeHtml(t.title)}</strong>`).join('、');
      if (state.discoveredTrapIds.size === TRAPS_DATA.length) {
        workbenchFeedback.innerHTML = `🎉 <strong>恭喜滿分通關！</strong>第 ${lineNum} 行命中 ${names}！你已成功揪出全部 14 個生產級隱藏陷阱！`;
      } else {
        workbenchFeedback.innerHTML = `🎯 <strong>精準命中（Line ${lineNum}）！</strong>成功解鎖陷阱：${names}（點擊上方綠色徽章可直接查看底層原理）。`;
      }
    } else {
      const existingNames = matchedTraps.map((t) => `#${t.id} ${escapeHtml(t.title)}`).join(' / ');
      workbenchFeedback.innerHTML = `✅ 第 ${lineNum} 行屬於你已發現的陷阱：<strong>${existingNames}</strong>。繼續尋找其他可疑區塊吧！`;
    }
  } else {
    state.flaggedMissLines.add(lineNum);
    renderPRCode();
    workbenchFeedback.className = 'feedback-banner is-miss';
    workbenchFeedback.innerHTML = `🤔 第 ${lineNum} 行只是普通宣告或語法結構，並非核心陷阱。試著檢查看看<strong>交易邊界、鎖、SQL 組合、金額計算或 Log 輸出</strong>！`;
  }
}

// 渲染分類膠囊與 14 張深度解析卡片
function renderCategoryPills() {
  const container = document.getElementById('categoryPills');
  container.innerHTML = CATEGORIES.map(
    (c) => `
      <button type="button" class="cat-pill ${state.activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}">
        ${escapeHtml(c.label)}
      </button>
    `
  ).join('');

  container.querySelectorAll('.cat-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeCategory = btn.dataset.cat;
      renderCategoryPills();
      renderTrapCards();
    });
  });
}

function copyTextWithFeedback(text, btnElement) {
  navigator.clipboard.writeText(text).then(() => {
    const original = btnElement.textContent;
    btnElement.textContent = '✅ 已複製！';
    setTimeout(() => {
      btnElement.textContent = original;
    }, 1500);
  });
}

function renderTrapCards() {
  const container = document.getElementById('trapsListContainer');
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = TRAPS_DATA.filter((t) => {
    if (state.activeCategory !== 'all' && t.category !== state.activeCategory) return false;
    if (state.activeSeverity !== 'all' && t.severity !== state.activeSeverity) return false;
    if (q) {
      const hay = `${t.title} ${t.summary} ${t.categoryLabel} ${t.badCode} ${t.goodCode}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `<div class="trap-card"><p style="margin:0;color:var(--text-secondary)">找不到符合篩選條件的陷阱項目，請嘗試清除搜尋關鍵字或切換分類。</p></div>`;
    return;
  }

  container.innerHTML = filtered
    .map(
      (t) => `
      <article class="trap-card" id="trap-card-${t.id}">
        <div class="trap-card-header">
          <span class="trap-num">TRAP #${String(t.id).padStart(2, '0')}</span>
          <span class="sev-badge ${t.severity}">${t.severity === 'critical' ? '🔴' : t.severity === 'high' ? '🟠' : '🟡'} ${escapeHtml(t.severityLabel)}</span>
          <span class="cat-badge">${escapeHtml(t.categoryLabel)}</span>
          <button type="button" class="line-ref-btn" data-goto-line="${t.lines[0]}" title="跳轉至上方 PR 對應程式碼行">
            📍 PR ${escapeHtml(t.lineLabel)}
          </button>
        </div>

        <h3 class="trap-title">${escapeHtml(t.title)}</h3>
        <p class="trap-summary">${escapeHtml(t.summary)}</p>

        <div class="principle-box">
          <h4>⚙️ 底層框架／JVM 原理與線上事故推演</h4>
          ${t.principleHtml}
        </div>

        <div class="diff-grid">
          <div class="diff-pane bad">
            <div class="diff-pane-head">
              <span>❌ Before：問題寫法</span>
              <button type="button" class="copy-mini-btn" data-copy-bad="${t.id}">複製</button>
            </div>
            <pre><code>${highlightJavaLineBlock(t.badCode)}</code></pre>
          </div>

          <div class="diff-pane good">
            <div class="diff-pane-head">
              <span>✅ After：生產級最佳實踐</span>
              <button type="button" class="copy-mini-btn" data-copy-good="${t.id}">複製</button>
            </div>
            <pre><code>${highlightJavaLineBlock(t.goodCode)}</code></pre>
          </div>
        </div>

        <div class="interview-tip">
          💡 <strong>${escapeHtml(t.interviewTip)}</strong>
        </div>
      </article>
    `
    )
    .join('');

  container.querySelectorAll('[data-goto-line]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ln = Number(btn.dataset.gotoLine);
      setWorkbenchMode('solution');
      const lineEl = document.getElementById(`pr-line-${ln}`);
      if (lineEl) {
        document.getElementById('workbench').scrollIntoView({ behavior: 'smooth' });
        setTimeout(() => {
          lineEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 300);
      }
    });
  });

  container.querySelectorAll('[data-copy-bad]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const trap = TRAPS_DATA.find((x) => x.id === Number(btn.dataset.copyBad));
      if (trap) copyTextWithFeedback(trap.badCode, btn);
    });
  });

  container.querySelectorAll('[data-copy-good]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const trap = TRAPS_DATA.find((x) => x.id === Number(btn.dataset.copyGood));
      if (trap) copyTextWithFeedback(trap.goodCode, btn);
    });
  });
}

function highlightJavaLineBlock(multilineCode) {
  return multilineCode
    .split('\n')
    .map((line) => highlightJavaLine(line))
    .join('\n');
}

// 渲染完整重構 IDE 檔案瀏覽器
function renderRefactoredExplorer() {
  const tabsContainer = document.getElementById('refactoredTabs');
  const fixesContainer = document.getElementById('refactoredFixesBadges');
  const codeView = document.getElementById('refactoredCodeView');
  const copyBtn = document.getElementById('btnCopyRefactored');

  const activeFile =
    REFACTORED_FILES.find((f) => f.id === state.activeRefactoredId) || REFACTORED_FILES[0];

  tabsContainer.innerHTML = REFACTORED_FILES.map(
    (f) => `
      <button type="button" class="ide-file-btn ${f.id === activeFile.id ? 'active' : ''}" data-file-id="${f.id}">
        <span class="ide-file-name">📄 ${escapeHtml(f.filename)}</span>
        <span class="ide-file-sub">${escapeHtml(f.badge)}</span>
      </button>
    `
  ).join('');

  fixesContainer.innerHTML = activeFile.fixes
    .map((fx) => `<span class="fix-pill">✓ ${escapeHtml(fx)}</span>`)
    .join('');

  codeView.innerHTML = highlightJavaLineBlock(activeFile.code);

  tabsContainer.querySelectorAll('.ide-file-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeRefactoredId = btn.dataset.fileId;
      renderRefactoredExplorer();
    });
  });

  copyBtn.onclick = () => copyTextWithFeedback(activeFile.code, copyBtn);
}

// 渲染 2026 面試追問 Q&A 手風琴
function renderInterviewQA() {
  const container = document.getElementById('qaAccordion');
  container.innerHTML = INTERVIEW_QA.map(
    (item, idx) => `
      <div class="qa-item">
        <button type="button" class="qa-question" aria-expanded="${idx === 0 ? 'true' : 'false'}" data-qa-idx="${idx}">
          <span>${escapeHtml(item.q)}</span>
          <span class="qa-chevron">${idx === 0 ? '−' : '+'}</span>
        </button>
        <div class="qa-answer" ${idx === 0 ? '' : 'hidden'}>
          ${escapeHtml(item.a)}
        </div>
      </div>
    `
  ).join('');

  container.querySelectorAll('.qa-question').forEach((btn) => {
    btn.addEventListener('click', () => {
      const expanded = btn.getAttribute('aria-expanded') === 'true';
      const answerEl = btn.nextElementSibling;
      const chevron = btn.querySelector('.qa-chevron');
      btn.setAttribute('aria-expanded', String(!expanded));
      answerEl.hidden = expanded;
      chevron.textContent = expanded ? '+' : '−';
    });
  });
}

function setWorkbenchMode(mode) {
  state.mode = mode;
  document.getElementById('btnModeChallenge').classList.toggle('active', mode === 'challenge');
  document.getElementById('btnModeSolution').classList.toggle('active', mode === 'solution');

  if (mode === 'solution') {
    workbenchFeedback.className = 'feedback-banner';
    workbenchFeedback.innerHTML =
      '🔍 <strong>解答透視模式已啟用：</strong>所有陷阱已依嚴重程度高光標示。點擊任一標記行或右側標籤即可跳轉至下方深度原理解析！';
  } else {
    workbenchFeedback.className = 'feedback-banner';
    workbenchFeedback.innerHTML =
      '🎯 <strong>挑戰練習模式：</strong>點擊下方你認為暗藏風險的程式碼行進行插旗驗證！';
  }
  renderPRCode();
}

// 主題切換與事件綁定初始化
function initApp() {
  loadSavedState();

  // 主題初始化
  const savedTheme = localStorage.getItem('sb_cr_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);
  document.getElementById('themeIcon').textContent = savedTheme === 'dark' ? '☀️' : '🌙';

  document.getElementById('themeToggleBtn').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('sb_cr_theme', next);
    document.getElementById('themeIcon').textContent = next === 'dark' ? '☀️' : '🌙';
  });

  // 演練台模式切換
  document.getElementById('btnModeChallenge').addEventListener('click', () => setWorkbenchMode('challenge'));
  document.getElementById('btnModeSolution').addEventListener('click', () => setWorkbenchMode('solution'));

  // 提示按鈕
  document.getElementById('btnGiveHint').addEventListener('click', () => {
    const remaining = TRAPS_DATA.filter((t) => !state.discoveredTrapIds.has(t.id));
    if (remaining.length === 0) {
      workbenchFeedback.className = 'feedback-banner is-hit';
      workbenchFeedback.innerHTML = '🎉 你已經找出全部 14 個陷阱了，無需更多提示！';
      return;
    }
    const nextTrap = remaining[Math.floor(Math.random() * remaining.length)];
    workbenchFeedback.className = 'feedback-banner';
    workbenchFeedback.innerHTML = `💡 <strong>線索提示（尚餘 ${remaining.length} 個未發現）：</strong>${escapeHtml(nextTrap.hint)}`;
  });

  // 重置挑戰按鈕
  document.getElementById('btnResetChallenge').addEventListener('click', () => {
    state.discoveredTrapIds.clear();
    state.flaggedHitLines.clear();
    state.flaggedMissLines.clear();
    saveState();
    updateProgressUI();
    renderPRCode();
    workbenchFeedback.className = 'feedback-banner';
    workbenchFeedback.innerHTML = '🔄 進度已重置！請點擊下方可疑的程式碼行開始新一輪 Code Review 挑戰。';
  });

  // 篩選器事件
  document.getElementById('severityFilter').addEventListener('change', (e) => {
    state.activeSeverity = e.target.value;
    renderTrapCards();
  });

  document.getElementById('trapSearchInput').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderTrapCards();
  });

  updateProgressUI();
  renderPRCode();
  initSimulators();
  renderCategoryPills();
  renderTrapCards();
  renderRefactoredExplorer();
  renderInterviewQA();
}

initApp();
})();
