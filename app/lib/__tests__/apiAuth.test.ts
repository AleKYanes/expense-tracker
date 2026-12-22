import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  getServerClient: vi.fn(),
  uploadToS3: vi.fn(async () => ({ bucket: 'b', key: 'k' })),
  deleteUploadFromS3: vi.fn(),
  startExpenseAnalysisFromS3: vi.fn(async () => 'job-1'),
  getExpenseAnalysisResult: vi.fn(async () => ({ status: 'IN_PROGRESS' })),
}))

vi.mock('@/app/lib/supabase/server', () => ({ getServerClient: mocks.getServerClient }))
vi.mock('@/app/lib/awsS3', () => ({ uploadToS3: mocks.uploadToS3, deleteUploadFromS3: mocks.deleteUploadFromS3 }))
vi.mock('@/app/lib/textractAsync', () => ({
  startExpenseAnalysisFromS3: mocks.startExpenseAnalysisFromS3,
  getExpenseAnalysisResult: mocks.getExpenseAnalysisResult,
}))

import { POST as scanStart } from '@/app/api/scan/start/route'
import { GET as scanStatus } from '@/app/api/scan/status/route'
import { POST as scanSync } from '@/app/api/test-textract/route'
import { GET as exportCsv } from '@/app/api/export/csv/route'
import { GET as exportJson } from '@/app/api/export/json/route'
import { GET as exportXlsx } from '@/app/api/export/xlsx/route'

const from = vi.fn()
const session = (user: { id: string } | null) =>
  mocks.getServerClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user }, error: null }) }, from })

const get = (path: string) => new NextRequest(`http://localhost${path}`)
function upload(path: string) {
  const body = new FormData()
  body.append('file', new File(['x'], 'receipt.png', { type: 'image/png' }))
  return new NextRequest(`http://localhost${path}`, { method: 'POST', body })
}

const routes: [string, () => Promise<Response>][] = [
  ['scan/start', () => scanStart(upload('/api/scan/start'))],
  ['scan/status', () => scanStatus(get('/api/scan/status?jobId=j&key=k'))],
  ['test-textract', () => scanSync(upload('/api/test-textract'))],
  ['export/csv', () => exportCsv(get('/api/export/csv'))],
  ['export/json', () => exportJson(get('/api/export/json'))],
  ['export/xlsx', () => exportXlsx()],
]

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('AWS_S3_BUCKET', 'b')
})

describe('API routes need a signed-in user', () => {
  it.each(routes)('%s returns 401 before doing any work', async (_name, call) => {
    session(null)
    const res = await call()
    expect(res.status).toBe(401)
    expect((await res.json()).code).toBe('Unauthorized')
    expect(mocks.uploadToS3).not.toHaveBeenCalled()
    expect(mocks.startExpenseAnalysisFromS3).not.toHaveBeenCalled()
    expect(mocks.getExpenseAnalysisResult).not.toHaveBeenCalled()
    expect(mocks.deleteUploadFromS3).not.toHaveBeenCalled()
    expect(from).not.toHaveBeenCalled()
  })

  it.each(routes)('%s refuses when the session cannot be checked', async (_name, call) => {
    mocks.getServerClient.mockRejectedValue(new Error('not configured'))
    expect((await call()).status).toBe(401)
  })

  it('tells the uploader that polling failed, so it stops', async () => {
    session(null)
    const res = await scanStatus(get('/api/scan/status?jobId=j'))
    expect((await res.json()).status).toBe('FAILED')
  })

  it('still scans when signed in', async () => {
    session({ id: 'u' })
    const start = await scanStart(upload('/api/scan/start'))
    expect(await start.json()).toMatchObject({ jobId: 'job-1' })
    const status = await scanStatus(get('/api/scan/status?jobId=job-1'))
    expect(await status.json()).toEqual({ status: 'IN_PROGRESS' })
  })
})
