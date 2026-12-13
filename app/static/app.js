const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { user: null, banks: [], view: "home", bankId: null, jobId: null, importTimer: null, aiTimer: null, aiJobId: null, backgroundReturn: null, aiDismissedJobs: new Set(), savedPractice: null, practiceFontSize: 12, explanationLanguage: "zh", explanationTimer: null,
  uiLanguage: "zh", drafts: [], draftEditIndex: null, draftEditMode: null,
  session: { bankIds: [], mode: "random", seen: [], question: null, answered: false, count: 0 } };

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function localizedExplanation(item) {
  return item?.explanations?.[state.explanationLanguage] || item?.explanation || "";
}
const explanationLanguageNames = { zh: "中文", ja: "日本語", en: "English" };
const uiLabels = {
  "报错题目导航":["Error question navigation","エラー問題ナビゲーション"],"上一个报错":["Previous error","前のエラー"],"下一个报错":["Next error","次のエラー"],
  "输入用户名":["Enter username","ユーザー名を入力"],"输入密码":["Enter password","パスワードを入力"],"修改密码":["Change password","パスワード変更"],"退出登录":["Log out","ログアウト"],"打开菜单":["Open menu","メニューを開く"],"切换答案解析语言":["Switch explanation language","解説の言語を切り替え"],"切换界面语言":["Switch interface language","表示言語を切り替え"],"关闭":["Close","閉じる"],
  "把练习，变成进步。":"Turn practice into progress.","登录你的题库，在每一次复习中看见进步。":"Sign in to your question banks and make progress with every review.","登录":"Sign in","首次登录账号由 Docker 启动脚本生成，查看终端中的 root 密码。":"The initial account is created by the Docker startup script. Find the root password in the terminal.",
  "工作区":["Workspace","ワークスペース"],"总览":["Overview","概要"],"我的题库":["My banks","問題集"],"开始刷题":["Start practice","問題演習を始める"],"管理设置":["Admin settings","管理設定"],"数据保存在本机":["Data is stored on this computer","データはこのPCに保存されます"],"我的空间":["My space","マイスペース"],"新建题库":["New bank","問題集を作成"],"解析：中文":["Explanation: Chinese","解説：中国語"],
  "创建题库":["Create question bank","問題集を作成"],"题库名称":["Bank name","問題集名"],"简短说明":["Short description","簡単な説明"],"选填":["Optional","任意"],"考试、章节或复习目标":["Exam, chapter, or study goal","試験、章、学習目標"],"取消":["Cancel","キャンセル"],"题型":["Question type","問題形式"],"单选题":["Single choice","単一選択"],"多选题":["Multiple choice","複数選択"],"填空题":["Fill in the blank","穴埋め"],"简答题":["Short answer","短答"],"来源":["Source","出典"],"手动录入":["Manual entry","手動入力"],"题目与题干":["Question","問題文"],"支持多行文字和代码":["Multiple lines and code are supported","複数行テキストとコードに対応"],"选择题每个选项以 A| 开头；不带选项标记的后续行会接在上一项后。":"Start each choice with A|; following lines without a choice marker continue that option.","选项":["Options","選択肢"],"正确答案":["Correct answer","正解"],"选择题填写选项标记；多选可用逗号分隔，填空题每行一个空的答案。":"For choice questions, enter option labels. Separate multiple answers with commas. For blanks, enter one answer per line.","中文解析":["Chinese explanation","中国語の解説"],"日语解析":["Japanese explanation","日本語の解説"],"英语解析":["English explanation","英語の解説"],"中文思路或关键知识点":["Reasoning or key concepts in Chinese","中国語で考え方や重要ポイントを入力"],"日本語の解説":"Explanation in Japanese","English explanation":"Explanation in English","保存题目":"Save question","添加题目":"Add question","编辑题目":"Edit question",
  "选择练习范围":["Choose practice scope","演習範囲を選択"],"出题顺序":["Question order","出題順"],"错题优先 · 加权随机":["Weighted random · prioritize missed questions","間違えた問題を優先 · 重み付きランダム"],"按题目顺序":["In question order","問題順"],"继续上次刷题":["Continue previous session","前回の続きから"],"进入练习":["Start practice","演習を開始"],"重新开始刷题":["Restart practice","演習をやり直す"],"当前密码":["Current password","現在のパスワード"],"新密码":["New password","新しいパスワード"],"至少 10 个字符":["At least 10 characters","10文字以上"],"更新密码":["Update password","パスワードを更新"],
  "每天一点练习，":"A little practice every day,","让知识慢慢变成直觉。":"until knowledge becomes second nature.","把题目放进自己的题库，让复习更有方向。":"Organize questions in your own banks and give each review a purpose.","创建第一个题库":["Create your first bank","最初の問題集を作成"],"我的题库":"My banks","已整理的学习集合":"Organized study collections","收录题目":"Questions saved","持续积累，随时练习":"Build your collection and practice anytime","答题次数":"Attempts","包含正确和错误记录":"Includes correct and incorrect answers","待强化错题":"Questions to review","随机练习会优先抽到":"Weighted practice prioritizes these","最近的题库":"Recent banks","查看全部 →":"View all →","选择题库，开始错题强化":"Choose banks and review missed questions","先创建一个题库":"Create a bank first","你可以手动录入，也可以一次导入多张题目截图。":"Add questions manually or import several screenshots at once.","还没有添加说明":"No description yet","更新于 ":["Updated ","更新："],"道题":" questions","我的题库":"My banks","按主题整理问题，随时搜索、编辑或进入练习。":"Organize by topic, then search, edit, or practice anytime.","从选中题库开始练习":"Practice selected banks","搜索题库名称或说明":"Search bank names or descriptions","题库不存在或已删除。":"Question bank not found or deleted.","题库详情":"Bank details","整理和维护题目":"Organize and maintain questions","导入截图":"Import screenshots","按顺序刷题":"Practice in order","编辑题库":"Edit bank","删除题库":"Delete bank","题库还是空的":"This bank is empty","可以手动录入题目，或上传教材截图批量识别。":"Add a question manually or upload textbook screenshots for OCR.","添加第一道题":"Add the first question","题目":"Question","图片导入":"Image import","正确答案：":"Correct answer: ","解析：":"Explanation: ","编辑":"Edit","删除":"Delete","没有找到题目":"No questions found","试试其他关键词，或者录入一道新题。":"Try another search term or add a question.",
  "正在准备题目…":"Preparing a question…","正在抽取题目":"Selecting a question","正在恢复练习…":"Resuming practice…","暂时没有可出的题目。":"No more questions are available right now.","本次已刷":"Practiced this session:","题目 ":["Question ","問題 "],"已刷 ":["Practiced ","演習済み "],"结束练习":"End practice","显示答案":"Show answer","提交答案":"Submit answer","下一题":"Next question","返回总览":"Back to overview","回答正确":"Correct","已显示答案":"Answer revealed","再记住这一题":"Review this one again","错题权重会随答对次数逐渐降低。":"Missed-question weighting decreases as you answer correctly.","答错 ":["Missed ","間違い "]," 次 · 连续答对 ":[" times · Correct streak "," 回 · 連続正解 "],"题":" questions","选择一个答案":"Choose an answer","填写答案（多个空请按顺序换行填写）":"Enter answers in order, one blank per line","输入你的答案":"Enter your answer","在这里写下答案…":"Type your answer here…",
  "从截图导入题目":"Import questions from screenshots","当前题库：":"Current bank: ","返回题库":"Back to bank","图片只在本机进行 OCR。":"Images are processed locally with OCR.","使用日语 + 英语识别；识别文字会暂存在 SQLite。":"Text is recognized in Japanese and English and temporarily stored in SQLite.","你可以校正文字、合并跨页内容，然后选择文字交给 AI 整理题目与答案。":"Review the text, merge pages, then send selected text to AI to create questions and answers.","原图仅暂存在本机，清理导入记录时删除。":"Original images are temporary and are deleted when import records are cleared.","一次选择多张图片":"Select multiple images at once","最多 50 张，每张 20 MB":"Up to 50 images, 20 MB each","选择图片":"Choose images","本机识别记录":"Local OCR history","文字仅保存在本机，完成后可清理":"Text stays on this computer and can be cleared afterward","查看文字":"View text","清理":"Clear","暂无历史识别记录。":"No OCR history yet.","正在本地识别…":"Recognizing locally…","张图片":" images","正在识别":"Recognizing","张处理完成":" images processed","识别文本可编辑，选择要送给 AI 的页面。":"Edit recognized text and select pages to send to AI.","失败：":"Failed: ","已识别":"Recognized","识别中":"Recognizing","合并选中页文字":"Merge selected page text","让 AI 生成题目与答案":"Ask AI to create questions and answers","后台处理":"Run in background","清理本机识别文字":"Clear local OCR text","AI 识别结果":"AI results","道待处理":" questions to review","一键加入题库":"Add all to bank","没有可导入题目":"No questions ready to import","格式错误题目会标红并禁止导入；修正后可以保存。每题成功加入后会立即从这里移除。":"Invalid questions are marked in red and cannot be imported. Fix them to continue. Successfully imported questions disappear from this list.","格式错误：":"Format error: ","重复题目，已禁止导入":"Duplicate question; import disabled","答案：":"Answer: ","编辑并 AI 复核":"Edit and review with AI","直接修改":"Edit directly","重新让 AI 检查":"Ask AI to check again","单独加入":"Import question","修正后才能加入":"Fix before importing","重复，不能加入":"Duplicate; cannot import",
  "管理设置":"Admin settings","管理登录用户和用于答案生成的 OpenAI 兼容接口。":"Manage accounts and the OpenAI-compatible API used to generate answers.","AI 答案服务":"AI answer service","OCR 图片不会发送到此服务。":"OCR images are not sent to this service.","这里只发送整理后的文字。":"Only extracted text is sent.","API Key 在数据库中使用本机密钥加密保存。":"The API key is encrypted in the local database.","API 地址":"API URL","模型名称":"Model","加密保存设置":"Save settings securely","题目解析语言":"Explanation language","全部题目已具备中、日、英解析":"All questions have Chinese, Japanese, and English explanations","补全/重试现有题目解析":"Complete/retry existing explanations","用户管理":"User management","创建独立账号。每个用户有自己的题库和答题记录。":"Create accounts with separate banks and practice records.","用户名":"Username","初始密码":"Initial password","创建用户":"Create user","用户":"User","权限":"Role","创建时间":"Created","部署与数据":"Deployment and data","数据库保存在项目的":"Database is stored in the project folder:","SQLite · 本机持久化":"SQLite · stored locally","图片本地 OCR":"Local image OCR","日语 + 英语":"Japanese + English",
  "题库已创建。":"Question bank created.","题目已保存。":"Question saved.","题目已加入题库。":"Question added to bank.","解析语言仅支持中文、日语或英语。":"Explanation language must be Chinese, Japanese, or English.","界面语言仅支持中文、日语或英语。":"UI language must be Chinese, Japanese, or English.","开始补全现有题目的中日英解析。":"Started completing Chinese, Japanese, and English explanations.","登录已过期，请重新登录。":"Your session expired. Please sign in again.","用户名或密码错误。":"Incorrect username or password.","请先登录。":"Please sign in first.","请至少选择一个题库。":"Select at least one question bank.","先填写或选择一个答案。":"Enter or select an answer first.","请至少选择一个已识别页面。":"Select at least one recognized page.","至少选择两页才能合并。":"Select at least two pages to merge.","题目已直接保存并通过格式检查，可加入题库。":"Question saved directly and passed format checks. It can be imported.","内容没有变化，题目状态保持不变。":"No changes detected; question status is unchanged.","API Key 无法解密，请检查 API_KEY_ENCRYPTION_KEY 是否与首次启动时一致。":"Could not decrypt API key. Check that API_KEY_ENCRYPTION_KEY matches the original value.","请先在管理页配置 AI 地址、模型和 API Key。":"Configure the AI URL, model, and API key in Admin settings first.","当前题目格式错误或重复，不能导入。":"This question is invalid or duplicated and cannot be imported.","题目已删除。":"Question deleted.","题库已删除。":"Question bank deleted.","确定删除这个题库及其中所有题目吗？":"Delete this bank and all its questions?","已经是最后一道报错题。":"This is the last invalid question.","已经是第一道报错题。":"This is the first invalid question."
};
const uiLabelsJa = {
  "把练习，变成进步。":"練習を、成長に。","登录你的题库，在每一次复习中看见进步。":"問題集にログインして、復習のたびに成長を実感しましょう。","登录":"ログイン","首次登录账号由 Docker 启动脚本生成，查看终端中的 root 密码。":"初回アカウントは Docker 起動スクリプトで作成されます。root パスワードはターミナルで確認してください。","选择题每个选项以 A| 开头；不带选项标记的后续行会接在上一项后。":"各選択肢は A| で開始し、記号のない次の行は同じ選択肢の続きとして扱います。","选择题填写选项标记；多选可用逗号分隔，填空题每行一个空的答案。":"選択問題は選択肢の記号を入力してください。複数回答はカンマ区切り、穴埋めは空欄ごとに1行で入力します。","日本語の解説":"日本語の解説を入力","English explanation":"英語の解説を入力","保存题目":"問題を保存","添加题目":"問題を追加","编辑题目":"問題を編集","每天一点练习，":"毎日少しずつ練習して、","让知识慢慢变成直觉。":"知識を自然に使える力に。","把题目放进自己的题库，让复习更有方向。":"問題を自分の問題集に整理して、目的を持って復習しましょう。","我的题库":"問題集","已整理的学习集合":"整理した学習コレクション","收录题目":"登録済み問題","持续积累，随时练习":"問題を蓄積して、いつでも練習","答题次数":"解答回数","包含正确和错误记录":"正解・不正解の記録を含む","待强化错题":"復習が必要な問題","随机练习会优先抽到":"ランダム演習で優先して出題","最近的题库":"最近の問題集","查看全部 →":"すべて表示 →","选择题库，开始错题强化":"問題集を選んで、苦手問題を復習","先创建一个题库":"まず問題集を作成","你可以手动录入，也可以一次导入多张题目截图。":"問題を手入力するか、複数のスクリーンショットを一度に取り込めます。","还没有添加说明":"説明はまだありません","道题":"問","按主题整理问题，随时搜索、编辑或进入练习。":"テーマごとに問題を整理し、検索・編集・演習ができます。","从选中题库开始练习":"選択した問題集で演習","搜索题库名称或说明":"問題集名・説明を検索","题库不存在或已删除。":"問題集が見つからないか、削除されています。","题库详情":"問題集の詳細","整理和维护题目":"問題を整理・管理","导入截图":"画像を取り込む","按顺序刷题":"順番に演習","编辑题库":"問題集を編集","删除题库":"問題集を削除","题库还是空的":"この問題集は空です","可以手动录入题目，或上传教材截图批量识别。":"問題を手入力するか、教材の画像をアップロードしてまとめて認識できます。","添加第一道题":"最初の問題を追加","题目":"問題","图片导入":"画像から取り込み","正确答案：":"正解：","解析：":"解説：","编辑":"編集","删除":"削除","没有找到题目":"問題が見つかりません","试试其他关键词，或者录入一道新题。":"別のキーワードで検索するか、新しい問題を追加してください。","正在准备题目…":"問題を準備中…","正在抽取题目":"問題を選択中","正在恢复练习…":"演習を再開中…","暂时没有可出的题目。":"出題できる問題がありません。","本次已刷":"今回の演習：","结束练习":"演習を終了","显示答案":"答えを表示","提交答案":"回答を送信","下一题":"次の問題","返回总览":"概要に戻る","回答正确":"正解","已显示答案":"答えを表示しました","再记住这一题":"もう一度復習しましょう","错题权重会随答对次数逐渐降低。":"正解を重ねると、苦手問題の出題頻度が下がります。","题":"問","选择一个答案":"回答を選択してください","填写答案（多个空请按顺序换行填写）":"空欄ごとに、順番に改行して回答してください","输入你的答案":"回答を入力","在这里写下答案…":"ここに回答を入力…","从截图导入题目":"画像から問題を取り込む","当前题库：":"現在の問題集：","返回题库":"問題集に戻る","图片只在本机进行 OCR。":"画像の OCR はこのPC上で処理されます。","使用日语 + 英语识别；识别文字会暂存在 SQLite。":"日本語と英語で認識し、テキストは一時的に SQLite に保存されます。","你可以校正文字、合并跨页内容，然后选择文字交给 AI 整理题目与答案。":"テキストを修正し、ページを結合してから、選択した内容を AI に送信して問題と解答を作成できます。","原图仅暂存在本机，清理导入记录时删除。":"元画像は一時的にこのPCに保存され、取り込み履歴の削除時に消去されます。","一次选择多张图片":"複数の画像を一度に選択","最多 50 张，每张 20 MB":"最大50枚、1枚20MB","选择图片":"画像を選択","本机识别记录":"ローカル OCR 履歴","文字仅保存在本机，完成后可清理":"テキストはこのPCにのみ保存され、完了後に削除できます。","查看文字":"テキストを表示","清理":"削除","暂无历史识别记录。":"OCR 履歴はありません。","正在本地识别…":"ローカルで認識中…","张图片":"枚","正在识别":"認識中","张处理完成":"枚を処理済み","识别文本可编辑，选择要送给 AI 的页面。":"認識したテキストを編集し、AI に送るページを選択してください。","失败：":"失敗：","已识别":"認識済み","识别中":"認識中","合并选中页文字":"選択したページを結合","让 AI 生成题目与答案":"AIで問題と解答を作成","后台处理":"バックグラウンド処理","清理本机识别文字":"ローカル OCR テキストを削除","AI 识别结果":"AI の認識結果","道待处理":"問の確認待ち","一键加入题库":"問題集に一括追加","没有可导入题目":"取り込める問題はありません","格式错误题目会标红并禁止导入；修正后可以保存。每题成功加入后会立即从这里移除。":"形式に誤りがある問題は赤枠で表示され、取り込めません。修正して保存してください。追加に成功した問題は一覧から消えます。","格式错误：":"形式エラー：","重复题目，已禁止导入":"重複した問題のため取り込みできません","答案：":"解答：","编辑并 AI 复核":"編集して AI で確認","直接修改":"直接編集","重新让 AI 检查":"AI に再確認を依頼","单独加入":"この問題を追加","修正后才能加入":"修正後に追加できます","重复，不能加入":"重複のため追加できません","管理设置":"管理設定","管理登录用户和用于答案生成的 OpenAI 兼容接口。":"ユーザーと、解答生成に使用する OpenAI 互換 API を管理します。","AI 答案服务":"AI 解答サービス","OCR 图片不会发送到此服务。":"OCR 画像はこのサービスに送信されません。","这里只发送整理后的文字。":"整理したテキストのみ送信されます。","API Key 在数据库中使用本机密钥加密保存。":"API キーはこのPCの暗号化キーを使ってデータベースに保存されます。","API 地址":"API URL","模型名称":"モデル名","加密保存设置":"設定を暗号化して保存","题目解析语言":"問題解説の言語","全部题目已具备中、日、英解析":"すべての問題に中国語・日本語・英語の解説があります","补全/重试现有题目解析":"既存の解説を補完／再試行","用户管理":"ユーザー管理","创建独立账号。每个用户有自己的题库和答题记录。":"ユーザーごとに問題集と演習記録を管理するアカウントを作成します。","用户名":"ユーザー名","初始密码":"初期パスワード","创建用户":"ユーザーを作成","用户":"ユーザー","权限":"権限","创建时间":"作成日","部署与数据":"配置とデータ","数据库保存在项目的":"データベースの保存場所：","SQLite · 本机持久化":"SQLite · ローカル保存","图片本地 OCR":"画像をローカルで OCR","日语 + 英语":"日本語 + 英語","题库已创建。":"問題集を作成しました。","题目已保存。":"問題を保存しました。","题目已加入题库。":"問題を問題集に追加しました。","解析语言仅支持中文、日语或英语。":"解説の言語は中国語・日本語・英語のみです。","界面语言仅支持中文、日语或英语。":"UI の言語は中国語・日本語・英語のみです。","开始补全现有题目的中日英解析。":"既存問題の中国語・日本語・英語の解説補完を開始しました。","登录已过期，请重新登录。":"セッションの有効期限が切れました。再ログインしてください。","用户名或密码错误。":"ユーザー名またはパスワードが正しくありません。","请先登录。":"先にログインしてください。","请至少选择一个题库。":"問題集を1つ以上選択してください。","先填写或选择一个答案。":"回答を入力または選択してください。","请至少选择一个已识别页面。":"認識済みページを1つ以上選択してください。","至少选择两页才能合并。":"結合するには2ページ以上選択してください。","题目已直接保存并通过格式检查，可加入题库。":"問題を直接保存し、形式チェックに合格しました。問題集に追加できます。","内容没有变化，题目状态保持不变。":"変更がないため、問題の状態はそのままです。","API Key 无法解密，请检查 API_KEY_ENCRYPTION_KEY 是否与首次启动时一致。":"API キーを復号できません。API_KEY_ENCRYPTION_KEY が初回起動時と同じか確認してください。","请先在管理页配置 AI 地址、模型和 API Key。":"管理画面で AI URL、モデル、API キーを設定してください。","当前题目格式错误或重复，不能导入。":"この問題は形式エラーまたは重複のため取り込めません。","题目已删除。":"問題を削除しました。","题库已删除。":"問題集を削除しました。","确定删除这个题库及其中所有题目吗？":"この問題集とすべての問題を削除しますか？","已经是最后一道报错题。":"最後のエラー問題です。","已经是第一道报错题。":"最初のエラー問題です。"
};
const uiExtraLabels = {
  "题序 · ExamPractice": ["ExamPractice · Study", "ExamPractice · 学習"], "题序": ["Study Desk", "問題ノート"],
  "＋ 新建题库": ["＋ New bank", "＋ 問題集を作成"], "＋ 添加题目": ["＋ Add question", "＋ 問題を追加"], "＋ 添加第一道题": ["＋ Add first question", "＋ 最初の問題を追加"],
  "密码": ["Password", "パスワード"], "修改登录密码": ["Change password", "ログインパスワードを変更"], "管理员": ["Administrator", "管理者"], "成员": ["Member", "メンバー"],
  "上一个报错题": ["Previous error", "前のエラー問題"], "下一个报错题": ["Next error", "次のエラー問題"], "搜索题库": ["Search banks", "問題集を検索"],
  "A|选项内容": ["A|Option text", "A|選択肢"], "A|第一项\\nB|第二项\\nC|第三项": ["A|First option\\nB|Second option\\nC|Third option", "A|選択肢1\\nB|選択肢2\\nC|選択肢3"],
  "例如：Java SE 练习": ["e.g. Java SE practice", "例：Java SE の練習"], "题目已保存。": ["Question saved.", "問題を保存しました。"],
  "正在准备题目…": ["Preparing questions…", "問題を準備中…"], "正在抽取题目": ["Selecting a question", "問題を選択中"], "正在恢复练习…": ["Restoring practice…", "演習を再開中…"],
  "暂时没有可出的题目。": ["No questions are available right now.", "現在、出題できる問題はありません。"], "请至少选择一个题库。": ["Select at least one bank.", "問題集を1つ以上選択してください。"], "没有可继续的刷题进度。": ["There is no saved practice session to resume.", "再開できる演習記録がありません。"],
  "显示答案": ["Show answer", "解答を表示"], "提交答案": ["Submit answer", "解答を送信"], "下一题": ["Next question", "次の問題"], "返回总览": ["Back to overview", "概要に戻る"], "回答正确": ["Correct", "正解"], "已显示答案": ["Answer revealed", "解答を表示しました"], "再记住这一题": ["Review this one again", "もう一度復習しましょう"],
  "错题权重会随答对次数逐渐降低。": ["Missed questions appear less often as you answer them correctly.", "正解を重ねると、苦手問題の出題頻度が下がります。"], "先选择答案": ["Choose an answer first", "先に解答を選択してください"], "填写答案（多个空请按顺序换行填写）": ["Enter one answer per line, in order, for multiple blanks", "複数の空欄は順番に改行して回答してください"], "输入你的答案": ["Enter your answer", "解答を入力してください"], "在这里写下答案…": ["Write your answer here…", "ここに解答を入力…"],
  "批量图片导入": ["Import multiple images", "複数画像を取り込む"], "一次选择多张图片": ["Select multiple images", "複数の画像を選択"], "选择图片": ["Choose images", "画像を選択"], "本机识别记录": ["Local OCR history", "ローカル OCR 履歴"], "文字仅保存在本机，完成后可清理": ["Text stays on this device and can be cleared when done", "テキストはこの端末に保存され、完了後に削除できます"], "暂无历史识别记录。": ["No OCR history yet.", "OCR 履歴はありません。"], "清理": ["Clear", "削除"], "查看文字": ["View text", "テキストを表示"],
  "已完成": ["Completed", "完了"], "部分失败": ["Partially failed", "一部失敗"], "处理中": ["Processing", "処理中"], "已识别": ["Recognized", "認識済み"], "识别中": ["Recognizing", "認識中"], "清理记录": ["Clear record", "記録を削除"],
  "识别文本可编辑，选择要送给 AI 的页面。": ["Edit the recognized text and select pages to send to AI.", "認識テキストを編集し、AI に送るページを選択してください。"], "合并选中页文字": ["Merge selected pages", "選択したページを結合"], "后台处理": ["Process in background", "バックグラウンド処理"], "本机识别文字已清理。": ["Local OCR text cleared.", "ローカル OCR テキストを削除しました。"], "文字已合并到第一张图的编辑框；AI 会只处理该合并页。请检查后发送。": ["Text was merged into the first image's editor. AI will process only that page. Review it before sending.", "テキストを1枚目の編集欄に結合しました。AI はそのページのみ処理します。確認してから送信してください。"],
  "格式错误题目会标红并禁止导入；修正后可以保存。每题成功加入后会立即从这里移除。": ["Invalid questions are marked in red and cannot be imported. Fix them to continue. Successfully added questions disappear from this list.", "形式エラーの問題は赤く表示され、取り込めません。修正して保存してください。追加に成功した問題は一覧から消えます。"], "没有可导入题目": ["No questions to import", "取り込める問題はありません"], "正在加入题库…": ["Adding to bank…", "問題集に追加中…"], "AI 正在重新检查…": ["AI is reviewing…", "AI が再確認中…"], "正在直接保存…": ["Saving directly…", "直接保存中…"], "修改内容已由 AI 重新检查，可以导入。": ["The changes passed AI review and can be imported.", "変更内容は AI の確認に合格し、取り込めます。"], "题目与目标题库重复，已禁止导入。": ["This question duplicates one in the target bank and cannot be imported.", "この問題は対象の問題集と重複しているため取り込めません。"],
  "确定删除这道题目吗？答题记录也会一并移除。": ["Delete this question and its answer history?", "この問題と解答履歴を削除しますか？"], "确定删除整个题库吗？其中题目和答题记录也会删除。": ["Delete this bank, its questions, and answer history?", "この問題集と問題、解答履歴を削除しますか？"], "题库名称": ["Bank name", "問題集名"], "题库说明": ["Bank description", "問題集の説明"], "确定删除用户会一并删除其题库和答题记录。确定继续吗？": ["Deleting this user also deletes their banks and answer history. Continue?", "このユーザーを削除すると問題集と解答履歴も削除されます。続行しますか？"],
  "识别文字已清理。": ["Recognized text cleared.", "認識テキストを削除しました。"], "题库已删除。": ["Bank deleted.", "問題集を削除しました。"], "用户已删除。": ["User deleted.", "ユーザーを削除しました。"], "新用户已创建。": ["User created.", "ユーザーを作成しました。"], "AI 设置已加密保存。": ["AI settings encrypted and saved.", "AI 設定を暗号化して保存しました。"], "密码已更新。": ["Password updated.", "パスワードを更新しました。"], "AI 复核通过，可以导入。": ["AI review passed. Ready to import.", "AI の確認に合格しました。取り込めます。"], "AI 复核后发现重复，不能导入。": ["AI review found a duplicate. Import is blocked.", "AI の確認で重複が見つかったため、取り込めません。"], "请先登录。": ["Please sign in first.", "先にログインしてください。"], "登录已过期，请重新登录。": ["Your session expired. Please sign in again.", "セッションの有効期限が切れました。再度ログインしてください。"], "用户名或密码错误。": ["Incorrect username or password.", "ユーザー名またはパスワードが違います。"], "题目已直接保存并通过格式检查，可加入题库。": ["The question was saved and passed format checks. It can be added to the bank.", "問題を保存し、形式チェックに合格しました。問題集に追加できます。"], "内容没有变化，题目状态保持不变。": ["No changes detected. The question status is unchanged.", "変更がないため、問題の状態はそのままです。"], "当前题目格式错误或重复，不能导入。": ["This question has an invalid format or is a duplicate and cannot be imported.", "形式エラーまたは重複のため、この問題は取り込めません。"], "至少选择两页才能合并。": ["Select at least two pages to merge.", "結合するには2ページ以上選択してください。"], "至少选择一个已识别页面。": ["Select at least one recognized page.", "認識済みページを1つ以上選択してください。"], "先填写或选择一个答案。": ["Enter or select an answer first.", "先に解答を入力または選択してください。"], "已经是最后一道报错题。": ["This is the last error question.", "最後のエラー問題です。"], "已经是第一道报错题。": ["This is the first error question.", "最初のエラー問題です。"]
};
const uiMoreLabels = {
  "题序 · ExamPractice": ["ExamPractice · Study", "ExamPractice · 学習"], "题序": ["Study Desk", "問題ノート"], "＋ 新建题库": ["＋ New bank", "＋ 問題集を作成"], "＋ 添加题目": ["＋ Add question", "＋ 問題を追加"], "＋ 添加第一道题": ["＋ Add first question", "＋ 最初の問題を追加"], "⇧ 导入截图": ["⇧ Import images", "⇧ 画像を取り込む"], "刷题": ["Practice", "問題演習"], "单选": ["Single choice", "単一選択"], "多选": ["Multiple choice", "複数選択"], "填空": ["Fill in the blank", "穴埋め"], "简答": ["Short answer", "短答"], "错题本": ["Wrong questions", "間違えた問題"], "查看错题本": ["Open wrong questions", "間違えた問題を確認"], "点击查看错题本": ["Click to open wrong questions", "クリックして間違えた問題を確認"], "错题本 · 按顺序": ["Wrong questions · In order", "間違えた問題 · 順番に"], "错题本 · 随机": ["Wrong questions · Random", "間違えた問題 · ランダム"], "随机刷题": ["Practice randomly", "ランダム演習"], "从错题本移除": ["Remove from wrong questions", "間違えた問題から削除"], "已从错题本移除。题目仍保留在题库中。": ["Removed from wrong questions. The question remains in its bank.", "間違えた問題から削除しました。問題集には残っています。"], "还没有错题": ["No missed questions yet", "間違えた問題はありません"], "答错的题目会自动出现在这里。": ["Questions you miss appear here automatically.", "間違えた問題がここに自動で表示されます。"], "题库：": ["Bank: ", "問題集："], "错题本中的题目已全部刷完。": ["You have reviewed every question in the wrong-question notebook.", "間違えた問題をすべて演習しました。"], "返回错题本": ["Back to wrong questions", "間違えた問題に戻る"], "AI 题目处理中（0/0）": ["AI processing questions (0/0)", "AI 問題処理中（0/0）"], "图片识别 + AI 草稿": ["Image OCR + AI drafts", "画像 OCR + AI 下書き"],
  "密码": ["Password", "パスワード"], "修改登录密码": ["Change password", "ログインパスワードを変更"], "管理员": ["Administrator", "管理者"], "成员": ["Member", "メンバー"],
  "上一个报错题": ["Previous error", "前のエラー問題"], "下一个报错题": ["Next error", "次のエラー問題"], "搜索题库": ["Search banks", "問題集を検索"], "搜索题干、答案解析或代码": ["Search questions, answers, explanations, or code", "問題文・解答・解説・コードを検索"],
  "A|选项内容": ["A|Option text", "A|選択肢"], "例如：Java SE 练习": ["e.g. Java SE practice", "例：Java SE の練習"], "。填空与简答题可留空。": [". Leave blank for fill-in and short-answer questions.", "。穴埋め・短答問題では空欄のままで構いません。"],
  "正在准备题目…": ["Preparing questions…", "問題を準備中…"], "正在抽取题目": ["Selecting a question", "問題を選択中"], "正在恢复练习…": ["Restoring practice…", "演習を再開中…"], "暂时没有可出的题目。": ["No questions are available right now.", "現在、出題できる問題はありません。"], "没有可继续的刷题进度。": ["There is no saved practice session to resume.", "再開できる演習記録がありません。"], "建立题库后就可以开始刷题。": ["Create a bank to start practicing.", "問題集を作成すると演習を始められます。"], "没有匹配的题库": ["No matching banks", "一致する問題集がありません"], "试试其他搜索词，或创建一个新题库。": ["Try another search or create a new bank.", "別のキーワードで検索するか、新しい問題集を作成してください。"],
  "显示答案": ["Show answer", "解答を表示"], "提交答案": ["Submit answer", "解答を送信"], "下一题": ["Next question", "次の問題"], "返回总览": ["Back to overview", "概要に戻る"], "回答正确": ["Correct", "正解"], "已显示答案": ["Answer revealed", "解答を表示しました"], "再记住这一题": ["Review this question again", "もう一度復習しましょう"], "错题权重会随答对次数逐渐降低。": ["Missed questions appear less often as you answer correctly.", "正解を重ねると、苦手問題の出題頻度が下がります。"], "填写答案（多个空请按顺序换行填写）": ["Enter one answer per line, in order, for multiple blanks", "複数の空欄は順番に改行して回答してください"], "输入你的答案": ["Enter your answer", "解答を入力してください"], "在这里写下答案…": ["Write your answer here…", "ここに解答を入力…"], "缩小题目字体": ["Decrease question font size", "問題の文字を小さくする"], "放大题目字体": ["Increase question font size", "問題の文字を大きくする"],
  "批量图片导入": ["Import multiple images", "複数画像を取り込む"], "一次选择多张图片": ["Select multiple images", "複数の画像を選択"], "选择图片": ["Choose images", "画像を選択"], "本机识别记录": ["Local OCR history", "ローカル OCR 履歴"], "文字仅保存在本机，完成后可清理": ["Text stays on this device and can be cleared when done", "テキストはこの端末に保存され、完了後に削除できます"], "暂无历史识别记录。": ["No OCR history yet.", "OCR 履歴はありません。"], "清理": ["Clear", "削除"], "查看文字": ["View text", "テキストを表示"], "已完成": ["Completed", "完了"], "部分失败": ["Partially failed", "一部失敗"], "处理中": ["Processing", "処理中"], "已识别": ["Recognized", "認識済み"], "识别中": ["Recognizing", "認識中"], "识别文本完成后显示在这里…": ["Recognized text will appear here…", "認識したテキストはここに表示されます…"], "JPG、PNG、WebP、BMP · 最多 50 张，每张 20 MB": ["JPG, PNG, WebP, BMP · Up to 50 images, 20 MB each", "JPG、PNG、WebP、BMP · 最大50枚、各20MB"],
  "识别文本可编辑，选择要送给 AI 的页面。": ["Edit recognized text and select pages to send to AI.", "認識テキストを編集し、AI に送るページを選択してください。"], "合并选中页文字": ["Merge selected pages", "選択したページを結合"], "后台处理": ["Process in background", "バックグラウンド処理"], "本机识别文字已清理。": ["Local OCR text cleared.", "ローカル OCR テキストを削除しました。"], "文字已合并到第一张图的编辑框；AI 会只处理该合并页。请检查后发送。": ["Text was merged into the first image editor. AI will process that page only. Review it before sending.", "テキストを1枚目の編集欄に結合しました。AI はそのページのみ処理します。確認してから送信してください。"],
  "格式错误题目会标红并禁止导入；修正后可以保存。每题成功加入后会立即从这里移除。": ["Invalid questions are marked red and blocked from import. Fix them to continue. Added questions disappear from this list.", "形式エラーの問題は赤く表示され、取り込めません。修正して保存してください。追加した問題は一覧から消えます。"], "没有可导入题目": ["No questions to import", "取り込める問題はありません"], "正在加入题库…": ["Adding to bank…", "問題集に追加中…"], "AI 正在重新检查…": ["AI is reviewing…", "AI が再確認中…"], "正在直接保存…": ["Saving directly…", "直接保存中…"], "正在补全…": ["Completing…", "補完中…"], "字母、数字或 _ . -": ["Letters, numbers, or _ . -", "英字、数字、または _ . -"], "已保存，留空保持不变": ["Saved. Leave blank to keep unchanged.", "保存済みです。変更しない場合は空欄のままにしてください。"], "数据库保存在项目的": ["Database is stored in the project", "データベースの保存場所："], "收录题目": ["Questions", "登録済み問題"], "答题次数": ["Attempts", "解答回数"], "待强化错题": ["Questions to review", "復習が必要な問題"], "选择题库，开始错题强化": ["Choose banks to review missed questions", "問題集を選んで苦手問題を復習"], "＋ 创建用户": ["＋ Create user", "＋ ユーザーを作成"], "创建时间": ["Created", "作成日"], "部署与数据": ["Deployment and data", "配置とデータ"],
  "修改内容已由 AI 重新检查，可以导入。": ["Changes passed AI review and can be imported.", "変更内容は AI の確認に合格し、取り込めます。"], "题目与目标题库重复，已禁止导入。": ["This question duplicates one in the target bank and cannot be imported.", "この問題は対象の問題集と重複しているため取り込めません。"], "确定删除这道题目吗？答题记录也会一并移除。": ["Delete this question and its answer history?", "この問題と解答履歴を削除しますか？"], "确定删除整个题库吗？其中题目和答题记录也会删除。": ["Delete this bank, its questions, and answer history?", "この問題集と問題、解答履歴を削除しますか？"], "题库说明": ["Bank description", "問題集の説明"], "删除用户会一并删除其题库和答题记录。确定继续吗？": ["Deleting this user also deletes their banks and answer history. Continue?", "このユーザーを削除すると問題集と解答履歴も削除されます。続行しますか？"], "清理这条记录会删除 SQLite 中保存的 OCR 文字，无法恢复。确定清理吗？": ["Clearing this record permanently deletes its OCR text from SQLite. Continue?", "この記録を削除すると SQLite 内の OCR テキストは復元できません。続行しますか？"],
  "题目已删除。": ["Question deleted.", "問題を削除しました。"], "题库已创建。": ["Question bank created.", "問題集を作成しました。"], "用户已删除。": ["User deleted.", "ユーザーを削除しました。"], "新用户已创建。": ["User created.", "ユーザーを作成しました。"], "AI 设置已加密保存。": ["AI settings encrypted and saved.", "AI 設定を暗号化して保存しました。"], "密码已更新。": ["Password updated.", "パスワードを更新しました。"], "AI 复核通过，可以导入。": ["AI review passed. Ready to import.", "AI の確認に合格しました。取り込めます。"], "AI 复核后发现重复，不能导入。": ["AI review found a duplicate. Import is blocked.", "AI の確認で重複が見つかったため取り込めません。"], "请先登录。": ["Please sign in first.", "先にログインしてください。"], "登录已过期，请重新登录。": ["Your session expired. Please sign in again.", "セッションの有効期限が切れました。再度ログインしてください。"], "用户名或密码错误。": ["Incorrect username or password.", "ユーザー名またはパスワードが違います。"], "内容没有变化，题目状态保持不变。": ["No changes detected. The question status is unchanged.", "変更がないため、問題の状態はそのままです。"], "当前题目格式错误或重复，不能导入。": ["This question has an invalid format or is a duplicate and cannot be imported.", "形式エラーまたは重複のため、この問題は取り込めません。"], "至少选择两页才能合并。": ["Select at least two pages to merge.", "結合するには2ページ以上選択してください。"], "至少选择一个已识别页面。": ["Select at least one recognized page.", "認識済みページを1つ以上選択してください。"], "先填写或选择一个答案。": ["Enter or select an answer first.", "先に解答を入力または選択してください。"], "已经是最后一道报错题。": ["This is the last error question.", "最後のエラー問題です。"], "已经是第一道报错题。": ["This is the first error question.", "最初のエラー問題です。"], "JPG、PNG、WebP、BMP · 最多 50 张，每张 20MB": ["JPG, PNG, WebP, BMP · Up to 50 images, 20 MB each", "JPG、PNG、WebP、BMP · 最大50枚、各20MB"], "选择题每个选项以 A| 开头；不带选项标记的后续行会接在上一项后。": ["Start each choice with A|; following lines without a choice marker continue that option.", "各選択肢は A| で開始し、記号のない次の行は同じ選択肢の続きとして扱います。"], "A|第一项\\nB|第二项\\nC|第三项": ["A|First option\\nB|Second option\\nC|Third option", "A|選択肢1\\nB|選択肢2\\nC|選択肢3"],
  "导出题库": ["Export bank", "問題集をエクスポート"],
};
const uiReverse = Object.fromEntries([...Object.entries(uiLabels).flatMap(([zh, pair]) => Array.isArray(pair) ? [[pair[0], zh], [pair[1], zh]] : [[pair, zh]]), ...Object.entries(uiLabelsJa).map(([zh, ja]) => [ja, zh]), ...[uiExtraLabels, uiMoreLabels].flatMap((map) => Object.entries(map).flatMap(([zh, pair]) => [[pair[0], zh], [pair[1], zh]]))]);
const uiTextOriginals = new WeakMap(), uiAttrOriginals = new WeakMap();
function translateUiText(source, language = state.uiLanguage) {
  const trimmed = source.trim();
  if (trimmed !== source) {
    const translated = translateUiText(trimmed, language);
    return translated === trimmed ? source : `${source.match(/^\s*/)?.[0] || ""}${translated}${source.match(/\s*$/)?.[0] || ""}`;
  }
  if (language === "zh") return uiReverse[source] || source;
  const index = language === "ja" ? 1 : 0;
  const label = uiLabels[source] || uiExtraLabels[source] || uiMoreLabels[source];
  if (label) return Array.isArray(label) ? label[index] : language === "ja" ? (uiLabelsJa[source] || label) : label;
  let value = source;
  const patterns = language === "en" ? [
    [/^AI 题目处理中（(\d+)\/(\d+)）$/, "AI processing questions ($1/$2)"], [/^AI 处理中（(\d+)\/(\d+)）$/, "AI processing ($1/$2)"], [/^AI 处理完成（(\d+)题）· 点击确认$/, "AI complete ($1 questions) · Click to review"], [/^AI 处理失败 · 点击查看$/, "AI failed · Click to view"],
    [/^已刷 (\d+) 题 · (.+)$/, "Practiced $1 · $2"], [/^上次练习已出题 (\d+) 道，可继续当前进度。$/, "$1 questions in your last session. Continue where you left off."], [/^(\d+) 道题$/, "$1 questions"], [/^题目 (\d+)$/, "Question $1"], [/^第 (\d+) 道$/, "Question $1"], [/^解析：(.*)$/, "Explanation: $1"], [/^正确答案：(.*)$/, "Correct answer: $1"], [/^答案：(.*)$/, "Answer: $1"], [/^已刷 (\d+) 题，进度已保存。$/, "$1 questions practiced. Progress saved."], [/^答错 (\d+) 次 · 连续答对 (\d+) 次$/, "$1 missed · $2 correct in a row"], [/^有 (\d+) 个图片识别任务正在进行。$/, "$1 image recognition tasks are in progress."], [/^正在补全：(\d+)\/(\d+)$/, "Completing explanations: $1/$2"], [/^尚有 (\d+) 道题未补齐$/, "$1 questions still need explanations"], [/^当前题库：(.*)$/, "Current bank: $1"], [/^失败：(.*)$/, "Failed: $1"], [/^识别中 (\d+) \/ (\d+) 张图片…$/, "Recognizing $1 / $2 images…"], [/^(\d+) \/ (\d+) 张处理完成$/, "$1 / $2 images processed"]
  ] : [
    [/^AI 题目处理中（(\d+)\/(\d+)）$/, "AI 問題処理中（$1/$2）"], [/^AI 处理中（(\d+)\/(\d+)）$/, "AI 処理中（$1/$2）"], [/^AI 处理完成（(\d+)题）· 点击确认$/, "AI 完了（$1問）· クリックして表示"], [/^AI 处理失败 · 点击查看$/, "AI 処理失敗 · クリックして表示"],
    [/^已刷 (\d+) 题 · (.+)$/, "$1問を演習 · $2"], [/^上次练习已出题 (\d+) 道，可继续当前进度。$/, "前回は$1問出題しました。続きから再開できます。"], [/^(\d+) 道题$/, "$1問"], [/^题目 (\d+)$/, "問題 $1"], [/^第 (\d+) 道$/, "第$1問"], [/^解析：(.*)$/, "解説：$1"], [/^正确答案：(.*)$/, "正解：$1"], [/^答案：(.*)$/, "解答：$1"], [/^已刷 (\d+) 题，进度已保存。$/, "$1問を演習しました。進捗を保存しました。"], [/^答错 (\d+) 次 · 连续答对 (\d+) 次$/, "間違い$1回 · 連続正解$2回"], [/^有 (\d+) 个图片识别任务正在进行。$/, "画像認識タスクを$1件実行中です。"], [/^正在补全：(\d+)\/(\d+)$/, "解説を補完中：$1/$2"], [/^尚有 (\d+) 道题未补齐$/, "未完了の解説が$1問あります"], [/^当前题库：(.*)$/, "現在の問題集：$1"], [/^失败：(.*)$/, "失敗：$1"], [/^识别中 (\d+) \/ (\d+) 张图片…$/, "$1 / $2枚を認識中…"], [/^(\d+) \/ (\d+) 张处理完成$/, "$1 / $2枚を処理済み"]
  ];
  for (const [regex, replacement] of patterns) value = value.replace(regex, replacement);
  const extraPatterns = language === "en" ? [
    [/^本次已刷 (\d+) 题，进度已保存。$/, "$1 questions practiced this session. Progress saved."], [/^共 (\d+) 道待强化错题$/, "$1 questions to review"], [/^答错 (\d+) 次$/, "Missed $1 times"], [/^题库：(.*)$/, "Bank: $1"], [/^更新于 (.*)$/, "Updated $1"], [/^请求失败 \((\d+)\)$/, "Request failed ($1)"], [/^已收到 (\d+) 张图片，正在本地识别…$/, "Received $1 images. Recognizing locally…"], [/^正在识别 (\d+) \/ (\d+) 张图片…$/, "Recognizing $1 / $2 images…"], [/^(\d+) \/ (\d+) 张处理完成$/, "$1 / $2 images processed"], [/^(.+) · (\d+) 张图片$/, "$1 · $2 images"], [/^AI 识别结果 · (\d+) 道待处理$/, "AI results · $1 questions to review"], [/^一键加入题库（(\d+)）$/, "Add all to bank ($1)"], [/^让 AI 生成题目与答案（(\d+)\/(\d+)）$/, "Ask AI to create questions and answers ($1/$2)"], [/^成功加入 (\d+) 道题目；未成功的仍保留在页面。$/, "Added $1 questions. Items that were not added remain here."], [/^检查未通过：(.*)$/, "Review failed: $1"], [/^仍未通过：(.*)$/, "Still needs fixes: $1"], [/^root 管理员$/, "Root administrator"], [/^学习成员$/, "Member"]
  ] : [
    [/^本次已刷 (\d+) 题，进度已保存。$/, "今回$1問を演習しました。進捗を保存しました。"], [/^共 (\d+) 道待强化错题$/, "復習が必要な問題：$1問"], [/^答错 (\d+) 次$/, "間違い$1回"], [/^题库：(.*)$/, "問題集：$1"], [/^更新于 (.*)$/, "更新：$1"], [/^请求失败 \((\d+)\)$/, "リクエスト失敗（$1）"], [/^已收到 (\d+) 张图片，正在本地识别…$/, "$1枚を受信しました。ローカルで認識中…"], [/^正在识别 (\d+) \/ (\d+) 张图片…$/, "$1 / $2枚を認識中…"], [/^(\d+) \/ (\d+) 张处理完成$/, "$1 / $2枚を処理済み"], [/^(.+) · (\d+) 张图片$/, "$1 · $2枚"], [/^AI 识别结果 · (\d+) 道待处理$/, "AI 認識結果 · $1問を確認"], [/^一键加入题库（(\d+)）$/, "問題集に一括追加（$1）"], [/^让 AI 生成题目与答案（(\d+)\/(\d+)）$/, "AIで問題と解答を作成（$1/$2）"], [/^成功加入 (\d+) 道题目；未成功的仍保留在页面。$/, "$1問を追加しました。追加されなかった問題はここに残っています。"], [/^检查未通过：(.*)$/, "確認失敗：$1"], [/^仍未通过：(.*)$/, "未解決：$1"], [/^root 管理员$/, "root 管理者"], [/^学习成员$/, "学習メンバー"]
  ];
  for (const [regex, replacement] of extraPatterns) value = value.replace(regex, replacement);
  return value;
}
function translateUi(root = document.body) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    if (!uiTextOriginals.has(node)) uiTextOriginals.set(node, node.nodeValue);
    const translated = translateUiText(uiTextOriginals.get(node));
    if (node.nodeValue !== translated) node.nodeValue = translated;
  }
  const elements = root.nodeType === Node.ELEMENT_NODE ? [root, ...root.querySelectorAll("*")] : [...root.querySelectorAll("*")];
  for (const el of elements) for (const name of ["placeholder", "title", "aria-label", "aria-valuetext"]) {
    if (!el.hasAttribute?.(name)) continue;
    let originals = uiAttrOriginals.get(el); if (!originals) { originals = {}; uiAttrOriginals.set(el, originals); }
    if (!(name in originals)) originals[name] = el.getAttribute(name);
    el.setAttribute(name, translateUiText(originals[name]));
  }
  document.documentElement.lang = state.uiLanguage === "zh" ? "zh-CN" : state.uiLanguage;
}
const uiObserver = new MutationObserver((records) => {
  if (records.some((record) => record.target !== document.body && !record.target.closest?.("#ui-language-toggle"))) translateUi(document.body);
});
uiObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
function uiLanguageLabel(language) { return ({ zh: "Language: 中文", en: "Language: English", ja: "Language: 日本語" })[language] || "Language: English"; }
function compactUiLanguageLabel(language) { return ({ zh: "Lang: 中", en: "Lang: EN", ja: "Lang: JA" })[language] || "Lang: EN"; }
function explanationButtonLabel(language) {
  const labels = { zh: { zh: "解析：中文", ja: "解析：日本語", en: "解析：English" },
    en: { zh: "Explanation: Chinese", ja: "Explanation: Japanese", en: "Explanation: English" },
    ja: { zh: "解説：中国語", ja: "解説：日本語", en: "解説：英語" } };
  return labels[state.uiLanguage]?.[language] || labels.zh[language];
}
function compactExplanationLabel(language) {
  const prefix = state.uiLanguage === "zh" ? "解析" : state.uiLanguage === "ja" ? "解説" : "Exp";
  const name = ({ zh: "中", ja: "日", en: "EN" })[language] || "EN";
  return `${prefix}: ${name}`;
}
function refreshLanguageButtons() {
  const ui = $("#ui-language-toggle"), explanation = $("#language-toggle");
  if (!ui || !explanation) return;
  const compact = window.matchMedia("(max-width: 900px)").matches;
  ui.textContent = compact ? compactUiLanguageLabel(state.uiLanguage) : uiLanguageLabel(state.uiLanguage);
  explanation.textContent = compact ? compactExplanationLabel(state.explanationLanguage) : explanationButtonLabel(state.explanationLanguage);
}
function uiDateLocale() { return ({ zh: "zh-CN", ja: "ja-JP", en: "en-US" })[state.uiLanguage] || "zh-CN"; }
async function setUiLanguage() {
  const next = ({ zh: "en", en: "ja", ja: "zh" })[state.uiLanguage] || "en";
  state.uiLanguage = next;
  state.user.ui_language = next;
  refreshLanguageButtons();
  $("#today-label").textContent = new Intl.DateTimeFormat(uiDateLocale(), { month: "long", day: "numeric", weekday: "short" }).format(new Date());
  translateUi(document.body);
  try { await api("/api/me/preferences", { method: "PUT", body: JSON.stringify({ ui_language: next }) }); }
  catch (error) { toast(error.message); }
}
async function setExplanationLanguage(language) {
  const next = { zh: "ja", ja: "en", en: "zh" }[language] || "zh";
  state.explanationLanguage = next;
  state.user.explanation_language = next;
  refreshLanguageButtons();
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
  const el = $("#toast"); el.textContent = translateUiText(String(message)); el.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove("show"), 3000);
}
function uiConfirm(message) { return confirm(translateUiText(message)); }
function uiPrompt(message, value = "") { return prompt(translateUiText(message), value); }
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
  state.uiLanguage = user.ui_language || "zh";
  state.explanationLanguage = user.explanation_language || "zh";
  refreshLanguageButtons();
  $("#login-screen").classList.add("hidden"); $("#app-shell").classList.remove("hidden");
  $("#profile-name").textContent = user.username;
  $("#profile-role").textContent = user.role === "admin" ? "root 管理员" : "学习成员";
  $("#avatar").textContent = user.username.slice(0, 1).toUpperCase();
  $("#nav-admin").classList.toggle("hidden", user.role !== "admin");
  $("#today-label").textContent = new Intl.DateTimeFormat(uiDateLocale(), { month: "long", day: "numeric", weekday: "short" }).format(new Date());
  translateUi(document.body);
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
       <button class="stat-card stat-card-link" data-action="wrongbook" aria-label="查看错题本"><div class="stat-top"><span class="clickable-stat-label">待强化错题 <span aria-hidden="true">↗</span></span><span class="stat-icon">⌁</span></div><div class="stat-value">${stats.wrong}</div><div class="stat-sub">点击查看错题本</div></button></section>
      <div class="section-heading"><h2>最近的题库</h2><button class="text-link" data-action="nav-banks">查看全部 →</button></div>
      <div class="bank-grid">${state.banks.slice(0, 6).map((bank) => bankCard(bank, false)).join("")}</div>
      ${state.banks.length ? `<div class="practice-cta"><button class="button primary" data-action="choose-practice">选择题库，开始错题强化 <span>→</span></button></div>` : emptyState("先创建一个题库", "你可以手动录入，也可以一次导入多张题目截图。", `<button class="button primary" data-action="new-bank">新建题库</button>`)}
      ${stats.active_imports ? `<p class="muted" style="font-size:11px;margin-top:18px">有 ${stats.active_imports} 个图片识别任务正在进行。</p>` : ""}`;
  } catch (error) { toast(error.message); }
}
async function renderWrongBook() {
  setView("wrongbook", "错题本");
  try {
    const questions = await api("/api/practice/wrong-questions");
    const canPractice = questions.length > 0;
    $("#view").innerHTML = `<div class="page-heading"><div><p class="eyebrow">WRONG QUESTION REVIEW</p><h1>错题本</h1><p>共 ${questions.length} 道待强化错题</p></div><div class="heading-actions wrongbook-actions"><button class="button secondary" data-action="wrongbook-random" ${canPractice ? "" : "disabled"}>随机刷题</button><button class="button primary" data-action="wrongbook-sequential" ${canPractice ? "" : "disabled"}>按顺序刷题 <span>→</span></button></div></div>
      <div class="question-list">${canPractice ? questions.map((question) => questionRow(question, true)).join("") : emptyState("还没有错题", "答错的题目会自动出现在这里。")}</div>`;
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
async function startWrongBookPractice() {
  return startWrongBookMode("wrong_sequential");
}
async function startWrongBookMode(mode) {
  await refreshBanks();
  const bankIds = state.banks.map((bank) => bank.id);
  if (!bankIds.length) { toast("先创建一个题库"); return; }
  await startPractice(bankIds, mode);
}
function typeName(kind) { return ({ single: "单选", multiple: "多选", fill: "填空", short: "简答" })[kind] || kind; }
function optionsText(options) { return (options || []).map((option) => `${option.key}|${option.text}`).join("\n"); }
function parseChoiceOptions(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const marker = /^\s*([A-Za-z])\s*\|(.*)$/;
  if (!lines.some((line) => marker.test(line))) {
    return lines.map((line, index) => ({ key: String.fromCharCode(65 + index), text: line.trim() })).filter((option) => option.text);
  }
  const options = [];
  for (const line of lines) {
    const match = line.match(marker);
    if (match) options.push({ key: match[1].toUpperCase(), lines: [match[2]] });
    else if (options.length) options[options.length - 1].lines.push(line);
  }
  return options.map(({ key, lines: optionLines }) => ({ key, text: optionLines.join("\n").trim() })).filter((option) => option.text);
}
function answersText(answers) { return (answers || []).join("\n"); }
async function renderBank(bankId, searchTerm = "") {
  const bank = state.banks.find((item) => item.id === bankId) || (await refreshBanks()).find((item) => item.id === bankId);
  if (!bank) { toast("题库不存在或已删除。"); return renderBanks(); }
  state.bankId = bankId; setView("bank", "题库详情");
  const questions = await api(`/api/banks/${bankId}/questions?q=${encodeURIComponent(searchTerm)}`);
  $("#view").innerHTML = `<div class="bank-detail-head"><button class="back-button" data-action="back-banks" aria-label="返回">←</button><div class="page-heading"><div><p class="eyebrow">QUESTION BANK</p><h1>${escapeHtml(bank.title)}</h1><p>${escapeHtml(bank.description || "整理和维护题目")}</p></div><div class="heading-actions"><button class="button secondary" data-action="import">⇧ 导入截图</button><button class="button primary" data-action="add-question">＋ 添加题目</button></div></div></div>
    <div class="bank-toolbar"><div class="search-input"><input id="question-search" value="${escapeHtml(searchTerm)}" placeholder="搜索题干、答案解析或代码"></div><span class="tag">${questions.length} 道题</span><button class="button ghost" data-action="sequential-bank" data-id="${bankId}">按顺序刷题</button><button class="button ghost" data-action="export-bank">⇩ <span>导出题库</span></button><button class="mini-button" data-action="edit-bank">编辑题库</button><button class="mini-button delete" data-action="delete-bank">删除题库</button></div>
    <div id="question-list" class="question-list">${questions.length ? questions.map((question) => questionRow(question)).join("") : emptyState("题库还是空的", "可以手动录入题目，或上传教材截图批量识别。", `<button class="button primary" data-action="add-question">＋ 添加第一道题</button>`)}</div>`;
  let timer;
  $("#question-search").addEventListener("input", (event) => {
    const term = event.target.value;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        const matches = await api(`/api/banks/${bankId}/questions?q=${encodeURIComponent(term)}`);
        $("#question-list").innerHTML = matches.length ? matches.map((question) => questionRow(question)).join("") : emptyState("没有找到题目", "试试其他关键词，或者录入一道新题。");
      } catch (error) { toast(error.message); }
    }, 220);
  });
}
function questionRow(question, wrongBook = false) {
  const options = question.options.length ? `<div class="question-options">${question.options.map((option) => `<div><b>${escapeHtml(option.key)}.</b> ${escapeHtml(option.text)}</div>`).join("")}</div>` : "";
  const explanation = localizedExplanation(question);
  const wrongStats = wrongBook ? `<span>题库：${escapeHtml(question.bank_title)}</span><span>答错 ${question.stats.wrong_count} 次</span>` : "";
  const actions = wrongBook ? `<div class="question-actions"><button class="mini-button" data-action="dismiss-wrong-question" data-id="${question.id}">从错题本移除</button></div>` : `<div class="question-actions"><button class="mini-button" data-action="edit-question" data-id="${question.id}">编辑</button><button class="mini-button delete" data-action="delete-question" data-id="${question.id}">删除</button></div>`;
  return `<article class="question-row"><div class="question-row-top"><span class="type-pill">${typeName(question.kind)}</span><span>题目 ${question.id}</span><span>·</span><span>${question.source === "ocr_ai" ? "图片导入" : "手动录入"}</span>${wrongStats}</div><h3>${escapeHtml(question.stem)}</h3>${options}<div class="question-answer">正确答案：${escapeHtml(answersText(question.answers))}</div>${explanation ? `<div class="field-hint">解析：${escapeHtml(explanation)}</div>` : ""}${actions}</article>`;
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
    const wrongBookComplete = session.mode === "wrong_sequential" || session.mode === "wrong_random";
    $("#view").innerHTML = `<div class="practice-layout"><div class="page-heading"><div><p class="eyebrow">SESSION COMPLETE</p><h1>${wrongBookComplete ? "错题本中的题目已全部刷完。" : "暂时没有可出的题目。"}</h1><p>本次已刷 ${session.count} 题，进度已保存。</p></div></div><button class="button primary" data-action="${wrongBookComplete ? "end-wrong-practice" : "end-practice"}">${wrongBookComplete ? "返回错题本" : "返回总览"}</button></div>`; return;
  }
  const kindLabel = typeName(q.kind);
  const controls = q.kind === "single" || q.kind === "multiple" ? `<div class="practice-options">${q.options.map((option) => `<label class="answer-option"><input type="${q.kind === "single" ? "radio" : "checkbox"}" name="answer-choice" value="${escapeHtml(option.key)}"><span><b>${escapeHtml(option.key)}.</b> ${escapeHtml(option.text)}</span></label>`).join("")}</div>` : `<label class="practice-answer-input">${q.kind === "fill" ? "填写答案（多个空请按顺序换行填写）" : "输入你的答案"}<textarea id="free-answer" class="practice-input" placeholder="在这里写下答案…"></textarea></label>`;
  const explanation = localizedExplanation(result);
  const answerMarkup = result ? `<div class="answer-result ${result.correct || result.revealed ? "" : "incorrect"}"><h3>${result.correct ? "✓ 回答正确" : result.revealed ? "已显示答案" : "再记住这一题"}</h3><p><strong>正确答案：</strong>${escapeHtml(answersText(result.answers))}</p>${explanation ? `<p><strong>解析：</strong>${escapeHtml(explanation)}</p>` : ""}<p class="field-hint">答错 ${result.stats.wrong_count} 次 · 连续答对 ${result.stats.correct_streak} 次</p></div>` : "";
  const modeLabel = session.mode === "random" ? "错题优先 · 加权随机" : session.mode === "wrong_sequential" ? "错题本 · 按顺序" : session.mode === "wrong_random" ? "错题本 · 随机" : "按题目顺序";
  $("#view").innerHTML = `<div class="practice-layout"><div class="practice-toolbar"><span class="tag">${modeLabel}</span><span class="practice-progress">已刷 ${session.count} 题 · ${escapeHtml(q.bank_title)}</span><div class="practice-toolbar-actions"><div class="practice-font-controls"><button class="mini-button" data-action="font-down" aria-label="缩小题目字体">A−</button><span>${state.practiceFontSize}</span><button class="mini-button" data-action="font-up" aria-label="放大题目字体">A+</button></div><button class="mini-button" data-action="end-practice">结束练习</button></div></div>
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
  const options = parseChoiceOptions(form.elements.options.value);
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
    else if (action === "wrongbook") renderWrongBook();
    else if (action === "dismiss-wrong-question") {
      await api(`/api/practice/wrong-questions/${id}`, { method: "DELETE" });
      toast("已从错题本移除。题目仍保留在题库中。"); await renderWrongBook();
    }
    else if (action === "wrongbook-random") await startWrongBookMode("wrong_random");
    else if (action === "wrongbook-sequential") await startWrongBookPractice();
    else if (action === "nav-banks" || action === "back-banks") renderBanks();
    else if (action === "open-bank") renderBank(id);
    else if (action === "add-question") openQuestionEditor(state.bankId);
    else if (action === "edit-question") {
      const questions = await api(`/api/banks/${state.bankId}/questions`); const q = questions.find((item) => item.id === id); if (q) openQuestionEditor(state.bankId, q);
    } else if (action === "delete-question") {
      if (uiConfirm("确定删除这道题目吗？答题记录也会一并移除。")) { await api(`/api/questions/${id}`, { method: "DELETE" }); toast("题目已删除。"); renderBank(state.bankId); }
    } else if (action === "delete-bank") {
      if (uiConfirm("确定删除整个题库吗？其中题目和答题记录也会删除。")) { await api(`/api/banks/${state.bankId}`, { method: "DELETE" }); toast("题库已删除。"); renderBanks(); }
    } else if (action === "edit-bank") {
      const bank = state.banks.find((item) => item.id === state.bankId); const title = uiPrompt("题库名称", bank?.title || ""); if (title === null) return;
      const description = uiPrompt("题库说明", bank?.description || "") ?? ""; await api(`/api/banks/${state.bankId}`, { method: "PUT", body: JSON.stringify({ title, description }) }); await refreshBanks(); renderBank(state.bankId);
    } else if (action === "export-bank") {
      const payload = await api(`/api/banks/${state.bankId}/export`);
      const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
      const link = document.createElement("a"); link.href = url; link.download = `exam-practice-bank-${state.bankId}.json`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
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
      if (uiConfirm("清理这条记录会删除 SQLite 中保存的 OCR 文字，无法恢复。确定清理吗？")) {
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
    else if (action === "end-wrong-practice") renderWrongBook();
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
      if (uiConfirm("删除用户会一并删除其题库和答题记录。确定继续吗？")) { await api(`/api/admin/users/${id}`, { method: "DELETE" }); toast("用户已删除。"); renderAdmin(); }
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
$("#ui-language-toggle").addEventListener("click", () => setUiLanguage());
$("#language-toggle").addEventListener("click", () => setExplanationLanguage(state.explanationLanguage));
window.addEventListener("resize", refreshLanguageButtons, { passive: true });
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
  if (view === "home") renderHome(); else if (view === "banks") renderBanks(); else if (view === "wrongbook") renderWrongBook(); else if (view === "practice") openPracticePicker(); else if (view === "admin") renderAdmin().catch((error) => toast(error.message));
}));
$$(".close-modal").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
$(".brand").addEventListener("click", (event) => { event.preventDefault(); renderHome(); });

(async function init() {
  try {
    const boot = await api("/api/bootstrap");
    if (boot.user) showApp(boot.user); else showLogin();
  } catch (error) { showLogin(); toast(error.message); }
})();
