import "dotenv/config";
import path from "node:path";
import { runMemoryMetaIndex } from "../memory/memory-meta-index.js";

const force = process.argv.includes("--force");

/** 仅索引磁盘，不依赖聊天模型；DATA_DIR 与主服务 config 默认一致 */
const dataDir = path.resolve((process.env.DATA_DIR ?? "./data").trim() || "./data");
const workspaceRoot = path.join(dataDir, "memory-workspace");

const stats = await runMemoryMetaIndex(workspaceRoot, { force });
console.log(JSON.stringify({ workspaceRoot, ...stats }, null, 2));
