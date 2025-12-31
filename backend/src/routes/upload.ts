import { Router } from 'express'
import multer from 'multer'
import path from 'path'
import { v4 as uuidv4 } from 'uuid'
import { fileURLToPath } from 'url'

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
    processPPT(taskId, req.file.path, req.file.originalname).catch(error => {
      console.error('处理PPT时出错:', error)
    })

  } catch (error: any) {
    console.error('上传错误:', error)
    res.status(500).json({ error: '上传失败', message: error.message })
  }
})

export default router
