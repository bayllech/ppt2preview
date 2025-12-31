import { Router } from 'express'
import multer from 'multer'
import path from 'path'
import { v4 as uuidv4 } from 'uuid'
import { fileURLToPath } from 'url'
import { taskQueue } from '../services/taskQueue.js'
import { setTaskStatus } from '../services/taskManager.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const router = Router()

// 配置multer用于文件上传
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, '../../../uploads')
    cb(null, uploadDir)
  },
  filename: (req, file, cb) => {
    const uniqueName = `${uuidv4()}-${file.originalname}`
    cb(null, uniqueName)
  }
})

// 支持的PPTX MIME类型
const PPTX_MIMES = [
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-powerpoint',
  'application/octet-stream'
]

const fileFilter = (req: any, file: any, cb: any) => {
  const ext = path.extname(file.originalname).toLowerCase()
  // 检查文件扩展名或MIME类型
  if (ext === '.pptx' || PPTX_MIMES.includes(file.mimetype)) {
    cb(null, true)
  } else {
    cb(new Error('只支持.pptx格式的文件'), false)
  }
}

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB
})

// 处理文件上传
router.post('/', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: '没有上传文件' })
    }

    // 生成任务ID
    const taskId = uuidv4()

    // 返回任务ID
    res.json({
      success: true,
      taskId,
      message: '文件上传成功，正在处理'
    })

    // 异步处理PPT转换（不阻塞响应）
    const { processPPT } = await import('../services/pptProcessor.js')
    taskQueue.enqueue(async () => {
      await setTaskStatus(taskId, { status: 'processing', result: { originalName: req.file!.originalname } })
      await processPPT(taskId, req.file!.path, req.file!.originalname)
    })

  } catch (error: any) {
    console.error('上传错误:', error)
    res.status(500).json({ error: '上传失败', message: error.message })
  }
})

// 批量上传（一次提交多个PPTX，返回多个任务ID）
router.post('/batch', upload.array('files'), async (req, res) => {
  try {
    const files = req.files as Express.Multer.File[] | undefined
    if (!files || files.length === 0) {
      return res.status(400).json({ error: '没有上传文件' })
    }

    const tasks = files.map((f) => ({
      taskId: uuidv4(),
      originalName: f.originalname,
      path: f.path,
    }))

    res.json({
      success: true,
      tasks: tasks.map(t => ({ taskId: t.taskId, filename: t.originalName })),
      message: `文件上传成功，已加入队列（共${tasks.length}个任务）`,
    })

    const { processPPT } = await import('../services/pptProcessor.js')
    for (const t of tasks) {
      taskQueue.enqueue(async () => {
        await setTaskStatus(t.taskId, { status: 'processing', result: { originalName: t.originalName } })
        await processPPT(t.taskId, t.path, t.originalName)
      })
    }
  } catch (error: any) {
    console.error('批量上传错误:', error)
    res.status(500).json({ error: '上传失败', message: error.message })
  }
})

export default router
