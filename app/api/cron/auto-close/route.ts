import { runDueAutoCloses } from '@/lib/closing-auto'

export const maxDuration = 300

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  const authorization = request.headers.get('authorization')
  if (!secret || authorization !== `Bearer ${secret}`) {
    return new Response('Unauthorized', { status: 401 })
  }

  const closed = await runDueAutoCloses(null)
  return Response.json({ closed })
}
