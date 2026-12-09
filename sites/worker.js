/**
 * Verba's marketing site: a static landing page plus the privacy policy.
 * Everything is served from the assets bundle; the Worker only adds a
 * friendlier 404 and keeps HTML on a short cache so edits show up quickly.
 */
export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request);

    if (response.status === 404) {
      return new Response("Not found — try https://verba.freebuff.site/", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    return response;
  },
};
