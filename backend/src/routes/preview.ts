import { Router } from 'express'
import { getTaskStatus } from '../services/taskManager.js'

const router = Router()

// 获取任务状态
router.get('/:taskId', async (req, res) => {
  const { taskId } = req.params
  const status = await getTaskStatus(taskId)

  if (!status) {
    return res.status(404).json({ error: '任务不存在' })
  }

  res.json(status)
})

export default router
