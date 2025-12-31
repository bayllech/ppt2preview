import { useState, useRef, useCallback } from 'react'
import './App.css'

// 状态类型定义
type UploadState = 'idle' | 'uploading' | 'processing' | 'completed' | 'error'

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

function App() {
  const [state, setState] = useState<UploadState>('idle')
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<ProcessingResult | null>(null)
  const [errorMessage, setErrorMessage] = useState<string>('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragCounterRef = useRef(0)

  // 预览展示（前端布局）与“下载预览图”（后端合成大图）必须保持一致的列数，
  // 这里优先使用后端返回的 gridColumns，避免响应式断点导致下载与预览不一致。
  const gridColumns = result ? (result.gridColumns ?? (result.totalCount >= 13 ? 4 : 3)) : 3
  const gridColumnsClass = gridColumns === 4 ? 'md:grid-cols-4' : 'md:grid-cols-3'

  // 处理文件选择
  const handleFileSelect = useCallback((selectedFile: File) => {
    if (!selectedFile.name.endsWith('.pptx')) {
      setErrorMessage('请选择 .pptx 格式的文件')
      setState('error')
      return
    }
    setFile(selectedFile)
    setErrorMessage('')
    uploadFile(selectedFile)
  }, [])

  // 上传文件
  const uploadFile = async (file: File) => {
    setState('uploading')
    setProgress(0)

    const formData = new FormData()
    formData.append('file', file)

    try {
      // 模拟上传进度
      const progressInterval = setInterval(() => {
        setProgress(prev => {
          if (prev >= 90) {
            clearInterval(progressInterval)
            return 90
          }
          return prev + 10
        })
      }, 200)

      const response = await fetch('http://localhost:3001/upload', {
        method: 'POST',
        body: formData,
      })

      clearInterval(progressInterval)

      if (!response.ok) {
        throw new Error('上传失败')
      }

      const data = await response.json()
      setState('processing')
      setProgress(95)

      // 轮询处理结果
      pollResult(data.taskId)

    } catch (error) {
      setErrorMessage('上传失败，请重试')
      setState('error')
      setProgress(0)
    }
  }

  // 轮询处理结果
  const pollResult = async (taskId: string) => {
    const maxAttempts = 60
    let attempts = 0

    const poll = async () => {
      try {
        const response = await fetch(`http://localhost:3001/status/${taskId}`)
        const data = await response.json()

        if (data.status === 'completed') {
          setProgress(100)
          setResult(data.result)
          setState('completed')
        } else if (data.status === 'failed') {
          setErrorMessage(data.error || '处理失败')
          setState('error')
        } else if (attempts < maxAttempts) {
          attempts++
          setTimeout(poll, 1000)
        } else {
          setErrorMessage('处理超时')
          setState('error')
        }
      } catch (error) {
        setErrorMessage('获取结果失败')
        setState('error')
      }
    }

    poll()
  }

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

    const droppedFile = e.dataTransfer.files[0]
    if (droppedFile) {
      handleFileSelect(droppedFile)
    }
  }

  // 下载预览图 - 直接打开图片URL在新标签页，然后用户可以右键保存
  const downloadPreview = () => {
    if (result?.previewUrl) {
      // 添加时间戳确保获取最新图片
      const url = `http://localhost:3001${result.previewUrl}?t=${Date.now()}`
      window.open(url, '_blank')
    }
  }

  // 重置状态
  const reset = () => {
    setState('idle')
    setFile(null)
    setProgress(0)
    setResult(null)
    setErrorMessage('')
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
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
          {state === 'idle' && (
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
                  className="hidden"
                  onChange={(e) => {
                    const selectedFile = e.target.files?.[0]
                    if (selectedFile) handleFileSelect(selectedFile)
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
                  仅支持 .pptx 格式，最大 50MB
                </p>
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

          {/* 上传/处理中状态 */}
          {(state === 'uploading' || state === 'processing') && (
            <div className="glass-card rounded-3xl p-8 md:p-12 text-center">
              <div className="w-20 h-20 mx-auto mb-8 relative">
                <div className="absolute inset-0 rounded-full border-4 border-slate-200" />
                <div className="absolute inset-0 rounded-full border-4 border-transparent border-t-blue-500 spinner" />
              </div>

              <h3 className="text-2xl font-semibold text-slate-700 mb-3">
                {state === 'uploading' ? '正在上传...' : '正在生成预览图...'}
              </h3>

              <p className="text-slate-400 mb-8">
                {state === 'uploading' ? '请稍候，文件正在上传中' : '正在处理幻灯片，这可能需要几秒钟'}
              </p>

              {/* 进度条 */}
              <div className="max-w-md mx-auto">
                <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full progress-bar rounded-full transition-all duration-300"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <p className="text-slate-500 text-sm mt-3">{progress}%</p>
              </div>

              {file && (
                <p className="text-slate-400 text-sm mt-6">
                  文件: {file.name}
                </p>
              )}
            </div>
          )}

          {/* 错误状态 */}
          {state === 'error' && (
            <div className="glass-card rounded-3xl p-8 md:p-12 text-center">
              <div className="w-20 h-20 mx-auto mb-8 rounded-full bg-red-100 flex items-center justify-center">
                <svg className="w-10 h-10 text-red-500" fill="none" viewBox="0 0 24 24" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>

              <h3 className="text-2xl font-semibold text-slate-700 mb-3">
                出错了
              </h3>

              <p className="text-red-500 mb-8">{errorMessage}</p>

              <button onClick={reset} className="btn-primary inline-flex items-center gap-2">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                重新上传
              </button>
            </div>
          )}

          {/* 完成状态 */}
          {state === 'completed' && result && (
            <div className="space-y-8">
              {/* 操作栏 */}
              <div className="glass-card rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-green-100 flex items-center justify-center">
                    <svg className="w-5 h-5 text-green-600" fill="none" viewBox="0 0 24 24" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-700">生成成功！</p>
                    <p className="text-slate-400 text-sm">共 {result.totalCount} 张幻灯片</p>
                  </div>
                </div>

                <div className="flex gap-3">
                  <button
                    onClick={reset}
                    className="px-6 py-3 rounded-xl border border-slate-200 text-slate-600 font-medium hover:bg-slate-50 transition-colors inline-flex items-center gap-2"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                    </svg>
                    新的转换
                  </button>
                  <button
                    onClick={downloadPreview}
                    className="btn-primary inline-flex items-center gap-2"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                    </svg>
                    下载预览图
                  </button>
                </div>
              </div>

              {/* 预览区域 */}
              <div className="glass-card rounded-3xl p-6 md:p-8">
                <h3 className="text-xl font-semibold text-slate-700 mb-6">预览图效果</h3>

                {/* 封面大图 */}
                <div className="rounded-2xl overflow-hidden shadow-xl mb-8 bg-white">
                  <img
                    src={`http://localhost:3001${result.coverUrl}`}
                    alt="封面"
                    className="w-full h-auto"
                  />
                </div>

                {/* 幻灯片网格 */}
                <div className={`grid grid-cols-2 ${gridColumnsClass} gap-4`}>
                  {result.slides.map((slide, index) => (
                    <div
                      key={slide.id}
                      className="preview-item rounded-xl overflow-hidden shadow-lg bg-white border border-slate-100"
                      style={{ animationDelay: `${index * 50}ms` }}
                    >
                      <img
                        src={`http://localhost:3001${slide.url}`}
                        alt={`幻灯片 ${index + 1}`}
                        className="w-full aspect-video object-cover"
                      />
                    </div>
                  ))}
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
