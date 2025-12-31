#!/bin/bash

# PPT预览图生成器启动脚本

echo "🚀 启动 PPT 预览图生成器..."
echo ""

# 检查 LibreOffice 是否已安装
if ! command -v soffice &> /dev/null; then
    echo "⚠️  警告: 未检测到 LibreOffice"
    echo ""
    echo "请先安装 LibreOffice:"
    echo "  macOS:   brew install --cask libreoffice"
    echo "  Ubuntu:  sudo apt install libreoffice"
    echo "  Windows: 从 https://www.libreoffice.org/ 下载安装"
    echo ""
    read -p "是否继续启动? (y/N) " -n 1 -r
    echo ""
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        exit 1
    fi
fi

# 创建必要的目录
mkdir -p uploads output

# 启动后端服务
echo "📡 启动后端服务..."
cd backend
npm run dev &
BACKEND_PID=$!

# 等待后端启动
sleep 3

# 启动前端服务
echo "🎨 启动前端服务..."
cd ../frontend
npm run dev &
FRONTEND_PID=$!

echo ""
echo "✅ 服务已启动!"
echo "   前端: http://localhost:5173"
echo "   后端: http://localhost:3001"
echo ""
echo "按 Ctrl+C 停止所有服务"

# 捕获退出信号
trap "echo ''; echo '🛑 停止服务...'; kill $BACKEND_PID $FRONTEND_PID; exit" INT TERM

# 等待
wait
