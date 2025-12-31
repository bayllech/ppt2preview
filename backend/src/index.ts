import express from 'express'
import cors from 'cors'
import path from 'path'
import { fileURLToPath } from 'url'
import uploadRoutes from './routes/upload.js'
import previewRoutes from './routes/preview.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
const PORT = process.env.PORT || 3001

// 中间件
app.use(cors())
app.use(express.json())
app.use(express.urlencoded({ extended: true }))

// 静态文件服务 - 提供上传和输出的文件
// 设置缓存控制，避免浏览器缓存旧图片
app.use('/uploads', express.static(path.join(__dirname, '../../uploads'), {
  maxAge: 0,
  etag: false
}))
app.use('/output', express.static(path.join(__dirname, '../../output'), {
  maxAge: 0,
  etag: false,
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'no-store')
  }
}))

// 路由
app.use('/upload', uploadRoutes)
app.use('/status', previewRoutes)

// 健康检查
app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'PPT预览图生成器服务运行正常' })
})

// 错误处理
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('错误:', err)
  res.status(500).json({ error: '服务器内部错误', message: err.message })
})

app.listen(PORT, () => {
  console.log(`🚀 服务器运行在 http://localhost:${PORT}`)
  console.log(`📁 上传目录: ${path.join(__dirname, '../../uploads')}`)
  console.log(`📁 输出目录: ${path.join(__dirname, '../../output')}`)
})
