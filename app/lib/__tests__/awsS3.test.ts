import { beforeEach, describe, expect, it, vi } from 'vitest'

const { send } = vi.hoisted(() => ({ send: vi.fn() }))

vi.mock('@aws-sdk/client-s3', () => {
  class Command {
    constructor(readonly input: Record<string, unknown>) {}
  }
  return {
    S3Client: class { send = send },
    PutObjectCommand: class extends Command {},
    DeleteObjectCommand: class extends Command {},
  }
})

import { deleteUploadFromS3, uploadToS3 } from '@/app/lib/awsS3'

beforeEach(() => {
  send.mockReset()
  for (const name of ['AWS_REGION', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']) vi.stubEnv(name, 'x')
  vi.stubEnv('AWS_S3_BUCKET', 'own-bucket')
})

describe('deleteUploadFromS3', () => {
  it.each(['receipt.pdf', 'účtenka č. 5 (kopie).pdf', '../../x.pdf', ''])('deletes an upload named %j from the own bucket', async (fileName) => {
    const { key } = await uploadToS3({ bytes: new Uint8Array(1), contentType: 'application/pdf', fileName })
    send.mockClear()
    await deleteUploadFromS3(key)
    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0][0].input).toEqual({ Bucket: 'own-bucket', Key: key })
  })

  it.each(['', 'uploads/', 'backup.sql', 'other/1-a-x.pdf', 'uploads/../backup.sql', 'uploads/1-a-x/../../y', 'uploads/1-a-x.pdf\n', 'x/uploads/1-a-x.pdf'])(
    'refuses %j', async (key) => {
      await deleteUploadFromS3(key)
      expect(send).not.toHaveBeenCalled()
    })

  it('refuses when no bucket is configured', async () => {
    vi.stubEnv('AWS_S3_BUCKET', '')
    await deleteUploadFromS3('uploads/1-a-x.pdf')
    expect(send).not.toHaveBeenCalled()
  })
})
