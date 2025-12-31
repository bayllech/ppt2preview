import { exec } from 'child_process'
import { promisify } from 'util'
import path from 'path'
import fs from 'fs/promises'
import sharp from 'sharp'
import { setTaskStatus } from './taskManager.js'
import { fileURLToPath, pathToFileURL } from 'url'

const execAsync = promisify(exec)
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// LibreOffice路径配置
const LIBREOFFICE_PATHS = [
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',  // macOS
  'soffice',  // Linux (系统PATH中)
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe',  // Windows
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',  // Windows x86
]

let libreOfficePath = ''

// 查找LibreOffice可执行文件
async function findLibreOffice(): Promise<string> {
  for (const p of LIBREOFFICE_PATHS) {
    try {
      await execAsync(`test -x "${p}" || which "${p}"`)
      return p
    } catch {
      continue
    }
  }

  // 尝试通过which/where命令查找
  try {
    const { stdout } = await execAsync('which soffice || where soffice')
    if (stdout.trim()) {
      return stdout.trim()
    }
  } catch {
    // 忽略错误
  }

  throw new Error('未找到LibreOffice，请安装LibreOffice')
}

// 初始化LibreOffice路径
let initialized = false
async function initLibreOffice() {
  if (initialized) return
  try {
    libreOfficePath = await findLibreOffice()
    console.log(`✅ 找到LibreOffice: ${libreOfficePath}`)
    initialized = true
  } catch (error) {
    console.error('❌ LibreOffice未找到，请安装LibreOffice')
    console.error('macOS: brew install --cask libreoffice')
    console.error('Ubuntu: sudo apt install libreoffice')
    console.error('Windows: 从 https://www.libreoffice.org/ 下载安装')
    throw error
  }
}

// PPT转图片
async function convertPPTToImages(
  pptPath: string,
  outputDir: string,
  taskId: string
): Promise<string[]> {
  await initLibreOffice()

  // 并发批量处理时必须隔离临时目录，否则会出现不同任务互相覆盖/清理导致图片损坏
  const tempDir = path.join(outputDir, 'temp', taskId)
  await fs.mkdir(tempDir, { recursive: true })

  // LibreOffice 并发时会共享用户配置目录，容易互相锁死/写失败；为每个任务隔离 UserInstallation
  const userProfileDir = path.join(tempDir, 'lo-profile')
  await fs.mkdir(userProfileDir, { recursive: true })
  const userProfileUrl = pathToFileURL(userProfileDir).href

  // 步骤1: PPT转PDF
  const pdfCommand =
    `"${libreOfficePath}" --headless --nologo --nofirststartwizard --norestore ` +
    `-env:UserInstallation=${userProfileUrl} ` +
    `--convert-to pdf --outdir "${tempDir}" "${pptPath}"`
  try {
    await execAsync(pdfCommand)
  } catch (error: any) {
    console.error('LibreOffice PDF转换错误:', error?.stderr || error)
    throw new Error('PPT转PDF失败')
  }

  // 查找生成的PDF文件
  const pdfFiles = (await fs.readdir(tempDir)).filter(f => f.endsWith('.pdf'))
  if (pdfFiles.length === 0) {
    throw new Error('未生成PDF文件')
  }
  const actualPdfPath = path.join(tempDir, pdfFiles[0])

  // 步骤2: PDF转PNG（使用pdftoppm，支持所有页面）
  // -png: 输出PNG格式
  // -r 150: 分辨率150 DPI
  const pngPrefix = path.join(tempDir, 'slide')
  const pdftoppmCommand = `pdftoppm -png -r 150 "${actualPdfPath}" "${pngPrefix}"`
  try {
    await execAsync(pdftoppmCommand)
  } catch (error: any) {
    console.error('pdftoppm转换错误:', error)
    throw new Error('PDF转PNG失败，请安装poppler: brew install poppler')
  }

  // 读取生成的图片（pdftoppm生成的文件格式为: slide-01.png, slide-02.png...）
  const files = await fs.readdir(tempDir)
  const pngFiles = files
    .filter(f => f.startsWith('slide-') && f.endsWith('.png'))
    .sort((a, b) => {
      // 提取数字排序
      const numA = parseInt(a.match(/slide-(\d+)\.png/)?.[1] || '0')
      const numB = parseInt(b.match(/slide-(\d+)\.png/)?.[1] || '0')
      return numA - numB
    })

  return pngFiles.map(f => path.join(tempDir, f))
}

// 创建预览大图
async function createPreviewImage(
  slidePaths: string[],
  outputDir: string,
  taskId: string
): Promise<{ previewUrl: string; coverUrl: string; slides: any[]; gridColumns: number }> {
  const slides: any[] = []

  // 计算布局
  // 封面图占据2行3列的位置（6个小图的区域）
  // 其余幻灯片从第3行开始排列

  // 根据页数自动选择3列/4列：页数越多，用4列能显著降低整体高度
  const GRID_COLUMNS = slidePaths.length >= 13 ? 4 : 3
  const THUMBNAIL_WIDTH = 400
  const THUMBNAIL_HEIGHT = 225  // 16:9比例
  const PADDING = 20

  // 封面图尺寸：宽度与网格对齐，高度按第一页实际比例计算，避免裁切导致“显示不完整”
  const COVER_WIDTH = THUMBNAIL_WIDTH * GRID_COLUMNS + PADDING * (GRID_COLUMNS - 1)
  let COVER_HEIGHT = THUMBNAIL_HEIGHT * 2 + PADDING
  if (slidePaths.length > 0) {
    const meta = await sharp(slidePaths[0]).metadata()
    if (meta.width && meta.height && meta.width > 0) {
      COVER_HEIGHT = Math.round(COVER_WIDTH * (meta.height / meta.width))
    }
  }

  // 其余幻灯片数量（去掉封面）
  const remainingSlides = slidePaths.length - 1
  const gridRows = Math.ceil(remainingSlides / GRID_COLUMNS)

  // 计算总尺寸
  const gridWidth = THUMBNAIL_WIDTH * GRID_COLUMNS + PADDING * (GRID_COLUMNS + 1)
  const gridHeight = COVER_HEIGHT + PADDING + gridRows * (THUMBNAIL_HEIGHT + PADDING) + PADDING

  // 创建画布
  const canvas = sharp({
    create: {
      width: gridWidth,
      height: gridHeight,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 }
    }
  })

  // 准备合成操作
  const composites: sharp.OverlayOptions[] = []

  // 添加封面图（占据2行3列的位置）
  if (slidePaths.length > 0) {
    const coverPath = slidePaths[0]
    const coverResized = await sharp(coverPath)
      .resize(COVER_WIDTH, COVER_HEIGHT, {
        fit: 'contain',
        background: { r: 255, g: 255, b: 255, alpha: 1 }
      })
      .toBuffer()

    composites.push({
      input: coverResized,
      left: PADDING,
      top: PADDING
    })

    // 保存封面图
    const coverOutputPath = path.join(outputDir, `${taskId}-cover.png`)
    // 保持原始比例，避免因强制16:9导致封面裁切
    await sharp(coverPath).resize({ width: 1200 }).toFile(coverOutputPath)

    slides.push({
      id: 'cover',
      url: `/output/${path.basename(coverOutputPath)}`,
      width: 1200,
      height: 675
    })
  }

  // 添加缩略图网格（从封面图下方开始）
  const gridStartY = PADDING + COVER_HEIGHT + PADDING

  for (let i = 1; i < slidePaths.length; i++) {
    const index = i - 1  // 去掉封面后的索引
    const row = Math.floor(index / GRID_COLUMNS)
    const col = index % GRID_COLUMNS

    const x = PADDING + col * (THUMBNAIL_WIDTH + PADDING)
    const y = gridStartY + row * (THUMBNAIL_HEIGHT + PADDING)

    const thumbnail = await sharp(slidePaths[i])
      .resize(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT, { fit: 'cover' })
      .toBuffer()

    composites.push({
      input: thumbnail,
      left: x,
      top: y
    })

    // 保存单独的缩略图
    const thumbOutputPath = path.join(outputDir, `${taskId}-slide-${i}.png`)
    await sharp(slidePaths[i]).resize(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT, { fit: 'cover' }).toFile(thumbOutputPath)

    slides.push({
      id: `slide-${i}`,
      url: `/output/${path.basename(thumbOutputPath)}`,
      width: THUMBNAIL_WIDTH,
      height: THUMBNAIL_HEIGHT
    })
  }

  // 合成最终图片
  const previewPath = path.join(outputDir, `${taskId}-preview.png`)
  await canvas.composite(composites).toFile(previewPath)

  return {
    previewUrl: `/output/${path.basename(previewPath)}`,
    coverUrl: slides[0]?.url || '',
    slides,
    gridColumns: GRID_COLUMNS
  }
}

// 处理PPT主函数
export async function processPPT(
  taskId: string,
  pptPath: string,
  originalName: string
): Promise<void> {
  try {
    const outputDir = path.join(__dirname, '../../../output')
    await fs.mkdir(outputDir, { recursive: true })

    // 转换PPT为图片
    const slidePaths = await convertPPTToImages(pptPath, outputDir, taskId)

    if (slidePaths.length === 0) {
      throw new Error('未能提取任何幻灯片')
    }

    // 创建预览图
    const result = await createPreviewImage(slidePaths, outputDir, taskId)

    // 更新任务状态
    await setTaskStatus(taskId, {
      status: 'completed',
      result: {
        ...result,
        totalCount: slidePaths.length,
        originalName
      }
    })

    console.log(`✅ 任务 ${taskId} 完成，共 ${slidePaths.length} 张幻灯片`)

    // 清理临时文件
    const tempDir = path.join(outputDir, 'temp', taskId)
    try {
      await fs.rm(tempDir, { recursive: true, force: true })
    } catch {
      // 忽略清理错误
    }

    // 清理上传的PPT文件
    try {
      await fs.unlink(pptPath)
    } catch {
      // 忽略清理错误
    }

  } catch (error: any) {
    console.error(`❌ 任务 ${taskId} 失败:`, error)
    await setTaskStatus(taskId, {
      status: 'failed',
      error: error.message
    })
  }
}
