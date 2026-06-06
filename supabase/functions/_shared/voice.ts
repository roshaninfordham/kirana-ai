import { required } from "./http.ts";
import type { AgentEvent } from "./types.ts";

type ElevenLabsConfig = {
  apiKey?: string;
  voiceId?: string;
  ttsModel?: string;
};

export function buildVoiceScript(events: AgentEvent[], cartTitle: string) {
  const finalMessage = `Your ${cartTitle} is ready for checkout review.`;
  const progress = events
    .map((event) => event.user_visible_message)
    .filter(Boolean)
    .slice(-4)
    .join(" ");
  return `${progress} ${finalMessage}`.trim();
}

export async function elevenLabsTextToSpeech(config: ElevenLabsConfig, text: string) {
  const apiKey = required(config.apiKey, "ELEVENLABS_API_KEY is not configured");
  const voiceId = required(config.voiceId, "ELEVENLABS_VOICE_ID is not configured");
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      text,
      model_id: config.ttsModel ?? "eleven_flash_v2_5",
      voice_settings: {
        stability: 0.46,
        similarity_boost: 0.82,
        style: 0.2
      }
    })
  });

  if (!response.ok) {
    throw new Error(`ElevenLabs TTS failed with ${response.status}`);
  }

  return response.arrayBuffer();
}
