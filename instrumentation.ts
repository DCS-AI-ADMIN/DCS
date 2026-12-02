export async function onRequestError(
  err: { digest?: string; message?: string },
  request: { path: string },
  context: { routePath?: string; routeType?: string },
) {
  const payload = {
    digest: err?.digest,
    message: err?.message,
    path: request.path,
    routePath: context.routePath,
    routeType: context.routeType,
  }
  console.error('[onRequestError]', payload)

  // Optional: set SENTRY_DSN (or similar) in env to ship digests beyond Vercel logs.
  const hook = process.env.ERROR_WEBHOOK_URL
  if (hook) {
    try {
      await fetch(hook, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source: 'dcs-onRequestError', ...payload }),
      })
    } catch (sendErr) {
      console.error('[onRequestError] webhook failed', sendErr)
    }
  }
}
