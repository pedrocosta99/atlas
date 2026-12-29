import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogle } from '@ai-sdk/google';
import type { LanguageModel } from 'ai';

type Provider = 'anthropic' | 'google';

/** Dólares por milhão de tokens. */
interface Price {
  input: number;
  output: number;
}

export interface ModelInfo {
  provider: Provider;
  /** O nome que o provedor usa. */
  name: string;
  label: string;
  price: Price;
  /** Pedidos longos podem custar mais, na entrada e na saída. */
  longPrompt?: { above: number; price: Price };
  /**
   * Falso quando o provedor pode usar o que recebe para melhorar os produtos dele.
   * Esses modelos servem para testes com textos em domínio público, nunca no app.
   */
  keepsTextPrivate: boolean;
}

// Preços conferidos em 2026-12-28. O Gemini aqui é o do nível gratuito.
export const MODELS = {
  'claude-haiku-5-5': {
    provider: 'anthropic',
    name: 'claude-haiku-5-5',
    label: 'Claude Haiku 5.5',
    price: { input: 0.1, output: 0.5 },
    longPrompt: { above: 100_000, price: { input: 0.5, output: 2.5 } },
    keepsTextPrivate: true,
  },
  'claude-sonnet-5-6': {
    provider: 'anthropic',
    name: 'claude-sonnet-5-6',
    label: 'Claude Sonnet 5.6',
    price: { input: 2, output: 10 },
    keepsTextPrivate: true,
  },
  'claude-opus-5-6': {
    provider: 'anthropic',
    name: 'claude-opus-5-6',
    label: 'Claude Opus 5.6',
    price: { input: 4, output: 20 },
    keepsTextPrivate: true,
  },
  'gemini-3.5-flash-lite-free': {
    provider: 'google',
    name: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    price: { input: 0, output: 0 },
    keepsTextPrivate: false,
  },
  'gemini-3.8-flash-free': {
    provider: 'google',
    name: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    price: { input: 0, output: 0 },
    keepsTextPrivate: false,
  },
} satisfies Record<string, ModelInfo>;

export type ModelId = keyof typeof MODELS;

export const isModelId = (id: string): id is ModelId =>
  Object.hasOwn(MODELS, id);

export const modelInfo = (id: ModelId): ModelInfo => MODELS[id];

/** Onde fica a chave de cada provedor. */
export const KEY_NAMES: Record<Provider, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  google: 'GOOGLE_GENERATIVE_AI_API_KEY',
};

export function connect(id: ModelId, apiKey: string): LanguageModel {
  const { provider, name } = modelInfo(id);
  return provider === 'anthropic'
    ? createAnthropic({ apiKey })(name)
    : createGoogle({ apiKey })(name);
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

/** Em milionésimos de dólar, arredondado para cima: a soma nunca esconde gasto. */
export function costInMicros(model: ModelInfo, usage: Usage): number {
  const { longPrompt } = model;
  const price =
    longPrompt && usage.inputTokens > longPrompt.above
      ? longPrompt.price
      : model.price;
  // Dólares por milhão de tokens é o mesmo que milionésimos de dólar por token.
  return Math.ceil(
    usage.inputTokens * price.input + usage.outputTokens * price.output,
  );
}
