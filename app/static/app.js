const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { user: null, banks: [], view: "home", bankId: null, jobId: null, importTimer: null, aiTimer: null, aiJobId: null, backgroundReturn: null, aiDismissedJobs: new Set(), savedPractice: null, practiceFontSize: 12, explanationLanguage: "zh", explanationTimer: null,
  drafts: [], draftEditIndex: null, draftEditMode: null,
  session: { bankIds: [], mode: "random", seen: [], question: null, answered: false, count: 0 } };

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function localizedExplanation(item) {
  return item?.explanations?.[state.explanationLanguage] || item?.explanation || "";
}
const explanationLanguageNames = { zh: "中文", ja: "日本語", en: "English" };
async function setExplanationLanguage(language) {
  const next = { zh: "ja", ja: "en", en: "zh" }[language] || "zh";
  state.explanationLanguage = next;
  state.user.explanation_language = next;
  $("#language-toggle").textContent = `解析：${explanationLanguageNames[next]}`;
  try { await api("/api/me/preferences", { method: "PUT", body: JSON.stringify({ explanation_language: next }) }); }
  catch (error) { toast(error.message); }
  if (state.view === "practice" && state.session.question) renderPracticeQuestion(state.session.result);
  else if (state.view === "bank" && state.bankId) renderBank(state.bankId, $("#question-search")?.value || "");
}
function formatQuestionStem(value = "") {
  const parts = String(value).split(/(```[\s\S]*?```)/g);
  return parts.map((part) => {
    const block = part.match(/^```(?:[\w+#.-]+)?\s*\r?\n?([\s\S]*?)```$/);
    if (block) return `<pre class="question-code-block"><code>${escapeHtml(block[1].replace(/\r?\n$/, ""))}</code></pre>`;
    const lines = part.split("\n"), output = [];
    const codeLine = (line) => {
      const text = line.replace(/^\s*(?:(?:\d+|[A-Z])[.)、]\s*)?/, "").trim();
      return /^(?:public|private|protected|static|class|interface|package|import|return|if\s*\(|for\s*\(|while\s*\(|try\b|catch\s*\(|finally\b|new\b|@Override\b|System\.|(?:int|boolean|String|void|var)\s+\w|[{}]\s*$)/.test(text)
        || /^(?:\w+[.)]?\s*)?(?:[\w.]+\s*=|[\w.]+\([^;]*\);|(?:cnt|count|i|j)\+\+;|[{}])/.test(text);
    };
    const inline = (text) => text.split(/(`[^`\n]+`)/g).map((fragment) => fragment.startsWith("`") && fragment.endsWith("`")
      ? `<code class="question-inline-code">${escapeHtml(fragment.slice(1, -1))}</code>` : escapeHtml(fragment)).join("");
    for (let i = 0; i < lines.length;) {
      if (!codeLine(lines[i])) { output.push(inline(lines[i])); i++; continue; }
      let end = i, codeCount = 0;
      while (end < lines.length) {
        if (codeLine(lines[end])) { codeCount++; end++; continue; }
        if (!lines[end].trim() && end + 1 < lines.length && codeLine(lines[end + 1])) { end++; continue; }
        break;
      }
      if (codeCount >= 2 || /^(?:System\.|(?:public|private|protected)\s+(?:class|interface)\b)/.test(lines[i].trim())) {
        output.push(`<pre class="question-code-block"><code>${escapeHtml(lines.slice(i, end).join("\n"))}</code></pre>`);
      } else output.push(inline(lines[i]));
      i = end;
    }
    return output.join("\n");
  }).join("");
}
function toast(message) {
  const el = $("#toast"); el.textContent = message; el.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove("show"), 3000);
}
async function api(url, options = {}) {
  const init = { credentials: "same-origin", ...options, headers: { ...(options.headers || {}) } };
  if (init.body && !(init.body instanceof FormData)) init.headers["Content-Type"] = "application/json";
  const response = await fetch(url, init);
  let result = {};
  try { result = await response.json(); } catch { result = {}; }
  if (!response.ok) throw new Error(result.detail || `请求失败 (${response.status})`);
  return result;
}
function setView(name, title) {
  state.view = name;
  updateErrorNavigator();
  $$(".nav-item[data-view]").forEach((item) => item.classList.toggle("active", item.dataset.view === name));
  if (title) $("#page-title").textContent = title;
  $("#sidebar").classList.remove("open"); $(".mobile-overlay")?.classList.remove("show");
}
function updateErrorNavigator() {
  const navigator = $("#error-navigator");
  if (!navigator) return;
  const visible = Boolean(state.user) && state.view === "import" && state.drafts.some((draft) => draft.status === "invalid");
  navigator.classList.toggle("hidden", !visible);
}
function navigateErrorDraft(direction) {
  const cards = $$("#ai-drafts .draft-card.draft-invalid");
  if (!cards.length) { updateErrorNavigator(); return; }
  const visible = cards.filter((card) => {
    const rect = card.getBoundingClientRect();
    return rect.bottom > 110 && rect.top < window.innerHeight - 110;
  });
  let target = null;
  if (direction > 0) {
    if (visible.length) {
      const lastVisible = cards.indexOf(visible[visible.length - 1]);
      target = cards.slice(lastVisible + 1)[0] || null;
    } else target = cards.find((card) => card.getBoundingClientRect().top >= window.innerHeight / 2) || null;
  } else {
    if (visible.length) {
      const firstVisible = cards.indexOf(visible[0]);
      target = cards[firstVisible - 1] || null;
    } else target = [...cards].reverse().find((card) => card.getBoundingClientRect().bottom <= window.innerHeight / 2) || null;
  }
  if (!target) { toast(direction > 0 ? "已经是最后一道报错题。" : "已经是第一道报错题。"); return; }
  target.scrollIntoView({ behavior: "smooth", block: "center" });
}
function showApp(user) {
  state.user = user;
  state.explanationLanguage = user.explanation_language || "zh";
  $("#language-toggle").textContent = `解析：${explanationLanguageNames[state.explanationLanguage] || "中文"}`;
  $("#login-screen").classList.add("hidden"); $("#app-shell").classList.remove("hidden");
  $("#profile-name").textContent = user.username;
  $("#profile-role").textContent = user.role === "admin" ? "root 管理员" : "学习成员";
  $("#avatar").textContent = user.username.slice(0, 1).toUpperCase();
  $("#nav-admin").classList.toggle("hidden", user.role !== "admin");
  $("#today-label").textContent = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "short" }).format(new Date());
  renderHome();
  restoreAiTaskNav().catch((error) => console.warn("AI task status unavailable", error));
}
function renderAiTaskNav(result) {
  const nav = $("#ai-task-nav");
  if (!nav) return;
  if (!state.aiJobId || state.aiDismissedJobs.has(state.aiJobId)) { nav.classList.add("hidden"); return; }
  nav.classList.remove("hidden", "complete", "failed");
  if (result.status === "processing") $("#ai-task-nav-label").textContent = `AI 处理中（${result.processed}/${result.total}）`;
  else if (result.status === "completed") { nav.classList.add("complete"); $("#ai-task-nav-label").textContent = `AI 处理完成（${result.total}题）· 点击确认`; }
  else if (result.status === "error") { nav.classList.add("failed"); $("#ai-task-nav-label").textContent = "AI 处理失败 · 点击查看"; }
  else nav.classList.add("hidden");
}
async function restoreAiTaskNav() {
  const response = await api("/api/ai-tasks/current"), task = response.task || (response.id ? response : null);
  if (!task) return;
  state.aiJobId = task.id;
  state.backgroundReturn = { bankId: task.bank_id, jobId: task.id, scrollY: 0 };
  await pollAiJob();
  if (task.ai_status === "processing") { clearInterval(state.aiTimer); state.aiTimer = setInterval(pollAiJob, 1700); }
}
async function openAiTaskFromMenu() {
  const jobId = state.aiJobId;
  if (!jobId) return;
  const status = await api(`/api/import-jobs/${jobId}/ai-status`);
  if (status.status === "completed" || status.status === "error") {
    await api(`/api/import-jobs/${jobId}/acknowledge`, { method: "POST" });
    state.aiDismissedJobs.add(jobId); $("#ai-task-nav").classList.add("hidden");
  }
  const job = await api(`/api/import-jobs/${jobId}`), saved = state.backgroundReturn;
  await renderImport(saved?.bankId || job.bank_id);
  state.jobId = saved?.jobId || jobId;
  await pollImport(); await loadAiDrafts(); drawDrafts();
  requestAnimationFrame(() => window.scrollTo(0, saved?.scrollY || 0));
}
function showLogin() {
  $("#app-shell").classList.add("hidden"); $("#login-screen").classList.remove("hidden");
}
function openBankDialog() { $("#bank-form").reset(); $("#bank-dialog").showModal(); }

async function refreshBanks() { state.banks = await api("/api/banks"); return state.banks; }
function emptyState(title, detail, button = "") {
  return `<div class="empty-state"><div class="empty-icon">◌</div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(detail)}</p>${button}</div>`;
}
function bankCard(bank, selected = false) {
  return `<article class="bank-card"><div class="bank-card-head"><button class="bank-title-button" data-action="open-bank" data-id="${bank.id}">${escapeHtml(bank.title)}</button><input class="bank-select" type="checkbox" aria-label="选择${escapeHtml(bank.title)}" data-action="select-bank" data-id="${bank.id}" ${selected ? "checked" : ""}></div>
    <p class="bank-description">${escapeHtml(bank.description || "还没有添加说明")}</p><div class="bank-meta"><span class="bank-count">${bank.question_count} 道题</span><span>更新于 ${new Date(bank.updated_at).toLocaleDateString()}</span></div></article>`;
}
async function renderHome() {
  setView("home", "总览");
  try {
    const [stats] = await Promise.all([api("/api/dashboard"), refreshBanks()]);
    $("#view").innerHTML = `<section class="welcome-card"><div class="welcome-content"><p class="eyebrow">A CALMER WAY TO PREPARE</p><h1>每天一点练习，<br>让知识慢慢变成直觉。</h1><p>把题目放进自己的题库，让复习更有方向。</p><button class="button" data-action="new-bank">创建第一个题库 <span>→</span></button></div><div class="welcome-art"><div class="art-page"><span>Q</span></div><div class="art-spark">✳</div></div></section>
      <section class="stats-grid"><div class="stat-card"><div class="stat-top"><span>我的题库</span><span class="stat-icon">▤</span></div><div class="stat-value">${stats.banks}</div><div class="stat-sub">已整理的学习集合</div></div>
      <div class="stat-card"><div class="stat-top"><span>收录题目</span><span class="stat-icon">✳</span></div><div class="stat-value">${stats.questions}</div><div class="stat-sub">持续积累，随时练习</div></div>
      <div class="stat-card"><div class="stat-top"><span>答题次数</span><span class="stat-icon">↗</span></div><div class="stat-value">${stats.attempts}</div><div class="stat-sub">包含正确和错误记录</div></div>
      <div class="stat-card"><div class="stat-top"><span>待强化错题</span><span class="stat-icon">⌁</span></div><div class="stat-value">${stats.wrong}</div><div class="stat-sub">随机练习会优先抽到</div></div></section>
      <div class="section-heading"><h2>最近的题库</h2><button class="text-link" data-action="nav-banks">查看全部 →</button></div>
      <div class="bank-grid">${state.banks.slice(0, 6).map((bank) => bankCard(bank, false)).join("")}</div>
      ${state.banks.length ? `<div class="practice-cta"><button class="button primary" data-action="choose-practice">选择题库，开始错题强化 <span>→</span></button></div>` : emptyState("先创建一个题库", "你可以手动录入，也可以一次导入多张题目截图。", `<button class="button primary" data-action="new-bank">新建题库</button>`)}
      ${stats.active_imports ? `<p class="muted" style="font-size:11px;margin-top:18px">有 ${stats.active_imports} 个图片识别任务正在进行。</p>` : ""}`;
  } catch (error) { toast(error.message); }
}
async function renderBanks() {
  setView("banks", "我的题库");
  await refreshBanks();
  $("#view").innerHTML = `<div class="page-heading"><div><p class="eyebrow">YOUR COLLECTIONS</p><h1>我的题库</h1><p>按主题整理问题，随时搜索、编辑或进入练习。</p></div><div class="heading-actions"><button class="button primary" data-action="new-bank">＋ 新建题库</button></div></div>
    <div class="bank-toolbar"><div class="search-input"><input id="bank-search" placeholder="搜索题库名称或说明" aria-label="搜索题库"></div><button class="button secondary" data-action="choose-practice">从选中题库开始练习</button></div><div id="bank-grid" class="bank-grid"></div>`;
  const filter = () => {
    const term = $("#bank-search").value.toLocaleLowerCase();
    const found = state.banks.filter((bank) => `${bank.title} ${bank.description}`.toLocaleLowerCase().includes(term));
    $("#bank-grid").innerHTML = found.length ? found.map((bank) => bankCard(bank, false)).join("") : emptyState("没有匹配的题库", "试试其他搜索词，或创建一个新题库。");
  };
  $("#bank-search").addEventListener("input", filter); filter();
}
function typeName(kind) { return ({ single: "单选", multiple: "多选", fill: "填空", short: "简答" })[kind] || kind; }
function optionsText(options) { return (options || []).map((option) => `${option.key}|${option.text}`).join("\n"); }
function answersText(answers) { return (answers || []).join("\n"); }
async function renderBank(bankId, searchTerm = "") {
  const bank = state.banks.find((item) => item.id === bankId) || (await refreshBanks()).find((item) => item.id === bankId);
  if (!bank) { toast("题库不存在或已删除。"); return renderBanks(); }
  state.bankId = bankId; setView("bank", "题库详情");
  const questions = await api(`/api/banks/${bankId}/questions?q=${encodeURIComponent(searchTerm)}`);
  $("#view").innerHTML = `<div class="bank-detail-head"><button class="back-button" data-action="back-banks" aria-label="返回">←</button><div class="page-heading"><div><p class="eyebrow">QUESTION BANK</p><h1>${escapeHtml(bank.title)}</h1><p>${escapeHtml(bank.description || "整理和维护题目")}</p></div><div class="heading-actions"><button class="button secondary" data-action="import">⇧ 导入截图</button><button class="button primary" data-action="add-question">＋ 添加题目</button></div></div></div>
    <div class="bank-toolbar"><div class="search-input"><input id="question-search" value="${escapeHtml(searchTerm)}" placeholder="搜索题干、答案解析或代码"></div><span class="tag">${questions.length} 道题</span><button class="button ghost" data-action="sequential-bank" data-id="${bankId}">按顺序刷题</button><button class="mini-button" data-action="edit-bank">编辑题库</button><button class="mini-button delete" data-action="delete-bank">删除题库</button></div>
    <div id="question-list" class="question-list">${questions.length ? questions.map(questionRow).join("") : emptyState("题库还是空的", "可以手动录入题目，或上传教材截图批量识别。", `<button class="button primary" data-action="add-question">＋ 添加第一道题</button>`)}</div>`;
  let timer;
  $("#question-search").addEventListener("input", (event) => {
    const term = event.target.value;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        const matches = await api(`/api/banks/${bankId}/questions?q=${encodeURIComponent(term)}`);
        $("#question-list").innerHTML = matches.length ? matches.map(questionRow).join("") : emptyState("没有找到题目", "试试其他关键词，或者录入一道新题。");
      } catch (error) { toast(error.message); }
    }, 220);
  });
}
function questionRow(question) {
  const options = question.options.length ? `<div class="question-options">${question.options.map((option) => `<div><b>${escapeHtml(option.key)}.</b> ${escapeHtml(option.text)}</div>`).join("")}</div>` : "";
  const explanation = localizedExplanation(question);
  return `<article class="question-row"><div class="question-row-top"><span class="type-pill">${typeName(question.kind)}</span><span>题目 ${question.id}</span><span>·</span><span>${question.source === "ocr_ai" ? "图片导入" : "手动录入"}</span></div><h3>${escapeHtml(question.stem)}</h3>${options}<div class="question-answer">正确答案：${escapeHtml(answersText(question.answers))}</div>${explanation ? `<div class="field-hint">解析：${escapeHtml(explanation)}</div>` : ""}<div class="question-actions"><button class="mini-button" data-action="edit-question" data-id="${question.id}">编辑</button><button class="mini-button delete" data-action="delete-question" data-id="${question.id}">删除</button></div></article>`;
}
function openQuestionEditor(bankId, question = null, draftIndex = null, draftMode = null) {
  const form = $("#question-form"); form.reset();
  state.draftEditIndex = draftIndex;
  state.draftEditMode = draftIndex === null ? null : (draftMode || "ai");
  form.elements.bank_id.value = bankId;
  form.elements.source.value = question?.source || "manual";
  form.elements.source_label.value = question?.source === "ocr_ai" ? "图片识别 + AI 草稿" : "手动录入";
  form.elements.question_id.value = draftIndex === null ? (question?.id || "") : "";
  form.elements.kind.value = question?.kind || "single";
  form.elements.stem.value = question?.stem || "";
  form.elements.options.value = optionsText(question?.options || []);
  form.elements.answers.value = answersText(question?.answers || []);
  const translations = question?.explanations || {};
  form.elements.explanation_zh.value = translations.zh || question?.explanation || "";
  form.elements.explanation_ja.value = translations.ja || "";
  form.elements.explanation_en.value = translations.en || "";
  $("#question-dialog-title").textContent = question ? "编辑题目" : "添加题目";
  $("#question-save-button").textContent = draftIndex === null ? "保存题目 →" : state.draftEditMode === "direct" ? "直接保存（不调用 AI） →" : "保存并让 AI 重新检查 →";
  $("#question-dialog").showModal();
}

function openPracticePicker(defaultIds = []) {
  Promise.all([refreshBanks(), api("/api/practice/session")]).then(([, saved]) => {
    state.savedPractice = saved.session;
    const options = state.banks.map((bank) => `<label class="check-row"><input type="checkbox" value="${bank.id}" ${defaultIds.includes(bank.id) ? "checked" : ""}><span>${escapeHtml(bank.title)} <small class="muted">· ${bank.question_count} 道题</small></span></label>`).join("");
    $("#practice-bank-choices").innerHTML = options || emptyState("先创建一个题库", "建立题库后就可以开始刷题。");
    $("#saved-practice").classList.toggle("hidden", !state.savedPractice);
    $("#practice-start-button").innerHTML = state.savedPractice ? "重新开始刷题 <span>→</span>" : "进入练习 <span>→</span>";
    if (state.savedPractice) $("#saved-practice-summary").textContent = `上次练习已出题 ${state.savedPractice.count} 道，可继续当前进度。`;
    $("#practice-select-dialog").showModal();
  }).catch((error) => toast(error.message));
}
async function startPractice(bankIds, mode) {
  if (!bankIds.length) { toast("请至少选择一个题库。"); return; }
  state.session = { bankIds, mode, seen: [], question: null, result: null, answered: false, count: 0 };
  setView("practice", "刷题");
  $("#view").innerHTML = `<div class="practice-layout"><div class="page-heading"><div><p class="eyebrow">FOCUSED REVIEW</p><h1>正在准备题目…</h1></div><button class="button ghost" data-action="end-practice">结束练习</button></div><div class="empty-state">正在抽取题目</div></div>`;
  await nextQuestion();
}
async function resumePractice() {
  const response = await api("/api/practice/session"), saved = response.session;
  if (!saved) { toast("没有可继续的刷题进度。"); return; }
  state.session = { bankIds: saved.bank_ids, mode: saved.mode, seen: saved.seen, question: saved.question,
    result: saved.result, answered: Boolean(saved.result), count: saved.count };
  $("#practice-select-dialog").close(); setView("practice", "刷题");
  if (!state.session.question) {
    $("#view").innerHTML = `<div class="practice-layout"><div class="page-heading"><div><p class="eyebrow">RESUME SESSION</p><h1>正在恢复练习…</h1></div></div></div>`;
    await nextQuestion();
  } else renderPracticeQuestion(state.session.result);
}
async function nextQuestion() {
  const session = state.session;
  const result = await api("/api/practice/next", { method: "POST", body: JSON.stringify({ bank_ids: session.bankIds, mode: session.mode, exclude_ids: session.seen, count: session.count }) });
  session.question = result.question; session.answered = false; session.result = null;
  if (result.question) session.seen.push(result.question.id);
  session.count += result.question ? 1 : 0;
  renderPracticeQuestion();
}
function renderPracticeQuestion(result = null) {
  const session = state.session, q = session.question;
  session.result = result;
  if (!q) {
    $("#view").innerHTML = `<div class="practice-layout"><div class="page-heading"><div><p class="eyebrow">SESSION COMPLETE</p><h1>暂时没有可出的题目。</h1><p>本次已刷 ${session.count} 题，进度已保存。</p></div></div><button class="button primary" data-action="end-practice">返回总览</button></div>`; return;
  }
  const kindLabel = typeName(q.kind);
  const controls = q.kind === "single" || q.kind === "multiple" ? `<div class="practice-options">${q.options.map((option) => `<label class="answer-option"><input type="${q.kind === "single" ? "radio" : "checkbox"}" name="answer-choice" value="${escapeHtml(option.key)}"><span><b>${escapeHtml(option.key)}.</b> ${escapeHtml(option.text)}</span></label>`).join("")}</div>` : `<label class="practice-answer-input">${q.kind === "fill" ? "填写答案（多个空请按顺序换行填写）" : "输入你的答案"}<textarea id="free-answer" class="practice-input" placeholder="在这里写下答案…"></textarea></label>`;
  const explanation = localizedExplanation(result);
  const answerMarkup = result ? `<div class="answer-result ${result.correct || result.revealed ? "" : "incorrect"}"><h3>${result.correct ? "✓ 回答正确" : result.revealed ? "已显示答案" : "再记住这一题"}</h3><p><strong>正确答案：</strong>${escapeHtml(answersText(result.answers))}</p>${explanation ? `<p><strong>解析：</strong>${escapeHtml(explanation)}</p>` : ""}<p class="field-hint">答错 ${result.stats.wrong_count} 次 · 连续答对 ${result.stats.correct_streak} 次</p></div>` : "";
  $("#view").innerHTML = `<div class="practice-layout"><div class="practice-toolbar"><span class="tag">${session.mode === "random" ? "错题优先 · 加权随机" : "按题目顺序"}</span><span class="practice-progress">已刷 ${session.count} 题 · ${escapeHtml(q.bank_title)}</span><div class="practice-toolbar-actions"><div class="practice-font-controls"><button class="mini-button" data-action="font-down" aria-label="缩小题目字体">A−</button><span>${state.practiceFontSize}</span><button class="mini-button" data-action="font-up" aria-label="放大题目字体">A+</button></div><button class="mini-button" data-action="end-practice">结束练习</button></div></div>
    <article class="practice-card" style="--practice-font-size:${state.practiceFontSize}px"><div class="practice-topline"><span class="type-pill">${kindLabel}</span><span class="practice-question-no">题目 ${q.id}</span></div><div class="question-stem-panel"><div class="practice-stem">${formatQuestionStem(q.stem)}</div></div>${controls}${answerMarkup}
      <div class="practice-footer">${result ? `<span class="field-hint">错题权重会随答对次数逐渐降低。</span>` : `<button class="button ghost" data-action="reveal-answer">显示答案</button><button class="button primary" data-action="submit-answer">提交答案 <span>→</span></button>`}${result ? `<button class="button primary" data-action="next-question">下一题 <span>→</span></button>` : ""}</div></article></div>`;
}
async function submitPracticeAnswer() {
  const q = state.session.question;
  let answer;
  if (q.kind === "single") answer = $("input[name=answer-choice]:checked")?.value || "";
  else if (q.kind === "multiple") answer = $$("input[name=answer-choice]:checked").map((input) => input.value);
  else answer = $("#free-answer").value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
  if (!answer.length) { toast("先填写或选择一个答案。"); return; }
  state.session.answered = true;
  const result = await api("/api/practice/submit", { method: "POST", body: JSON.stringify({ question_id: q.id, answer }) });
  state.session.result = result;
  renderPracticeQuestion(result);
}
async function revealAnswer() {
  const q = state.session.question;
  const answer = await api("/api/practice/reveal", { method: "POST", body: JSON.stringify({ question_id: q.id }) });
  const result = { ...answer, stats: answer.stats || q.stats || { attempts: 0, wrong_count: 0, correct_streak: 0 } };
  state.session.result = result; renderPracticeQuestion(result);
}

async function renderImport(bankId) {
  const bank = state.banks.find((item) => item.id === bankId) || (await refreshBanks()).find((item) => item.id === bankId);
  if (!bank) return renderBanks();
  state.bankId = bankId; setView("import", "批量图片导入"); clearInterval(state.importTimer);
  $("#view").innerHTML = `<div class="page-heading"><div><p class="eyebrow">LOCAL OCR · TEXT ONLY AI</p><h1>从截图导入题目</h1><p>当前题库：${escapeHtml(bank.title)}</p></div><button class="button ghost" data-action="open-bank" data-id="${bankId}">返回题库</button></div>
    <div class="import-intro"><b>图片只在本机进行 OCR。</b> 使用日语 + 英语识别；识别文字会暂存在 SQLite。你可以校正文字、合并跨页内容，然后选择文字交给 AI 整理题目与答案。原图仅暂存在本机，清理导入记录时删除。</div>
    <div class="upload-box"><div class="upload-icon">▧</div><strong>一次选择多张图片</strong><p>JPG、PNG、WebP、BMP · 最多 50 张，每张 20 MB</p><label class="button secondary" for="image-files">选择图片</label><input id="image-files" type="file" accept="image/jpeg,image/png,image/webp,image/bmp" multiple></div>
    <div id="import-status" class="job-progress"></div><div id="ocr-items"></div><div id="ai-drafts"></div><section class="import-history"><div class="section-heading"><h2>本机识别记录</h2><span class="field-hint">文字仅保存在本机，完成后可清理</span></div><div id="import-history-list"></div></section>`;
  refreshImportHistory(bankId).catch((error) => toast(error.message));
}
async function refreshImportHistory(bankId) {
  const list = $("#import-history-list"); if (!list) return;
  const jobs = await api(`/api/banks/${bankId}/imports`);
  list.innerHTML = jobs.length ? jobs.map((job) => `<div class="import-history-row"><span class="status-dot"></span><strong>${new Date(job.created_at).toLocaleString()} · ${job.item_count} 张图片</strong><span class="ocr-status">${job.status === "completed" ? "已完成" : job.status === "completed_with_errors" ? "部分失败" : "处理中"}</span><button class="mini-button" data-action="resume-import" data-job="${job.id}">查看文字</button>${job.status.startsWith("completed") ? `<button class="mini-button delete" data-action="clear-import" data-job="${job.id}">清理</button>` : ""}</div>`).join("") : `<p class="field-hint">暂无历史识别记录。</p>`;
}
async function uploadImages(files) {
  if (!files.length) return;
  if (files.length > 50) { toast("一次最多上传 50 张图片。"); return; }
  const form = new FormData(); files.forEach((file) => form.append("files", file));
  const result = await api(`/api/banks/${state.bankId}/imports`, { method: "POST", body: form });
  state.jobId = result.id;
  $("#import-status").innerHTML = `<span class="status-dot"></span> 已收到 ${result.count} 张图片，正在本地识别…`;
  await pollImport();
  state.importTimer = setInterval(pollImport, 1700);
}
async function pollImport() {
  if (!state.jobId || state.view !== "import") return;
  try {
    const job = await api(`/api/import-jobs/${state.jobId}`);
    const finished = job.items.filter((item) => item.status === "done" || item.status === "error").length;
    $("#import-status").innerHTML = job.status === "completed" || job.status === "completed_with_errors" ? `<b>${finished} / ${job.items.length} 张处理完成</b> · 识别文本可编辑，选择要送给 AI 的页面。` : `<span class="status-dot"></span> 正在识别 ${finished} / ${job.items.length} 张图片…`;
    $("#ocr-items").innerHTML = job.items.map((item, index) => `<article class="ocr-item"><div class="ocr-item-head"><input type="checkbox" class="ocr-select" data-id="${item.id}" ${item.status === "done" ? "checked" : "disabled"}><strong>${String(index + 1).padStart(2, "0")} · ${escapeHtml(item.filename)}</strong><span class="ocr-status">${item.status === "done" ? "已识别" : item.status === "error" ? `失败：${escapeHtml(item.error)}` : "识别中"}</span></div><textarea data-ocr-text="${item.id}" ${item.status !== "done" ? "disabled" : ""} placeholder="识别文本完成后显示在这里…">${escapeHtml(item.text)}</textarea></article>`).join("") + (job.items.length ? `<div class="heading-actions"><button class="button secondary" data-action="merge-pages">合并选中页文字</button><button class="button primary" data-action="generate-drafts">让 AI 生成题目与答案 →</button><button class="button ghost" data-action="background-ai">后台处理</button></div>` : "");
    if (job.status === "completed" || job.status === "completed_with_errors") {
      clearInterval(state.importTimer);
      $("#ocr-items").insertAdjacentHTML("beforeend", `<div class="heading-actions" style="margin-top:12px"><button class="button ghost" data-action="clear-import" data-job="${job.id}">清理本机识别文字</button></div>`);
      await refreshImportHistory(job.bank_id);
    }
  } catch (error) { clearInterval(state.importTimer); toast(error.message); }
}
async function saveOcrEdits() {
  if (!state.jobId) return [];
  const selected = $$(".ocr-select:checked");
  const items = [];
  for (const checkbox of selected) {
    const id = checkbox.dataset.id, area = $(`[data-ocr-text="${id}"]`);
    await api(`/api/import-items/${id}`, { method: "PUT", body: JSON.stringify({ text: area.value }) });
    items.push(id);
  }
  return items;
}
async function generateDrafts() {
  const ids = await saveOcrEdits();
  if (!ids.length) { toast("至少选择一个已识别页面。"); return; }
  state.aiJobId = state.jobId;
  state.backgroundReturn = { bankId: state.bankId, jobId: state.jobId, scrollY: window.scrollY };
  const button = $("[data-action='generate-drafts']");
  if (button) { button.disabled = true; button.textContent = `让 AI 生成题目与答案（0/${ids.length}）`; }
  try {
    await api(`/api/import-jobs/${state.jobId}/generate`, { method: "POST", body: JSON.stringify({ item_ids: ids }) });
    clearInterval(state.aiTimer); await pollAiJob(); state.aiTimer = setInterval(pollAiJob, 1700);
  } catch (error) {
    if (button) { button.disabled = false; button.textContent = "让 AI 生成题目与答案 →"; }
    throw error;
  }
}
async function pollAiJob() {
  const jobId = state.aiJobId; if (!jobId) return;
  try {
    const result = await api(`/api/import-jobs/${jobId}/ai-status`);
    state.drafts = result.drafts.map((item) => ({ ...item.question, id: item.id, status: item.status, errors: item.errors, attempts: item.attempts }));
    const progress = `${result.processed}/${result.total}`;
    const activeButton = $(`[data-action="generate-drafts"]`);
    if (activeButton && state.view === "import" && state.jobId === jobId) {
      activeButton.disabled = result.status === "processing";
      activeButton.innerHTML = `让 AI 生成题目与答案（${progress}）`;
      if (result.drafts.length || result.status === "completed" || result.status === "error") drawDrafts();
    }
    renderAiTaskNav(result);
    if (result.status === "processing") { /* status remains in the sidebar while the task runs */ }
    else if (result.status === "completed" || result.status === "error") {
      clearInterval(state.aiTimer);
      if (result.status === "error") toast(result.error || "AI 处理失败。");
      if (state.view === "import" && state.jobId === jobId) drawDrafts();
    }
  } catch (error) { clearInterval(state.aiTimer); toast(error.message); }
}
function drawDrafts() {
  const container = $("#ai-drafts");
  if (!container) return;
  const pending = state.drafts.filter((draft) => draft.status === "pending").length;
  container.innerHTML = state.drafts.length ? `<section class="ai-preview"><div class="section-heading"><h3>AI 识别结果 · ${state.drafts.length} 道待处理</h3><button class="button primary compact" data-action="save-all-drafts" ${pending ? "" : "disabled"}>${pending ? `一键加入题库（${pending}）` : "没有可导入题目"}</button></div><p class="field-hint">格式错误题目会标红并禁止导入；修正后可以保存。每题成功加入后会立即从这里移除。</p>${state.drafts.map((draft, index) => {
    const invalid = draft.status === "invalid", duplicate = draft.status === "duplicate";
    const options = Array.isArray(draft.options) && draft.options.length ? `<div class="question-options">${draft.options.map((option, i) => { const value = typeof option === "string" ? { key: String.fromCharCode(65 + i), text: option } : option; return `<div><b>${escapeHtml(value.key || "")}. </b>${escapeHtml(value.text || "")}</div>`; }).join("")}</div>` : "";
    return `<article class="draft-card ${invalid ? "draft-invalid" : ""} ${duplicate ? "draft-duplicate" : ""}"><div class="draft-meta">${typeName(draft.kind)}${invalid ? ` · <span>格式错误：${escapeHtml((draft.errors || []).join("；"))}</span>` : duplicate ? ` · <span>重复题目，已禁止导入</span>` : ""}</div><h4>${escapeHtml(draft.stem || "（缺少题干）")}</h4>${options}<div class="draft-answer">答案：${escapeHtml(answersText(draft.answers))}</div>${localizedExplanation(draft) ? `<div class="field-hint">解析：${escapeHtml(localizedExplanation(draft))}</div>` : ""}<div class="question-actions"><button class="mini-button" data-action="edit-draft" data-index="${index}">编辑并 AI 复核</button><button class="mini-button" data-action="direct-edit-draft" data-index="${index}">直接修改</button>${invalid ? `<button class="mini-button" data-action="retry-draft" data-index="${index}">重新让 AI 检查</button>` : ""}<button class="button ${draft.status === "pending" ? "primary" : "secondary"} compact" data-action="save-draft" data-index="${index}" ${draft.status !== "pending" ? "disabled" : ""}>${draft.status === "pending" ? "单独加入" : invalid ? "修正后才能加入" : "重复，不能加入"}</button></div></article>`;
  }).join("")}</section>` : "";
  updateErrorNavigator();
}
async function saveDraftsBulk() {
  const pending = state.drafts.filter((draft) => draft.status === "pending");
  if (!pending.length) return;
  const button = $("[data-action='save-all-drafts']"); if (button) { button.disabled = true; button.textContent = "正在加入题库…"; }
  let added = 0;
  for (const draft of pending) { try { await api(`/api/import-drafts/${draft.id}/import`, { method: "POST" }); added++; } catch (error) { toast(error.message); } await loadAiDrafts(); }
  drawDrafts(); toast(`成功加入 ${added} 道题目；未成功的仍保留在页面。`);
}
async function loadAiDrafts() { if (!state.jobId) return; const result = await api(`/api/import-jobs/${state.jobId}/ai-status`); state.drafts = result.drafts.map((item) => ({ ...item.question, id: item.id, status: item.status, errors: item.errors, attempts: item.attempts })); }
function mergeSelectedPages() {
  const areas = $$(".ocr-select:checked").map((checkbox) => $(`[data-ocr-text="${checkbox.dataset.id}"]`)).filter(Boolean);
  if (areas.length < 2) { toast("至少选择两页才能合并。"); return; }
  const combined = areas.map((area) => area.value.trim()).join("\n\n--- 下一页 ---\n\n");
  areas[0].value = combined;
  areas.slice(1).forEach((area) => { area.value = ""; area.dispatchEvent(new Event("input", { bubbles: true })); });
  toast("文字已合并到第一张图的编辑框；AI 会只处理该合并页。请检查后发送。");
}

async function renderAdmin() {
  setView("admin", "管理设置");
  clearTimeout(state.explanationTimer);
  const [users, settings, translations] = await Promise.all([api("/api/admin/users"), api("/api/admin/ai"), api("/api/admin/explanation-translations")]);
  const translationStatus = translations.status === "processing" ? `正在补全：${translations.processed}/${translations.total}` : translations.missing ? `尚有 ${translations.missing} 道题未补齐` : "全部题目已具备中、日、英解析";
  $("#view").innerHTML = `<div class="page-heading"><div><p class="eyebrow">ADMINISTRATION</p><h1>管理设置</h1><p>管理登录用户和用于答案生成的 OpenAI 兼容接口。</p></div></div><div class="admin-grid">
    <section class="panel"><h2>AI 答案服务</h2><p>OCR 图片不会发送到此服务。这里只发送整理后的文字。API Key 在数据库中使用本机密钥加密保存。</p><form id="ai-settings-form" class="stack-form"><label>API 地址<input name="base_url" required value="${escapeHtml(settings.base_url)}" placeholder="https://api.openai.com/v1"></label><label>模型名称<input name="model" required value="${escapeHtml(settings.model)}" placeholder="gpt-6.2-sol"></label><label>API Key${settings.key_configured ? " · 已保存，留空保持不变" : ""}<input name="api_key" type="password" autocomplete="new-password" placeholder="sk-…" ${settings.key_configured ? "" : "required"}></label><button class="button primary" type="submit">加密保存设置 <span>→</span></button></form></section>
    <section class="panel"><h2>题目解析语言</h2><p id="translation-progress">${escapeHtml(translationStatus)}${translations.error ? ` · ${escapeHtml(translations.error)}` : ""}</p><button class="button secondary" data-action="retry-explanation-translations" ${translations.status === "processing" || !translations.missing ? "disabled" : ""}>${translations.status === "processing" ? "正在补全…" : "补全/重试现有题目解析"}</button></section>
    <section class="panel"><h2>用户管理</h2><p>创建独立账号。每个用户有自己的题库和答题记录。</p><form id="user-form" class="stack-form"><label>用户名<input name="username" required minlength="3" maxlength="40" placeholder="字母、数字或 _ . -"></label><label>初始密码<input name="password" type="password" required minlength="10" autocomplete="new-password" placeholder="至少 10 个字符"></label><button class="button secondary" type="submit">＋ 创建用户</button></form><div style="overflow-x:auto;margin-top:18px"><table class="user-table"><thead><tr><th>用户</th><th>权限</th><th>创建时间</th><th></th></tr></thead><tbody>${users.map((user) => `<tr><td>${escapeHtml(user.username)}</td><td>${user.role === "admin" ? "管理员" : "成员"}</td><td>${new Date(user.created_at).toLocaleDateString()}</td><td>${user.role === "user" ? `<button class="mini-button delete" data-action="delete-user" data-id="${user.id}">删除</button>` : ""}</td></tr>`).join("")}</tbody></table></div></section>
    <section class="panel"><h2>部署与数据</h2><p>数据库保存在项目的 <code>data/</code> 文件夹。Tailscale 同网设备可以通过主机的 Tailscale IP 和端口 8080 访问。</p><span class="tag">SQLite · 本机持久化</span> <span class="tag">图片本地 OCR</span> <span class="tag">日语 + 英语</span></section></div>`;
  if (translations.status === "processing") pollExplanationTranslations();
}
function pollExplanationTranslations() {
  clearTimeout(state.explanationTimer);
  state.explanationTimer = setTimeout(async () => {
    if (state.view !== "admin") return;
    try {
      const status = await api("/api/admin/explanation-translations");
      const progress = $("#translation-progress");
      if (progress) progress.textContent = status.status === "processing" ? `正在补全：${status.processed}/${status.total}` : status.missing ? `尚有 ${status.missing} 道题未补齐${status.error ? ` · ${status.error}` : ""}` : "全部题目已具备中、日、英解析";
      if (status.status === "processing") pollExplanationTranslations();
      else if (status.status === "completed") renderAdmin();
    } catch (error) { console.warn("Translation status unavailable", error); }
  }, 1800);
}

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault(); const data = new FormData(event.currentTarget);
  try { const result = await api("/api/login", { method: "POST", body: JSON.stringify({ username: data.get("username"), password: data.get("password") }) }); showApp(result.user); }
  catch (error) { toast(error.message); }
});
$("#bank-form").addEventListener("submit", async (event) => {
  event.preventDefault(); const data = new FormData(event.currentTarget);
  try { const bank = await api("/api/banks", { method: "POST", body: JSON.stringify({ title: data.get("title"), description: data.get("description") }) }); $("#bank-dialog").close(); await refreshBanks(); toast("题库已创建。"); renderBank(bank.id); }
  catch (error) { toast(error.message); }
});
$("#question-form").addEventListener("submit", async (event) => {
  event.preventDefault(); const form = event.currentTarget;
  const kind = form.elements.kind.value;
  const options = form.elements.options.value.split(/\r?\n/).map((line, index) => {
    const pieces = line.split("|"); return { key: (pieces.length > 1 ? pieces.shift() : String.fromCharCode(65 + index)).trim(), text: pieces.join("|").trim() };
  }).filter((option) => option.text);
  const answers = form.elements.answers.value.split(kind === "multiple" ? /[,，\s]+/ : /\r?\n/).map((item) => item.trim()).filter(Boolean);
  const explanations = { zh: form.elements.explanation_zh.value, ja: form.elements.explanation_ja.value, en: form.elements.explanation_en.value };
  const payload = { kind, stem: form.elements.stem.value, options, answers, explanation: explanations[state.explanationLanguage] || explanations.zh, explanations, source: form.elements.source.value };
  try {
    const id = form.elements.question_id.value, bankId = form.elements.bank_id.value;
    if (!id && state.draftEditIndex !== null) {
      const saveButton = $("#question-save-button");
      const direct = state.draftEditMode === "direct";
      saveButton.disabled = true; saveButton.textContent = direct ? "正在直接保存…" : "AI 正在重新检查…";
      const result = await api(`/api/import-drafts/${state.draftEditIndex}${direct ? "/direct" : ""}`, { method: "PUT", body: JSON.stringify(payload) });
      state.draftEditIndex = null;
      state.draftEditMode = null;
      $("#question-dialog").close(); await loadAiDrafts(); drawDrafts();
      if (result.unchanged) toast("内容没有变化，题目状态保持不变。");
      else {
        const checked = result.draft;
        toast(checked.status === "pending" ? (direct ? "题目已直接保存并通过格式检查，可加入题库。" : "修改内容已由 AI 重新检查，可以导入。") : checked.status === "duplicate" ? "题目与目标题库重复，已禁止导入。" : `检查未通过：${(checked.errors || []).join("；")}`);
      }
      return;
    }
    await api(id ? `/api/questions/${id}` : `/api/banks/${bankId}/questions`, { method: id ? "PUT" : "POST", body: JSON.stringify(payload) });
    $("#question-dialog").close(); toast("题目已保存。"); renderBank(Number(bankId));
  } catch (error) { toast(error.message); }
  finally { const saveButton = $("#question-save-button"); if (saveButton) { saveButton.disabled = false; saveButton.textContent = state.draftEditIndex === null ? "保存题目 →" : state.draftEditMode === "direct" ? "直接保存（不调用 AI） →" : "保存并让 AI 重新检查 →"; } }
});
$("#practice-select-form").addEventListener("submit", (event) => {
  event.preventDefault(); const ids = $$("#practice-bank-choices input:checked").map((input) => Number(input.value));
  const mode = new FormData(event.currentTarget).get("mode"); $("#practice-select-dialog").close(); startPractice(ids, mode).catch((error) => toast(error.message));
});
$("#resume-practice").addEventListener("click", () => resumePractice().catch((error) => toast(error.message)));
$("#view").addEventListener("change", async (event) => {
  if (event.target.id !== "image-files") return;
  const files = [...event.target.files]; event.target.value = "";
  try { await uploadImages(files); } catch (error) { toast(error.message); }
});
$("#view").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]"); if (!button) return;
  const action = button.dataset.action, id = Number(button.dataset.id);
  try {
    if (action === "new-bank") openBankDialog();
    else if (action === "nav-banks" || action === "back-banks") renderBanks();
    else if (action === "open-bank") renderBank(id);
    else if (action === "add-question") openQuestionEditor(state.bankId);
    else if (action === "edit-question") {
      const questions = await api(`/api/banks/${state.bankId}/questions`); const q = questions.find((item) => item.id === id); if (q) openQuestionEditor(state.bankId, q);
    } else if (action === "delete-question") {
      if (confirm("确定删除这道题目吗？答题记录也会一并移除。")) { await api(`/api/questions/${id}`, { method: "DELETE" }); toast("题目已删除。"); renderBank(state.bankId); }
    } else if (action === "delete-bank") {
      if (confirm("确定删除整个题库吗？其中题目和答题记录也会删除。")) { await api(`/api/banks/${state.bankId}`, { method: "DELETE" }); toast("题库已删除。"); renderBanks(); }
    } else if (action === "edit-bank") {
      const bank = state.banks.find((item) => item.id === state.bankId); const title = prompt("题库名称", bank?.title || ""); if (title === null) return;
      const description = prompt("题库说明", bank?.description || "") ?? ""; await api(`/api/banks/${state.bankId}`, { method: "PUT", body: JSON.stringify({ title, description }) }); await refreshBanks(); renderBank(state.bankId);
    } else if (action === "import") renderImport(state.bankId);
    else if (action === "resume-import") {
      clearInterval(state.importTimer); state.jobId = button.dataset.job; await pollImport();
      state.aiJobId = state.jobId;
      const aiState = await api(`/api/import-jobs/${state.jobId}/ai-status`);
      if (aiState.status !== "idle") { await pollAiJob(); if (aiState.status === "processing") { clearInterval(state.aiTimer); state.aiTimer = setInterval(pollAiJob, 1700); } }
      const current = await api(`/api/import-jobs/${state.jobId}`);
      if (current.status === "queued" || current.status === "processing") state.importTimer = setInterval(pollImport, 1700);
    } else if (action === "clear-import") {
      const jobId = button.dataset.job;
      if (confirm("清理这条记录会删除 SQLite 中保存的 OCR 文字，无法恢复。确定清理吗？")) {
        await api(`/api/import-jobs/${jobId}`, { method: "DELETE" });
        if (state.jobId === jobId) { state.jobId = null; $("#import-status").textContent = "识别文字已清理。"; $("#ocr-items").innerHTML = ""; $("#ai-drafts").innerHTML = ""; }
        await refreshImportHistory(state.bankId); toast("本机识别文字已清理。");
      }
    }
    else if (action === "choose-practice") {
      const selected = $$("#view .bank-select:checked").map((input) => Number(input.dataset.id));
      openPracticePicker(selected);
    }
    else if (action === "sequential-bank") startPractice([id], "sequential");
    else if (action === "submit-answer") await submitPracticeAnswer();
    else if (action === "reveal-answer") await revealAnswer();
    else if (action === "next-question") await nextQuestion();
    else if (action === "end-practice") renderHome();
    else if (action === "font-up" || action === "font-down") {
      state.practiceFontSize = Math.max(12, Math.min(34, state.practiceFontSize + (action === "font-up" ? 2 : -2)));
      renderPracticeQuestion(state.session.result);
    }
    else if (action === "generate-drafts") await generateDrafts();
    else if (action === "background-ai") {
      state.backgroundReturn = { bankId: state.bankId, jobId: state.jobId, scrollY: window.scrollY };
      renderHome();
    }
    else if (action === "merge-pages") mergeSelectedPages();
    else if (action === "save-all-drafts") await saveDraftsBulk();
    else if (action === "save-draft") {
      const draft = state.drafts[Number(button.dataset.index)];
      await api(`/api/import-drafts/${draft.id}/import`, { method: "POST" });
      await loadAiDrafts(); drawDrafts(); toast("题目已加入题库。");
    } else if (action === "edit-draft") {
      const index = Number(button.dataset.index); openQuestionEditor(state.bankId, state.drafts[index], state.drafts[index].id, "ai");
    } else if (action === "direct-edit-draft") {
      const index = Number(button.dataset.index); openQuestionEditor(state.bankId, state.drafts[index], state.drafts[index].id, "direct");
    } else if (action === "retry-draft") {
      const draft = state.drafts[Number(button.dataset.index)]; button.disabled = true; button.textContent = "AI 正在重新检查…";
      const result = await api(`/api/import-drafts/${draft.id}`, { method: "PUT", body: JSON.stringify({ ...draft, force_recheck: true }) });
      await loadAiDrafts(); drawDrafts();
      toast(result.draft.status === "pending" ? "AI 复核通过，可以导入。" : result.draft.status === "duplicate" ? "AI 复核后发现重复，不能导入。" : `仍未通过：${(result.draft.errors || []).join("；")}`);
    } else if (action === "retry-explanation-translations") {
      await api("/api/admin/explanation-translations", { method: "POST" }); toast("开始补全现有题目的中日英解析。"); renderAdmin();
    } else if (action === "delete-user") {
      if (confirm("删除用户会一并删除其题库和答题记录。确定继续吗？")) { await api(`/api/admin/users/${id}`, { method: "DELETE" }); toast("用户已删除。"); renderAdmin(); }
    }
  } catch (error) { toast(error.message); }
});
$("#view").addEventListener("submit", async (event) => {
  if (event.target.id === "ai-settings-form") {
    event.preventDefault(); const data = new FormData(event.target);
    try { await api("/api/admin/ai", { method: "PUT", body: JSON.stringify({ base_url: data.get("base_url"), model: data.get("model"), api_key: data.get("api_key") }) }); toast("AI 设置已加密保存。"); renderAdmin(); }
    catch (error) { toast(error.message); }
  } else if (event.target.id === "user-form") {
    event.preventDefault(); const data = new FormData(event.target);
    try { await api("/api/admin/users", { method: "POST", body: JSON.stringify({ username: data.get("username"), password: data.get("password") }) }); toast("新用户已创建。"); renderAdmin(); }
    catch (error) { toast(error.message); }
  }
});
$("#top-new-bank").addEventListener("click", openBankDialog);
$("#language-toggle").addEventListener("click", () => setExplanationLanguage(state.explanationLanguage));
$("#error-prev").addEventListener("click", () => navigateErrorDraft(-1));
$("#error-next").addEventListener("click", () => navigateErrorDraft(1));
$("#ai-task-nav").addEventListener("click", () => openAiTaskFromMenu().catch((error) => toast(error.message)));
$("#menu-toggle").addEventListener("click", () => {
  const sidebar = $("#sidebar");
  if (window.matchMedia("(max-width: 760px)").matches) {
    sidebar.classList.toggle("open");
    let overlay = $(".mobile-overlay"); if (!overlay) { overlay = document.createElement("div"); overlay.className = "mobile-overlay"; document.body.append(overlay); overlay.addEventListener("click", () => { sidebar.classList.remove("open"); overlay.classList.remove("show"); }); }
    overlay.classList.toggle("show", sidebar.classList.contains("open"));
  } else sidebar.classList.toggle("collapsed");
});
$("#logout-button").addEventListener("click", async () => { await api("/api/logout", { method: "POST" }); state.user = null; showLogin(); });
$("#password-button").addEventListener("click", () => { $("#password-form").reset(); $("#password-dialog").showModal(); });
$("#password-form").addEventListener("submit", async (event) => {
  event.preventDefault(); const data = new FormData(event.currentTarget);
  try {
    await api("/api/account/password", { method: "PUT", body: JSON.stringify({ current_password: data.get("current_password"), new_password: data.get("new_password") }) });
    $("#password-dialog").close(); toast("密码已更新。");
  } catch (error) { toast(error.message); }
});
$$(".nav-item[data-view]").forEach((item) => item.addEventListener("click", () => {
  const view = item.dataset.view;
  if (view === "home") renderHome(); else if (view === "banks") renderBanks(); else if (view === "practice") openPracticePicker(); else if (view === "admin") renderAdmin().catch((error) => toast(error.message));
}));
$$(".close-modal").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
$(".brand").addEventListener("click", (event) => { event.preventDefault(); renderHome(); });

(async function init() {
  try {
    const boot = await api("/api/bootstrap");
    if (boot.user) showApp(boot.user); else showLogin();
  } catch (error) { showLogin(); toast(error.message); }
})();
