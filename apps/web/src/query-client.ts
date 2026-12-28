import {
  MutationCache,
  QueryCache,
  QueryClient,
  type QueryClientConfig,
} from '@tanstack/react-query';

import { ApiError } from './api.ts';

export function createQueryClient(config: QueryClientConfig = {}) {
  // Se o login venceu ou o convite acabou, confere a sessão, e a tela muda sozinha.
  const onError = (error: Error) => {
    if (error instanceof ApiError && [401, 403].includes(error.status)) {
      void client.invalidateQueries({ queryKey: ['session'] });
    }
  };
  const client = new QueryClient({
    ...config,
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
  });
  return client;
}
