/** 可插拔语音转文字：实现类可对接 Whisper API、本地 whisper.cpp、云厂商 ASR 等 */
export interface SpeechToText {
  readonly name: string;
  transcribe(input: { mimeType: string; dataBase64: string }): Promise<string>;
}
