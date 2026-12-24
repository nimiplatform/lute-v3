# LUTE v3 — 沉浸式外语精读与词汇掌握追踪

LUTE v3（Learning Using Texts）是一款基于分级阅读与语境习得的外语精读工具。本桌面应用直接运行原版上游 **LUTE v3** Python Flask、SQLAlchemy 与 SQLite 引擎，文章中的每个单词与多词短语都会按个人掌握度分色高亮——从**未知（0）**、**初遇（1）**、**学习中（2–4）**到**已掌握（5 / Wkn）**。

## 快速上手

1. **离线即开即读** — 无需登录即可本地运行。首次启动会自动在隔离目录中初始化 SQLite 数据库（`lute.db`），并加载原版预置语种、示例分级短文及交互式教程。
2. **导入书籍与网页** — 通过 **Books → Create new Book** 粘贴外语文本，或导入 `.txt`、`.epub`、`.pdf`、`.srt`、`.vtt` 文件（支持同步配音音频），亦可通过 **Import web page** 导入网页文章。
3. **词条与短语追踪** — 阅读时点击任意高亮词即可编辑释义、读音/罗马音、词根父词、标签与掌握级别（`1`–`5`、`Wkn` 或 `Ign`）；按住拖选多个相邻词即可创建多词短语，整座书库的高亮状态实时联动更新。
4. **词库管理与导出** — 在 **Terms** 中筛选、批量编辑或导出 CSV / Anki 词卡。

## 按需 AI 阅读导师（由 Nimi Runtime 驱动）

需要语境解析或朗读时，点击右下角 **AI Tutor**（快捷键 `Alt+T`）按需调用已连接的 Nimi PC 模型：

- **词条精讲与词源解析（`tutor` 槽位）** — 自动读取当前 LUTE v3 书页、选中词条及 `lute.db` 中已有释义，给出语境翻译、读音、词根词源与语法拆解，并支持一键 **Save Gloss to LUTE DB** 直接写回本地 SQLite 词库。
- **句法拆解与例句拓展（`tutor` 槽位）** — 逐句分析复杂从句与习语，或生成贴合当前水平的自然例句。
- **句段朗读（`tts` 槽位，可选）** — 在 Nimi Center 配置语音合成模型后，可朗读当前选中词条或句子；未配置时不会打扰日常阅读。

尚未连接 Nimi PC 或未配置模型时，触发 AI 操作会弹出 Nimi Center 引导配置，不会影响或清空任何本地书籍与词库数据。

## 跨应用生词本集成

连接 Nimi Home 后，LUTE v3 会在线注册 `io.github.nimiplatform.lute-v3.vocabulary.v1` 集成服务（`vocabulary.list_learning_terms`）。经你授权的协作应用（例如 **Qwerty Learner**）可直接从 `lute.db` 读取你的实时在学生词进行打字与记忆巩固练习。

## 数据与隐私

- 所有语言配置、书籍、书页、分词句子、词条掌握状态、阅读统计与设置均保存在 Nimi 主机配置目录的本地 SQLite 数据库（`Electron userData/lute-data/lute.db`）中。
- 自动/手动备份、书籍音频、词条图片与自定义主题均保存在 `Electron userData/lute-data/` 目录内，不会写入主机用户目录的其他位置。
- 仅在你主动使用 **AI Reading Tutor** 时，当前选中词条、上下文句段、书页摘录或近期在学生词会被发送至你配置的 Nimi Runtime 模型。

## 使用说明与限制

- 本应用为原生桌面应用（`native` 载体），内置本地 Python 3.12 + Flask + Waitress + SQLite 引擎。
- 日语 MeCab（`natto-py`）形态分析为可选能力，仅在系统安装 MeCab 时启用；其余空格分隔与字符分词语种开箱即用。
- 外链在线词典与网页导入功能需在联网环境下使用。

## 帮助与上游项目

- [Nimi 适配仓库](https://github.com/nimiplatform/lute-v3) · [反馈问题](https://github.com/nimiplatform/nimi/issues)
- 上游 LUTE v3 项目（MIT 许可）：https://github.com/LuteOrg/lute-v3
- LUTE v3 官方手册：https://luteorg.github.io/lute-manual/
