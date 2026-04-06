import OpenAI, { APIError, toFile } from "openai";
import type { SpeechToText } from "./types.js";

export class OpenAIWhisperStt implements SpeechToText {
  readonly name = "openai-whisper";
  private client: OpenAI;

  constructor(
    apiKey: string,
    baseURL: string | undefined,
    private readonly transcriptionModel: string
  ) {
    this.client = new OpenAI({ apiKey, baseURL });
  }

  async transcribe(input: { mimeType: string; dataBase64: string }): Promise<string> {
    const buf = Buffer.from(input.dataBase64, "base64");
    const ext = input.mimeType.includes("wav")
      ? "wav"
      : input.mimeType.includes("webm")
        ? "webm"
        : "mp3";
    const file = await toFile(buf, `audio.${ext}`, { type: input.mimeType || "audio/webm" });
    try {
      const res = await this.client.audio.transcriptions.create({
        file,
        model: this.transcriptionModel,
      });
      return typeof res === "string" ? res : (res as { text?: string }).text ?? "";
    } catch (e) {
      if (e instanceof APIError && e.status === 404) {
        throw new Error(
          "语音转写接口返回 404：当前 OPENAI_BASE_URL（或 OPENAI_WHISPER_BASE_URL）可能不支持 OpenAI 的 /v1/audio/transcriptions。聊天用阿里云百炼时，请另设 OPENAI_WHISPER_BASE_URL=https://api.openai.com/v1 与可用的 OPENAI_WHISPER_API_KEY。"
        );
      }
      throw e;
    }
  }
}
