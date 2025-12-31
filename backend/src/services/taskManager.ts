import fs from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

interface TaskStatus {
  status: 'processing' | 'completed' | 'failed'
  result?: any
  error?: string
}

const TASKS_FILE = path.join(__dirname, '../../../tasks.json')
const memoryTasks = new Map<string, TaskStatus>()
let loadTasksPromise: Promise<void> | null = null

// 从文件加载任务
async function loadTasks(): Promise<void> {
  try {
    const data = await fs.readFile(TASKS_FILE, 'utf-8')
    const tasks = JSON.parse(data)
    for (const [id, status] of Object.entries(tasks)) {
      memoryTasks.set(id, status as TaskStatus)
    }
  } catch {
    // 文件不存在或读取失败，忽略
  }
}

// 确保任务已加载
async function ensureLoaded(): Promise<void> {
  if (!loadTasksPromise) {
    loadTasksPromise = loadTasks()
  }
  await loadTasksPromise
}

// 保存任务到文件
async function saveTasks(): Promise<void> {
  const tasks: Record<string, TaskStatus> = {}
  for (const [id, status] of memoryTasks.entries()) {
    tasks[id] = status
  }
  await fs.writeFile(TASKS_FILE, JSON.stringify(tasks, null, 2))
}

export async function setTaskStatus(taskId: string, status: TaskStatus): Promise<void> {
  await ensureLoaded()
  memoryTasks.set(taskId, status)
  await saveTasks()
}

export async function getTaskStatus(taskId: string): Promise<TaskStatus | undefined> {
  await ensureLoaded()
  return memoryTasks.get(taskId)
}

export async function deleteTask(taskId: string): Promise<void> {
  await ensureLoaded()
  memoryTasks.delete(taskId)
  await saveTasks()
}

// 定期清理旧任务（防止内存和文件膨胀）
setInterval(async () => {
  await ensureLoaded()
  for (const [taskId, status] of memoryTasks.entries()) {
    // 删除已完成超过10分钟的任务
    if (status.status !== 'processing') {
      memoryTasks.delete(taskId)
    }
  }
  await saveTasks()
}, 10 * 60 * 1000) // 每10分钟清理一次
