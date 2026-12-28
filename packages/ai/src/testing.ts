import { MockLanguageModelV4 } from 'ai/test';

import type { Answer } from './book-map.ts';

/** Um modelo de mentira, que devolve a resposta combinada sem rede nem custo. */
export function fakeModel(
  reply: Answer | string | Error,
  { inputTokens = 1000, outputTokens = 500, wait = Promise.resolve() } = {},
): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doGenerate: async () => {
      await wait;
      if (reply instanceof Error) throw reply;
      return {
        content: [
          {
            type: 'text' as const,
            text: typeof reply === 'string' ? reply : JSON.stringify(reply),
          },
        ],
        finishReason: { unified: 'stop' as const, raw: undefined },
        usage: {
          inputTokens: {
            total: inputTokens,
            noCache: inputTokens,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: {
            total: outputTokens,
            text: outputTokens,
            reasoning: undefined,
          },
        },
        warnings: [],
      };
    },
  });
}
