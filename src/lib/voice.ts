type VoiceCaptureResult = {
  blob: Blob;
  mimeType: string;
  filename: string;
};

type VoiceTranscript = {
  text: string;
  languageCode?: string;
  languageProbability?: number;
  provider?: string;
  model?: string;
};

const audioTypes = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/aac",
  "audio/wav"
];

const extensionForMime = (mimeType: string) => {
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("aac")) return "aac";
  if (mimeType.includes("wav")) return "wav";
  return "webm";
};

const supportedMimeType = () => {
  if (typeof MediaRecorder === "undefined") return "";
  return audioTypes.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
};

export function supportsVoiceRecording() {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== "undefined"
  );
}

export async function recordVoiceCommand(options?: {
  maxMs?: number;
  minMs?: number;
  silenceMs?: number;
  onStatus?: (message: string) => void;
}): Promise<VoiceCaptureResult> {
  if (!supportsVoiceRecording()) {
    throw new Error("Voice recording is not supported in this browser.");
  }

  const maxMs = options?.maxMs ?? 10000;
  const minMs = options?.minMs ?? 1300;
  const silenceMs = options?.silenceMs ?? 1500;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  });

  const mimeType = supportedMimeType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: BlobPart[] = [];
  let audioContext: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let monitorTimer = 0;
  let stopTimer = 0;
  const startedAt = Date.now();
  let lastVoiceAt = Date.now();
  let heardVoice = false;

  const cleanup = () => {
    window.clearInterval(monitorTimer);
    window.clearTimeout(stopTimer);
    stream.getTracks().forEach((track) => track.stop());
    source?.disconnect();
    audioContext?.close().catch(() => undefined);
  };

  try {
    audioContext = new AudioContext();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 1024;
    source = audioContext.createMediaStreamSource(stream);
    source.connect(analyser);
  } catch {
    audioContext = null;
    analyser = null;
  }

  return new Promise((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };

    recorder.onerror = () => {
      cleanup();
      reject(new Error("Microphone recording failed."));
    };

    recorder.onstop = () => {
      cleanup();
      const finalMimeType = recorder.mimeType || mimeType || "audio/webm";
      const blob = new Blob(chunks, { type: finalMimeType });
      if (blob.size < 1200) {
        reject(new Error("I did not catch enough audio. Please try again."));
        return;
      }
      resolve({
        blob,
        mimeType: finalMimeType,
        filename: `kirana-command.${extensionForMime(finalMimeType)}`
      });
    };

    recorder.start(250);
    options?.onStatus?.("Listening. Speak your request now.");

    if (analyser) {
      const samples = new Uint8Array(analyser.fftSize);
      monitorTimer = window.setInterval(() => {
        analyser?.getByteTimeDomainData(samples);
        let total = 0;
        for (const sample of samples) {
          const centered = (sample - 128) / 128;
          total += centered * centered;
        }
        const rms = Math.sqrt(total / samples.length);
        const elapsed = Date.now() - startedAt;

        if (rms > 0.025) {
          heardVoice = true;
          lastVoiceAt = Date.now();
        }

        if (heardVoice && elapsed > minMs && Date.now() - lastVoiceAt > silenceMs && recorder.state === "recording") {
          options?.onStatus?.("Got it. Transcribing your voice command.");
          recorder.stop();
        }
      }, 120);
    }

    stopTimer = window.setTimeout(() => {
      if (recorder.state === "recording") {
        options?.onStatus?.("Got it. Transcribing your voice command.");
        recorder.stop();
      }
    }, maxMs);
  });
}

export async function transcribeVoiceCommand(recording: VoiceCaptureResult): Promise<VoiceTranscript> {
  const response = await fetch("/api/voice/transcribe", {
    method: "POST",
    headers: {
      "Content-Type": recording.mimeType || "application/octet-stream",
      "X-Audio-Filename": recording.filename,
      "X-Voice-Locale": navigator.language || "auto"
    },
    body: recording.blob
  });

  const data = await response.json();
  if (!response.ok || data.status !== "ok") {
    throw new Error(data.error || `Voice transcription failed with ${response.status}`);
  }

  return {
    text: String(data.text || "").trim(),
    languageCode: data.language_code,
    languageProbability: data.language_probability,
    provider: data.provider,
    model: data.model
  };
}

export async function browserSpeechToText(): Promise<string> {
  const SpeechRecognition =
    (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

  if (!SpeechRecognition) {
    throw new Error("Browser speech recognition is not supported.");
  }

  return new Promise((resolve, reject) => {
    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = navigator.language || "en-US";

    let transcript = "";
    recognition.onresult = (event: any) => {
      transcript = Array.from(event.results)
        .map((result: any) => result[0]?.transcript || "")
        .join(" ")
        .trim();
    };
    recognition.onerror = (event: any) => reject(new Error(event.error || "Speech recognition failed."));
    recognition.onend = () => {
      if (transcript) resolve(transcript);
      else reject(new Error("No speech was detected. Please try again."));
    };
    recognition.start();
  });
}
