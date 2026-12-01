export async function onRequestError(
  err: { digest?: string; message?: string },
  request: { path: string },
  context: { routePath?: string; routeType?: string },
) {
  console.error('[onRequestError]', {
    digest: err?.digest,
    message: err?.message,
    path: request.path,
    routePath: context.routePath,
    routeType: context.routeType,
  })
}
