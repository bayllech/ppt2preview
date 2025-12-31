import { Router } from 'express'
import path from 'path'
import { fileURLToPath } from 'url'
import archiver from 'archiver'
import { getTaskStatus } from '../services/taskManager.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const router = Router()

function sanitizeFilename(name: string): string {
  return name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'ppt'
}

function stripExt(name: string): string {
  return name.replace(/\.[^.]+$/, '')
}

function nowStamp(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

// GET /download/zip?taskIds=a,b,c
router.get('/zip', async (req, res) => {
  const taskIdsParam = String(req.query.taskIds || '').trim()
  const taskIds = taskIdsParam
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)

  if (taskIds.length === 0) {
    return res.status(400).json({ error: '请提供taskIds参数（逗号分隔）' })
  }

  const statuses = await Promise.all(taskIds.map(async (id) => ({ id, status: await getTaskStatus(id) })))
  const missing = statuses.filter(s => !s.status).map(s => s.id)
  if (missing.length > 0) {
    return res.status(404).json({ error: '部分任务不存在', missing })
  }

  const notCompleted = statuses
    .filter(s => s.status && s.status.status !== 'completed')
    .map(s => ({ taskId: s.id, status: s.status!.status }))
  if (notCompleted.length > 0) {
    return res.status(409).json({ error: '部分任务未完成', notCompleted })
  }

  const outputDir = path.join(__dirname, '../../../output')
  const zipName = `ppt-previews-${nowStamp()}.zip`

  res.setHeader('Content-Type', 'application/zip')
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`)
  res.setHeader('Cache-Control', 'no-store')

  const archive = archiver('zip', { zlib: { level: 9 } })
  archive.on('error', (err: unknown) => {
    console.error('ZIP打包失败:', err)
    if (!res.headersSent) {
      res.status(500).json({ error: 'ZIP打包失败' })
    } else {
      res.end()
    }
  })

  archive.pipe(res)

  const manifest: Array<{
    taskId: string
    originalName?: string
    previewFile?: string
    totalCount?: number
    gridColumns?: number
  }> = []

  for (const { id, status } of statuses) {
    const result = status!.result || {}
    const originalName = typeof result.originalName === 'string' ? result.originalName : undefined
    const previewUrl = typeof result.previewUrl === 'string' ? result.previewUrl : ''
    const previewFile = previewUrl ? path.basename(previewUrl) : `${id}-preview.png`
    const pptBase = sanitizeFilename(stripExt(originalName || id))
    const zipEntryName = `${pptBase}.png`

    archive.file(path.join(outputDir, previewFile), { name: zipEntryName })
    manifest.push({
      taskId: id,
      originalName,
      previewFile: zipEntryName,
      totalCount: typeof result.totalCount === 'number' ? result.totalCount : undefined,
      gridColumns: typeof result.gridColumns === 'number' ? result.gridColumns : undefined,
    })
  }

  archive.append(JSON.stringify(manifest, null, 2), { name: 'manifest.json' })

  await archive.finalize()
})

export default router
