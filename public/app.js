const chatLog = document.getElementById("chat-log");
const chatForm = document.getElementById("chat-form");
const chatInput = document.getElementById("chat-input");
const chatUseMemory = document.getElementById("chat-use-memory");
const btnClearChat = document.getElementById("btn-clear-chat");
const statusEl = document.getElementById("status");
const diaryForm = document.getElementById("diary-form");
const noteForm = document.getElementById("note-form");
const memList = document.getElementById("mem-list");
const btnRefreshMem = document.getElementById("btn-refresh-mem");
const btnRecStart = document.getElementById("btn-rec-start");
const btnRecStop = document.getElementById("btn-rec-stop");
const recState = document.getElementById("rec-state");
const btnBrowserSttStart = document.getElementById("btn-browser-stt-start");
const btnBrowserSttStop = document.getElementById("btn-browser-stt-stop");
const browserSttText = document.getElementById("browser-stt-text");
const browserSttState = document.getElementById("browser-stt-state");
const browserSttUnsupported = document.getElementById("browser-stt-unsupported");
const btnBrowserSttSave = document.getElementById("btn-browser-stt-save");

const BrowserSpeechCtor =
  typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);

if (browserSttUnsupported) {
  if (BrowserSpeechCtor) {
    browserSttUnsupported.hidden = true;
  } else {
    browserSttUnsupported.hidden = false;
    if (btnBrowserSttStart) btnBrowserSttStart.disabled = true;
  }
}

let browserSpeechRec = null;
let browserSpeechPrefix = "";

function finishBrowserSpeechUi() {
  browserSpeechRec = null;
  if (btnBrowserSttStart) btnBrowserSttStart.disabled = !BrowserSpeechCtor;
  if (btnBrowserSttStop) btnBrowserSttStop.disabled = true;
  if (browserSttState) browserSttState.textContent = "未在识别";
}

btnBrowserSttStart?.addEventListener("click", () => {
  if (!BrowserSpeechCtor || !browserSttText || !browserSttState) return;
  if (browserSpeechRec) {
    try {
      browserSpeechRec.stop();
    } catch {
      /* noop */
    }
    browserSpeechRec = null;
  }

  const existing = browserSttText.value.trim();
  browserSpeechPrefix = existing ? `${existing}\n` : "";

  const Rec = BrowserSpeechCtor;
  browserSpeechRec = new Rec();
  browserSpeechRec.lang = "zh-CN";
  browserSpeechRec.continuous = true;
  browserSpeechRec.interimResults = true;

  browserSpeechRec.onresult = (event) => {
    let interim = "";
    let finals = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const piece = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finals += piece;
      } else {
        interim += piece;
      }
    }
    if (finals) {
      browserSpeechPrefix += finals;
    }
    browserSttText.value = browserSpeechPrefix + interim;
  };

  browserSpeechRec.onerror = (ev) => {
    if (ev.error === "no-speech" || ev.error === "aborted") return;
    setStatus(`语音识别: ${ev.error}`, true);
    try {
      browserSpeechRec?.stop();
    } catch {
      /* noop */
    }
  };

  browserSpeechRec.onend = () => {
    finishBrowserSpeechUi();
  };

  try {
    browserSpeechRec.start();
    btnBrowserSttStart.disabled = true;
    if (btnBrowserSttStop) btnBrowserSttStop.disabled = false;
    browserSttState.textContent = "正在听…";
    setStatus("");
  } catch (err) {
    finishBrowserSpeechUi();
    setStatus(err instanceof Error ? err.message : "无法启动语音识别", true);
  }
});

btnBrowserSttStop?.addEventListener("click", () => {
  if (!browserSpeechRec) {
    finishBrowserSpeechUi();
    return;
  }
  try {
    browserSpeechRec.stop();
  } catch {
    finishBrowserSpeechUi();
  }
});

btnBrowserSttSave?.addEventListener("click", async () => {
  if (!browserSttText) return;
  const text = browserSttText.value.trim();
  if (!text) {
    setStatus("请先完成识别或手动输入文字", true);
    return;
  }
  setStatus("正在保存…");
  try {
    await postJson("/v1/ingest/transcript", {
      text,
      title: `语音笔记 ${new Date().toLocaleString()}`,
    });
    setStatus("已写入记忆");
    await loadMemories();
  } catch (err) {
    setStatus(err instanceof Error ? err.message : String(err), true);
  }
});

const tabButtons = document.querySelectorAll(".tab-rail .tab-btn");
const tabPanels = document.querySelectorAll(".tab-panel");

/**
 * @param {string} id chat | diary | audio | memory
 */
function activateTab(id) {
  tabButtons.forEach((btn) => {
    const on = btn.dataset.tab === id;
    btn.setAttribute("aria-selected", on ? "true" : "false");
    btn.tabIndex = on ? 0 : -1;
  });
  tabPanels.forEach((panel) => {
    const on = panel.id === `panel-${id}`;
    panel.classList.toggle("is-active", on);
    panel.toggleAttribute("hidden", !on);
  });
  if (id === "memory") void loadMemories();
}

tabButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const id = btn.dataset.tab;
    if (id) activateTab(id);
  });
});

tabButtons.forEach((btn, i) => {
  btn.addEventListener("keydown", (e) => {
    const keys = ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const dir = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
    const next = (i + dir + tabButtons.length) % tabButtons.length;
    tabButtons[next].focus();
    activateTab(tabButtons[next].dataset.tab ?? "chat");
  });
});

/** @type {{ role: 'user' | 'assistant' | 'system'; content: string }[]} */
let messages = [];

/** @type {MediaRecorder | null} */
let mediaRecorder = null;
/** @type {BlobPart[]} */
let recChunks = [];

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("error", isError);
}

function appendBubble(role, content) {
  const div = document.createElement("div");
  div.className = `bubble ${role}`;
  div.textContent = content;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function renderChat() {
  chatLog.innerHTML = "";
  for (const m of messages) {
    appendBubble(m.role, m.content);
  }
}

async function postJson(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.message ?? data.error ?? res.statusText;
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  return data;
}

chatForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;

  messages.push({ role: "user", content: text });
  chatInput.value = "";
  renderChat();
  setStatus("正在回复…");

  try {
    const useMemory = chatUseMemory instanceof HTMLInputElement && chatUseMemory.checked;
    const data = await postJson("/v1/chat", { messages, useMemory });
    messages.push({ role: "assistant", content: data.reply ?? "（无内容）" });
    renderChat();
    setStatus("");
  } catch (err) {
    messages.pop();
    renderChat();
    setStatus(err instanceof Error ? err.message : String(err), true);
  }
});

chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});

btnClearChat.addEventListener("click", () => {
  messages = [];
  renderChat();
  setStatus("已清空本轮对话（未删除已保存的记忆）");
});

diaryForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(diaryForm);
  const title = String(fd.get("title") ?? "").trim();
  const mood = String(fd.get("mood") ?? "").trim();
  const text = String(fd.get("text") ?? "").trim();
  if (!text) return;

  setStatus("正在保存日记…");
  try {
    await postJson("/v1/ingest/diary", {
      text,
      ...(title ? { title } : {}),
      ...(mood ? { mood } : {}),
    });
    diaryForm.reset();
    setStatus("日记已写入记忆");
    await loadMemories();
  } catch (err) {
    setStatus(err instanceof Error ? err.message : String(err), true);
  }
});

noteForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!noteForm) return;
  const fd = new FormData(noteForm);
  const title = String(fd.get("title") ?? "").trim();
  const text = String(fd.get("text") ?? "").trim();
  if (!text) return;

  setStatus("正在保存笔记…");
  try {
    await postJson("/v1/ingest/note", {
      text,
      ...(title ? { title } : {}),
    });
    noteForm.reset();
    setStatus("笔记已写入记忆");
    await loadMemories();
  } catch (err) {
    setStatus(err instanceof Error ? err.message : String(err), true);
  }
});

function formatTime(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleString();
  } catch {
    return iso;
  }
}

async function loadMemories() {
  try {
    const res = await fetch("/v1/memories/recent?limit=40");
    const data = await res.json();
    const items = data.items ?? [];
    memList.innerHTML = "";
    for (const it of items) {
      const li = document.createElement("li");
      li.className = "mem-item";
      const meta = document.createElement("div");
      meta.className = "mem-meta";
      const kind = document.createElement("span");
      kind.className = "mem-kind";
      kind.textContent = it.kind ?? "?";
      const time = document.createElement("span");
      time.textContent = formatTime(it.createdAt);
      meta.append(kind, time);
      const body = document.createElement("div");
      body.className = "mem-body";
      const prefix = it.title ? `「${it.title}」 ` : "";
      body.textContent = prefix + (it.content ?? "");
      li.append(meta, body);
      memList.appendChild(li);
    }
  } catch {
    memList.innerHTML = "";
    const li = document.createElement("li");
    li.className = "mem-item";
    li.textContent = "无法加载记忆列表";
    memList.appendChild(li);
  }
}

btnRefreshMem.addEventListener("click", () => loadMemories());

btnRecStart.addEventListener("click", async () => {
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus("当前环境不支持录音", true);
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "";
    mediaRecorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);
    recChunks = [];
    mediaRecorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) recChunks.push(ev.data);
    };
    mediaRecorder.start();
    recState.textContent = "录音中…";
    btnRecStart.disabled = true;
    btnRecStop.disabled = false;
    setStatus("");
  } catch (err) {
    setStatus(err instanceof Error ? err.message : "无法打开麦克风", true);
  }
});

btnRecStop.addEventListener("click", () => {
  if (!mediaRecorder || mediaRecorder.state === "inactive") return;
  const rec = mediaRecorder;
  rec.addEventListener(
    "stop",
    async () => {
      rec.stream.getTracks().forEach((t) => t.stop());
      btnRecStart.disabled = false;
      btnRecStop.disabled = true;
      recState.textContent = "处理中…";

      const blob = new Blob(recChunks, { type: rec.mimeType || "audio/webm" });
      recChunks = [];
      mediaRecorder = null;

      const reader = new FileReader();
      reader.onloadend = async () => {
        const result = reader.result;
        if (typeof result !== "string") {
          recState.textContent = "未在录音";
          setStatus("读取录音失败", true);
          return;
        }
        const comma = result.indexOf(",");
        const dataBase64 = comma >= 0 ? result.slice(comma + 1) : result;
        setStatus("正在上传并转写…");
        try {
          await postJson("/v1/ingest/audio", {
            dataBase64,
            mimeType: blob.type || "audio/webm",
            title: `录音 ${new Date().toLocaleString()}`,
          });
          recState.textContent = "未在录音";
          setStatus("录音已转写并写入记忆");
          await loadMemories();
        } catch (err) {
          recState.textContent = "未在录音";
          setStatus(err instanceof Error ? err.message : String(err), true);
        }
      };
      reader.onerror = () => {
        recState.textContent = "未在录音";
        setStatus("读取录音失败", true);
      };
      reader.readAsDataURL(blob);
    },
    { once: true }
  );
  rec.stop();
});

activateTab("chat");
renderChat();
loadMemories();
