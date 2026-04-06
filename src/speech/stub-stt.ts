import type { SpeechToText } from "./types.js";

/** 无密钥时的占位实现，便于联调录入链路 */
export class StubSpeechToText implements SpeechToText {
  readonly name = "stub";
  async transcribe(): Promise<string> {
    return "[stub STT] 请配置真实 SpeechToText 实现（如 OpenAIWhisperStt）并设置 OPENAI_API_KEY";
  }
}

/** 明确告知当前配置无法做语音转写（避免对不存在的接口发请求得到 404） */
export class UnavailableSpeechToText implements SpeechToText {
  readonly name = "unavailable";
  constructor(private readonly message: string) {}
  async transcribe(): Promise<string> {
    throw new Error(this.message);
  }
}
