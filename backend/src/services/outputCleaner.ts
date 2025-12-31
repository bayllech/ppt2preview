import fs from 'fs/promises'
import path from 'path'

interface OutputCleanerOptions {
  outputDir: string
  uploadsDir: string
  clearOnStart: boolean
  ttlMs: number
  intervalMs: number
}

async function safeRm(targetPath: string): Promise<void> {
  try {
    await fs.rm(targetPath, { recursive: true, force: true })
  } catch {
    // 忽略清理错误，避免影响主流程
  }
}

async function cleanDirByTTL(dir: string, ttlMs: number): Promise<void> {
  const now = Date.now()
  let entries: Array<import('fs').Dirent> = []

  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }

  await Promise.all(entries.map(async (entry) => {
    const fullPath = path.join(dir, entry.name)
    try {
      const stat = await fs.stat(fullPath)
      if (now - stat.mtimeMs <= ttlMs) return

      if (entry.isDirectory()) {
        await safeRm(fullPath)
      } else {
        await fs.unlink(fullPath)
      }
    } catch {
      // 忽略单个文件错误
    }
  }))
}

async function clearDir(dir: string): Promise<void> {
  let entries: Array<import('fs').Dirent> = []
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  await Promise.all(entries.map(async (entry) => safeRm(path.join(dir, entry.name))))
}

export function startOutputCleaner(options: OutputCleanerOptions): void {
  const { outputDir, uploadsDir, clearOnStart, ttlMs, intervalMs } = options

  const runOnce = async () => {
    // output 里会有 temp 目录（异常退出时可能残留），统一按TTL清理
    await cleanDirByTTL(outputDir, ttlMs)
    await cleanDirByTTL(uploadsDir, ttlMs)
  }

  ;(async () => {
    if (clearOnStart) {
      await clearDir(outputDir)
      await clearDir(uploadsDir)
    }
    await runOnce()
  })().catch(() => {
    // 忽略启动期清理错误
  })

  setInterval(() => {
    runOnce().catch(() => {
      // 忽略定时清理错误
    })
  }, intervalMs)
}

