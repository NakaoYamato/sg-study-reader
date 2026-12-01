export class AiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiConfigError';
  }
}

export class AiBusyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiBusyError';
  }
}

type AiRequestOptions = {
  systemPrompt: string;
  userPrompt: string;
  jsonMode?: boolean;
};

type GeminiResponse = {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: { message?: string; status?: string };
};

type OpenAiResponse = {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: { message?: string };
};

const TRANSIENT_STATUS_CODES = new Set([429, 500, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isHighDemandMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('resource exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('try again later')
  );
}

async function requestGeminiModel(
  model: string,
  options: AiRequestOptions,
  apiKey: string
): Promise<{ ok: true; text: string } | { ok: false; status: number; message: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: options.systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: options.userPrompt }],
        },
      ],
      generationConfig: {
        temperature: options.jsonMode ? 0.4 : 0.6,
        ...(options.jsonMode ? { responseMimeType: 'application/json' } : {}),
      },
    }),
  });

  const data = (await res.json()) as GeminiResponse;
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      message: data.error?.message || `Gemini API error (${res.status})`,
    };
  }

  const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!text) {
    return {
      ok: false,
      status: 502,
      message: 'Gemini APIから有効な応答を取得できませんでした。',
    };
  }

  return { ok: true, text };
}

type GeminiModelListResponse = {
  models?: Array<{
    name?: string;
    supportedGenerationMethods?: string[];
  }>;
};

async function listAvailableGeminiModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as GeminiModelListResponse;
    const names = (data.models ?? [])
      .filter(
        (m) =>
          typeof m.name === 'string' &&
          m.name.includes('gemini') &&
          !m.name.includes('embedding') &&
          !m.name.includes('tts') &&
          !m.name.includes('image') &&
          !m.name.includes('robotics') &&
          !m.name.includes('computer-use') &&
          !m.name.includes('deep-research') &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m) => (m.name as string).replace(/^models\//, ''));

    // flash系を優先し、次にその他geminiモデルを試す
    return names.sort((a, b) => {
      const aFlash = a.includes('flash') ? 0 : 1;
      const bFlash = b.includes('flash') ? 0 : 1;
      return aFlash - bFlash;
    });
  } catch {
    return [];
  }
}

async function callGemini(options: AiRequestOptions, apiKey: string): Promise<string> {
  const primaryModel = process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';
  let hadTransientError = false;
  let lastMessage = 'Gemini APIの呼び出しに失敗しました。';

  const tryModel = async (model: string): Promise<string | null> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await requestGeminiModel(model, options, apiKey);
      if (result.ok) {
        return result.text;
      }

      lastMessage = result.message;

      const isTransient =
        TRANSIENT_STATUS_CODES.has(result.status) || isHighDemandMessage(result.message);

      if (isTransient) {
        hadTransientError = true;
        if (attempt === 0) {
          await sleep(700);
          continue;
        }
        return null;
      }

      if (result.status === 404) {
        return null;
      }

      throw new Error(result.message);
    }
    return null;
  };

  const primaryText = await tryModel(primaryModel);
  if (primaryText !== null) {
    return primaryText;
  }

  // プライマリモデルが混雑または利用不可の場合、ListModelsから利用可能な他モデルを探索してフォールバック
  const availableModels = await listAvailableGeminiModels(apiKey);
  for (const fallbackModel of availableModels) {
    if (fallbackModel === primaryModel) continue;
    const text = await tryModel(fallbackModel);
    if (text !== null) {
      return text;
    }
  }

  if (hadTransientError) {
    throw new AiBusyError(
      '現在AIサーバーへのアクセスが集中しています。数秒おいてもう一度お試しください。'
    );
  }

  throw new Error(lastMessage);
}

async function callOpenAi(options: AiRequestOptions, apiKey: string): Promise<string> {
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: options.jsonMode ? 0.4 : 0.6,
      ...(options.jsonMode ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        { role: 'system', content: options.systemPrompt },
        { role: 'user', content: options.userPrompt },
      ],
    }),
  });

  const data = (await res.json()) as OpenAiResponse;
  if (!res.ok) {
    throw new Error(data.error?.message || `OpenAI API error (${res.status})`);
  }

  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new Error('OpenAI APIから有効な応答を取得できませんでした。');
  }
  return text;
}

export async function generateAiText(options: AiRequestOptions): Promise<string> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openAiKey = process.env.OPENAI_API_KEY?.trim();

  if (geminiKey) {
    try {
      return await callGemini(options, geminiKey);
    } catch (err) {
      if (openAiKey) {
        return callOpenAi(options, openAiKey);
      }
      throw err;
    }
  }

  if (openAiKey) {
    return callOpenAi(options, openAiKey);
  }

  throw new AiConfigError(
    'AI APIキーが設定されていません。.env.local に GEMINI_API_KEY（または OPENAI_API_KEY）を設定してください。'
  );
}

export async function generateAiJson<T>(options: AiRequestOptions): Promise<T> {
  const raw = await generateAiText({ ...options, jsonMode: true });
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}
