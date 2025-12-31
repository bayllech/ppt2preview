type TaskFn = () => Promise<void>

interface QueueOptions {
  concurrency: number
}

class TaskQueue {
  private readonly concurrency: number
  private running = 0
  private readonly queue: TaskFn[] = []

  constructor(options: QueueOptions) {
    this.concurrency = Math.max(1, options.concurrency)
  }

  enqueue(task: TaskFn): void {
    this.queue.push(task)
    this.pump()
  }

  private pump(): void {
    while (this.running < this.concurrency && this.queue.length > 0) {
      const task = this.queue.shift()
      if (!task) return
      this.running++
      task()
        .catch(() => {
          // 任务内部应自行更新状态，这里不做额外处理
        })
        .finally(() => {
          this.running--
          this.pump()
        })
    }
  }
}

// 默认并发为2：批量转换时吞吐更高；如机器性能一般可设为1
const TASK_CONCURRENCY = Number.parseInt(process.env.TASK_CONCURRENCY || '2', 10)
export const taskQueue = new TaskQueue({ concurrency: TASK_CONCURRENCY })
