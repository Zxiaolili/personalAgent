# Personal Agent（个人贾维斯）

一个面向「只有你」的本地伙伴：它读你的长期记忆、日记与零散记录，在聊天里帮你理清思路、做选择，并把值得留下的对话写回记忆库。数据默认落在本机目录里，由你掌控。

## 你想用它做什么

- **聊天与决策**：像和熟悉你上下文的同伴对话，而不是每次从零解释背景。
- **统一记忆**：偏好、约定、目标、人名地名等写在 `MEMORY.md`；日常内容通过网页录入或 API 写入 `memory-workspace`。
- **可扩展录入**：日记、笔记、转写文本、（可选）服务端语音转写等模块把信息沉淀成可检索的记忆块。

## 技术栈

- **运行时**：Node.js + TypeScript  
- **网关**：Hono（`PORT` 默认 `8787`）  
- **模型**：OpenAI 兼容 API（官方或阿里云百炼等，见 `.env.example`）

## 快速开始

1. 安装依赖：

   ```bash
   npm install
   ```

2. 配置环境变量：

   ```bash
   cp .env.example .env
   ```

   至少填写 `OPENAI_API_KEY`、`OPENAI_CHAT_MODEL`；若用百炼等代理，再设 `OPENAI_BASE_URL`。其余说明见 `.env.example` 内注释。

3. 启动（项目根目录）：

   ```bash
   ./start.sh          # 默认开发模式：tsx 热重载
   ./start.sh prod     # 先编译再运行 dist
   ```

   或直接：`npm run dev`。浏览器打开终端里打印的地址（一般为 `http://127.0.0.1:8787/`）。

## 记忆放在哪

默认数据根目录为 `./data`（可用环境变量 `DATA_DIR` 修改）。记忆工作区为：

`{DATA_DIR}/memory-workspace/`

- `MEMORY.md`：长期、稳定的「基线记忆」，适合手改。  
- `memory/YYYY-MM-DD.md`：按日聚合的内容。  
- `meta/`：日摘要与索引（含 `npm run memory:index` 或定时任务 `MEMORY_META_INDEX_CRON` 维护的侧车数据）。

首次启动会自动初始化工作区；若存在旧版 `memories.jsonl`，会尝试迁移。

## 常用脚本

| 命令 | 说明 |
|------|------|
| `npm run dev` | 开发：tsx watch |
| `npm run build` / `npm start` | 生产构建与运行 |
| `./start.sh` / `./start.sh prod` | 一键启动（含首次 `npm install`） |
| `npm run memory:index` | 离线重建记忆侧车索引 |

## HTTP API（摘要）

- `GET /health` — 健康检查  
- `GET /v1/input-modules` — 已注册的录入模块  
- `POST /v1/ingest/:moduleId` — 按模块写入记忆（如 `diary`、`note`、`transcript-text`、`audio`）  
- `POST /v1/chat` — 对话（可选 `useMemory: true` 注入记忆上下文）  
- `GET /v1/memories/recent` — 最近记忆条目  

静态页面与对话 UI 由 `GET /` 提供。

## 隐私与安全

- 勿将 `.env` 与含真实隐私的数据目录提交到公开仓库；仓库内已有 `.gitignore` 时请确认包含 `.env` 与你希望排除的路径。

## 许可

私有项目（`package.json` 中 `"private": true`）。如需开源再补 LICENSE 即可。
