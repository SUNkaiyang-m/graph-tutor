# GraphTutor demo video — narration script (Chinese)

Target total: 2:36 (156 s). Voice: Helio (`avocado_v2:MAI_03`), `--language zh`, `--speed 100`.
Audio: one mp3 per scene in `demo-video/out/audio/scene-N.mp3`.

## Timeline

Screen recording covers scenes 1, 2, 4, 5, 6, 7 back-to-back (120 s).
Assembly inserts stills: scene 3 = architecture diagram (24 s), scene 8 = end card (12 s).

| Scene | Final time | Dur | On-screen caption | What the picture shows |
|---|---|---|---|---|
| 1 | 0:00–0:12 | 12 s | 一份大纲，五位智能体：图谱、测验、学习计划 | App landing page, empty graph state |
| 2 | 0:12–0:28 | 16 s | 先读懂大纲：知识点、关系、先修顺序 | Click "Load sample course"; syllabus text fills the textarea |
| 3 | 0:28–0:52 | 24 s | 架构：总控 + 四个智能体 + 大模型层 | STILL: architecture diagram (from README) |
| 4 | 0:52–1:22 | 30 s | 流水线实况：每一步都在日志里 | Click "Run pipeline"; activity log shows Extractor → Graph Builder → Quiz → Planner |
| 5 | 1:22–1:44 | 22 s | 235 个节点，分层知识图谱，无环校验 | Graph renders; pan/zoom; click a node, details open |
| 6 | 1:44–2:04 | 20 s | 答题即测掌握度：答对 +20，答错 −10 | Quiz tab; answer one question; mastery bar moves |
| 7 | 2:04–2:24 | 20 s | 先修优先，最弱先学；一键导出 JSON | Study plan view; click Export, JSON downloads |
| 8 | 2:24–2:36 | 12 s | (none — card carries the text) | STILL: end card with repo + demo links |

## Narration (exact text per scene)

### Scene 1 (12 s)
给 GraphTutor 一份课程大纲，五位智能体把它变成知识图谱、一套测验和一份学习计划。

### Scene 2 (16 s)
一份大纲动辄几十页，学生常常不知道先学什么、自己掌握了多少。GraphTutor 先把大纲读懂，再告诉你从哪开始。

### Scene 3 (24 s)
架构分三层：总控智能体负责编排和重试；抽取、建图、出题、规划四个智能体各管一步，都有自己的提示词和严格的数据格式；底层是兼容 OpenAI 接口的大模型层，默认 DeepSeek。没有密钥也能跑，演示模式自带做好的数据。

### Scene 4 (30 s)
点一下加载示例课程，再点运行流水线。看底部的活动日志：抽取先读出知识点和关系，建图做分层和校验，出题按知识点生成题目，最后规划结合测验结果排出学习计划。每一步都看得见。

### Scene 5 (22 s)
这是生成的知识图谱：二百三十五个节点，从课程、模块、单元，一路分层到知识点和能力，还经过了无环校验。点一个节点，就能看到它的上下游关系。

### Scene 6 (20 s)
切到测验，答一道题试试。答对加二十分，答错扣十分，掌握度立刻更新，还会保存下来，下次打开还在。题目都和图谱里的知识点一一对应。

### Scene 7 (20 s)
学习计划按先修关系排好，掌握最弱的排在前面，每节标明了时长。点导出，整张图谱和学习进度能存成一个文件，随时再导回来。

### Scene 8 (12 s)
纯静态网站，没有后端。演示模式不用密钥；实时模式用你自己的密钥。链接都在屏幕上。

## Honesty rules (do not break)

- Demo Mode only. Never paste an API key, never show Live Mode running.
- Narration must say Live Mode takes the user's own DeepSeek-compatible key (scene 3 and scene 8 do this).
- No invented metrics. Verified numbers only: 235 nodes, 287 edges, 20 questions, 8 sessions, +20/−10 quiz, +25/−10 diagnostic.
