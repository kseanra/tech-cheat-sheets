/**
 * Worker entry for www.kaden.co.nz when deployed as a Worker with static assets.
 * /api/* runs here; every other path is served from the static files, unchanged.
 */
import { handleApi, type Env } from './api';

export default {
  async fetch(request: Request, env: Env & { ASSETS: Fetcher }): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env & { ASSETS: Fetcher }>;
