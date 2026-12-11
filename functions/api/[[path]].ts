/**
 * Pages Functions entry, used only if the site is deployed as a Cloudflare Pages project.
 * Pages routes /api/* here and serves everything else from the static files.
 */
import { handleApi, type Env } from '../../worker/api';

export const onRequest: PagesFunction<Env> = (context) => handleApi(context.request, context.env);
