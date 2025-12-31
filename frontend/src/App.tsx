import { useState, useRef, useCallback } from 'react'
import './App.css'

interface SlidePreview {
  id: string
  url: string
  width: number
  height: number
}

interface ProcessingResult {
  previewUrl: string
  coverUrl: string
  slides: SlidePreview[]
  totalCount: number
  gridColumns?: number
}

type JobState = 'uploading' | 'processing' | 'completed' | 'error'

interface Job {
  id: string
  fileName: string
  state: JobState
  progress: number
  taskId?: string
  result?: ProcessingResult
  errorMessage?: string
}

const API_BASE = 'http://localhost:3001'

function createId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`
  }
}

function App() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [activeJobId, setActiveJobId] = useState<string | null>(null)
  const [globalErrorMessage, setGlobalErrorMessage] = useState<string>('')
  const [zipDownloading, setZipDownloading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragCounterRef = useRef(0)
  const progressTimersRef = useRef<Map<string, number>>(new Map())

  const activeJob = jobs.find(j => j.id === activeJobId) ?? jobs[0] ?? null
  const activeResult = activeJob?.result ?? null
  const completedJobs = jobs.filter(j => j.state === 'completed' && j.taskId)
  const hasRunningJobs = jobs.some(j => j.state === 'uploading' || j.state === 'processing')

  // 预览展示（前端布局）与“下载预览图”（后端合成大图）必须保持一致的列数，
  // 这里优先使用后端返回的 gridColumns，避免响应式断点导致下载与预览不一致。
  const gridColumns = activeResult ? (activeResult.gridColumns ?? (activeResult.totalCount >= 13 ? 4 : 3)) : 3
  const gridColumnsClass = gridColumns === 4 ? 'md:grid-cols-4' : 'md:grid-cols-3'

  const updateJob = useCallback((jobId: string, patch: Partial<Job>) => {
    setJobs(prev => prev.map(j => (j.id === jobId ? { ...j, ...patch } : j)))
  }, [])

  const stopProgressTimer = useCallback((jobId: string) => {
    const timers = progressTimersRef.current
    const timerId = timers.get(jobId)
    if (timerId) {
      clearInterval(timerId)
      timers.delete(jobId)
    }
  }, [])

  const startUploadProgress = useCallback((jobId: string) => {
    stopProgressTimer(jobId)
    updateJob(jobId, { progress: 0 })

    const timerId = window.setInterval(() => {
      setJobs(prev => prev.map(j => {
        if (j.id !== jobId) return j
        if (j.state !== 'uploading') return j
        const next = Math.min(90, j.progress + 10)
        return { ...j, progress: next }
      }))
    }, 200)

    progressTimersRef.current.set(jobId, timerId)
  }, [stopProgressTimer, updateJob])

  const pollResult = useCallback((jobId: string, taskId: string) => {
    const maxAttempts = 6 * 60 // 最长约6分钟（每秒一次）
    let attempts = 0

    const poll = async () => {
      try {
        const response = await fetch(`${API_BASE}/status/${taskId}`)
        const data = await response.json()

        if (data.status === 'completed') {
          updateJob(jobId, { progress: 100, state: 'completed', result: data.result })
          setActiveJobId(prev => prev ?? jobId)
          return
        }
        if (data.status === 'failed') {
          updateJob(jobId, { state: 'error', errorMessage: data.error || '处理失败' })
          setActiveJobId(prev => prev ?? jobId)
          return
        }

        if (attempts < maxAttempts) {
          attempts++
          window.setTimeout(poll, 1000)
          return
        }

        updateJob(jobId, { state: 'error', errorMessage: '处理超时' })
        setActiveJobId(prev => prev ?? jobId)
      } catch {
        updateJob(jobId, { state: 'error', errorMessage: '获取结果失败' })
        setActiveJobId(prev => prev ?? jobId)
      }
    }

    poll()
  }, [updateJob])

  const uploadSingle = useCallback(async (jobId: string, file: File) => {
    startUploadProgress(jobId)
    try {
      const formData = new FormData()
      formData.append('file', file)

      const response = await fetch(`${API_BASE}/upload`, { method: 'POST', body: formData })
      stopProgressTimer(jobId)

      if (!response.ok) throw new Error('上传失败')
      const data = await response.json()

      updateJob(jobId, { state: 'processing', progress: 95, taskId: data.taskId })
      pollResult(jobId, data.taskId)
    } catch {
      stopProgressTimer(jobId)
      updateJob(jobId, { state: 'error', progress: 0, errorMessage: '上传失败，请重试' })
      setActiveJobId(prev => prev ?? jobId)
    }
  }, [pollResult, startUploadProgress, stopProgressTimer, updateJob])

  const uploadBatch = useCallback(async (jobIds: string[], files: File[]) => {
    jobIds.forEach(startUploadProgress)
    try {
      const formData = new FormData()
      for (const f of files) formData.append('files', f)

      const response = await fetch(`${API_BASE}/upload/batch`, { method: 'POST', body: formData })
      jobIds.forEach(stopProgressTimer)

      if (!response.ok) throw new Error('上传失败')
      const data = await response.json()
      const tasks: Array<{ taskId: string; filename: string }> = data.tasks || []

      tasks.forEach((t, index) => {
        const jobId = jobIds[index]
        if (!jobId) return
        updateJob(jobId, { state: 'processing', progress: 95, taskId: t.taskId })
        pollResult(jobId, t.taskId)
      })
    } catch {
      jobIds.forEach((jobId) => {
        stopProgressTimer(jobId)
        updateJob(jobId, { state: 'error', progress: 0, errorMessage: '批量上传失败，请重试' })
      })
      setActiveJobId(prev => prev ?? jobIds[0] ?? null)
    }
  }, [pollResult, startUploadProgress, stopProgressTimer, updateJob])

  const handleFilesSelect = useCallback((files: File[]) => {
    if (files.length === 0) return
    const invalid = files.find(f => !f.name.endsWith('.pptx'))
    if (invalid) {
      setGlobalErrorMessage('请选择 .pptx 格式的文件')
      return
    }

    setGlobalErrorMessage('')

    const newJobs: Job[] = files.map((f) => ({
      id: createId(),
      fileName: f.name,
      state: 'uploading',
      progress: 0,
    }))

    setJobs(newJobs)
    setActiveJobId(newJobs[0]?.id ?? null)

    if (files.length === 1) {
      uploadSingle(newJobs[0].id, files[0])
      return
    }
    uploadBatch(newJobs.map(j => j.id), files)
  }, [uploadBatch, uploadSingle])

  // 处理拖拽事件
  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current++
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current--
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current = 0

    const droppedFiles = Array.from(e.dataTransfer.files || [])
    handleFilesSelect(droppedFiles)
  }

  // 下载预览图 - 直接打开图片URL在新标签页，然后用户可以右键保存
  const downloadPreview = (job: Job | null) => {
    if (job?.result?.previewUrl) {
      const url = `${API_BASE}${job.result.previewUrl}?t=${Date.now()}`
      window.open(url, '_blank')
    }
  }

  // 重置状态
  const reset = () => {
    for (const [, timerId] of progressTimersRef.current.entries()) {
      clearInterval(timerId)
    }
    progressTimersRef.current.clear()

    setJobs([])
    setActiveJobId(null)
    setGlobalErrorMessage('')
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const downloadZip = async () => {
    if (completedJobs.length === 0) return
    if (hasRunningJobs) {
      setGlobalErrorMessage('仍有任务在处理中，请等待全部完成后再打包下载')
      return
    }

    setGlobalErrorMessage('')
    setZipDownloading(true)
    try {
      const taskIds = completedJobs.map(j => j.taskId!).join(',')
      const url = `${API_BASE}/download/zip?taskIds=${encodeURIComponent(taskIds)}&t=${Date.now()}`

      // 触发浏览器下载（避免fetch拿blob导致大文件内存占用）
      const a = document.createElement('a')
      a.href = url
      a.download = ''
      document.body.appendChild(a)
      a.click()
      a.remove()
    } finally {
      // 给浏览器一点时间开始下载
      window.setTimeout(() => setZipDownloading(false), 800)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/30 to-indigo-50/50">
      {/* 背景装饰 */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-20 left-10 w-72 h-72 bg-blue-400/20 rounded-full blur-3xl animate-pulse-slow" />
        <div className="absolute bottom-20 right-10 w-96 h-96 bg-indigo-400/20 rounded-full blur-3xl animate-pulse-slow" style={{ animationDelay: '1s' }} />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-blue-300/10 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 container mx-auto px-4 py-12 max-w-6xl">
        {/* 标题区域 */}
        <header className="text-center mb-12">
          <div className="inline-flex items-center gap-3 mb-4">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/30">
              <svg className="w-7 h-7 text-white" fill="none" viewBox="0 0 24 24" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
              </svg>
            </div>
            <h1 className="text-4xl font-bold bg-gradient-to-r from-slate-800 via-blue-700 to-indigo-700 bg-clip-text text-transparent">
              PPT 预览图生成器
            </h1>
          </div>
          <p className="text-slate-500 text-lg">
            上传 PPT 文件，一键生成精美预览图
          </p>
        </header>

        {/* 主要内容区域 */}
        <main>
          {jobs.length === 0 && (
            <div className="glass-card rounded-3xl p-8 md:p-12">
              {/* 上传区域 */}
              <div
                className={`upload-zone ${dragCounterRef.current > 0 ? 'dragging' : ''} p-16 md:p-24 text-center`}
                onDragEnter={handleDragEnter}
                onDragLeave={handleDragLeave}
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pptx"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const selectedFiles = Array.from(e.target.files || [])
                    handleFilesSelect(selectedFiles)
                  }}
                />

                {/* 上传图标 */}
                <div className="relative w-24 h-24 mx-auto mb-8">
                  <div className="absolute inset-0 bg-gradient-to-br from-blue-400 to-indigo-500 rounded-2xl transform rotate-6 opacity-20" />
                  <div className="absolute inset-0 bg-gradient-to-br from-blue-400 to-indigo-500 rounded-2xl transform -rotate-3 opacity-40" />
                  <div className="relative w-full h-full bg-gradient-to-br from-blue-500 to-indigo-600 rounded-2xl flex items-center justify-center shadow-xl shadow-blue-500/30">
                    <svg className="w-12 h-12 text-white" fill="none" viewBox="0 0 24 24" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                    </svg>
                  </div>
                </div>

                <h3 className="text-2xl font-semibold text-slate-700 mb-3">
                  拖拽 PPT 文件到这里
                </h3>
                <p className="text-slate-400 mb-6">或</p>
                <button className="btn-primary inline-flex items-center gap-2 text-lg px-8 py-4">
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                  </svg>
                  选择文件
                </button>

                <p className="text-slate-400 text-sm mt-6">
                  支持单个或批量上传（.pptx），单文件最大 50MB
                </p>
                {globalErrorMessage && (
                  <p className="text-red-500 text-sm mt-3">{globalErrorMessage}</p>
                )}
              </div>

              {/* 功能说明 */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-12">
                <div className="text-center">
                  <div className="w-12 h-12 mx-auto mb-4 rounded-xl bg-blue-100 flex items-center justify-center">
                    <svg className="w-6 h-6 text-blue-600" fill="none" viewBox="0 0 24 24" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <h4 className="font-semibold text-slate-700 mb-1">自动提取</h4>
                  <p className="text-slate-400 text-sm">自动提取所有幻灯片</p>
                </div>
                <div className="text-center">
                  <div className="w-12 h-12 mx-auto mb-4 rounded-xl bg-indigo-100 flex items-center justify-center">
                    <svg className="w-6 h-6 text-indigo-600" fill="none" viewBox="0 0 24 24" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
                    </svg>
                  </div>
                  <h4 className="font-semibold text-slate-700 mb-1">智能布局</h4>
                  <p className="text-slate-400 text-sm">封面展示 + 网格预览</p>
                </div>
                <div className="text-center">
                  <div className="w-12 h-12 mx-auto mb-4 rounded-xl bg-blue-100 flex items-center justify-center">
                    <svg className="w-6 h-6 text-blue-600" fill="none" viewBox="0 0 24 24" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                    </svg>
                  </div>
                  <h4 className="font-semibold text-slate-700 mb-1">一键下载</h4>
                  <p className="text-slate-400 text-sm">高清预览图即时下载</p>
                </div>
              </div>
            </div>
          )}

          {jobs.length > 0 && (
            <div className="space-y-8">
              {/* 操作栏 */}
              <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-100 flex items-center justify-center">
                    <svg className="w-5 h-5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-700">批量转换任务</p>
                    <p className="text-slate-400 text-sm">
                      共 {jobs.length} 个文件，完成 {jobs.filter(j => j.state === 'completed').length} 个
                    </p>
                  </div>
                </div>

                <div className="flex gap-3">
                  <button
                    onClick={reset}
                    className="px-6 py-3 rounded-xl border border-slate-200 text-slate-600 font-medium hover:bg-slate-50 transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                    </svg>
                    新的转换
                  </button>
                  <button
                    onClick={downloadZip}
                    disabled={zipDownloading || completedJobs.length === 0 || hasRunningJobs}
                    className={`px-6 py-3 rounded-xl border font-medium transition-colors inline-flex items-center justify-center gap-2 ${
                      zipDownloading || completedJobs.length === 0 || hasRunningJobs
                        ? 'border-slate-200 text-slate-400 bg-slate-50 cursor-not-allowed'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 10v6m0 0l-3-3m3 3l3-3M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1" />
                    </svg>
                    {zipDownloading ? '正在打包...' : '批量打包下载ZIP'}
                  </button>
                  {activeJob?.state === 'completed' && (
                    <button
                      onClick={() => downloadPreview(activeJob)}
                      className="btn-primary inline-flex items-center justify-center gap-2"
                    >
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                      </svg>
                      下载当前预览图
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6">
                {/* 主要预览区域（优先占据首屏） */}
                <div className="order-1">
                  {activeResult ? (
                    <div className="glass-card rounded-3xl p-5 md:p-6">
                      <div className="flex items-center justify-between gap-3 mb-4">
                        <h3 className="text-lg font-semibold text-slate-700">预览图效果</h3>
                        <p className="text-sm text-slate-400 truncate">
                          {activeJob?.fileName}
                        </p>
                      </div>

                      {/* 封面大图 */}
                      <div className="rounded-2xl overflow-hidden shadow-xl mb-6 bg-white">
                        <img
                          src={`${API_BASE}${activeResult.coverUrl}`}
                          alt="封面"
                          className="w-full h-auto"
                        />
                      </div>

                      {/* 幻灯片网格 */}
                      <div className={`grid grid-cols-2 ${gridColumnsClass} gap-4`}>
                        {activeResult.slides.map((slide, index) => (
                          <div
                            key={slide.id}
                            className="preview-item rounded-xl overflow-hidden shadow-lg bg-white border border-slate-100"
                            style={{ animationDelay: `${index * 50}ms` }}
                          >
                            <img
                              src={`${API_BASE}${slide.url}`}
                              alt={`幻灯片 ${index + 1}`}
                              className="w-full aspect-video object-cover"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="glass-card rounded-3xl p-5 md:p-6">
                      <h3 className="text-lg font-semibold text-slate-700 mb-2">预览图效果</h3>
                      <p className="text-slate-400 text-sm">选择右侧任务查看预览</p>
                    </div>
                  )}
                </div>

                {/* 任务列表（紧凑侧栏） */}
                <div className="order-2 lg:order-2 lg:sticky lg:top-6">
                  <div className="glass-card rounded-3xl p-4">
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <h3 className="text-sm font-semibold text-slate-700">任务列表</h3>
                      <p className="text-xs text-slate-400">
                        {jobs.filter(j => j.state === 'completed').length}/{jobs.length}
                      </p>
                    </div>

                    <div className="space-y-2 max-h-[55vh] overflow-auto pr-1">
                      {jobs.map((job) => {
                        const isActive = job.id === activeJob?.id
                        const badgeClass =
                          job.state === 'completed'
                            ? 'bg-green-100 text-green-700'
                            : job.state === 'error'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-blue-100 text-blue-700'

                        const statusText =
                          job.state === 'uploading'
                            ? '上传'
                            : job.state === 'processing'
                              ? '处理'
                              : job.state === 'completed'
                                ? '完成'
                                : '失败'

                        return (
                          <button
                            key={job.id}
                            onClick={() => setActiveJobId(job.id)}
                            className={`w-full text-left rounded-2xl border px-3 py-2 transition-colors ${
                              isActive ? 'border-blue-300 bg-blue-50/40' : 'border-slate-200 bg-white/50 hover:bg-slate-50'
                            }`}
                            title={job.fileName}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-sm font-medium text-slate-700 truncate">{job.fileName}</p>
                              <span className={`shrink-0 text-[11px] px-2 py-0.5 rounded-full ${badgeClass}`}>{statusText}</span>
                            </div>

                            {job.errorMessage && (
                              <p className="text-xs text-red-600 mt-1 line-clamp-2">{job.errorMessage}</p>
                            )}

                            <div className="mt-2">
                              <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                  className="h-full progress-bar rounded-full transition-all duration-300"
                                  style={{ width: `${job.progress}%` }}
                                />
                              </div>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>

        {/* 页脚 */}
        <footer className="text-center mt-16 text-slate-400 text-sm">
          <p>PPT 预览图生成器 · 本地运行版本</p>
        </footer>
      </div>
    </div>
  )
}

export default App
