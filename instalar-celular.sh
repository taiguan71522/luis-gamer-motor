#!/bin/bash
echo "🚀 Instalando Motor Luis Gamer FULL IA en Android (Termux)..."

# 1. Instalar herramientas del sistema
pkg update && pkg upgrade -y
pkg install nodejs python ffmpeg cloudflared git clang cmake make wget -y

# 2. Instalar yt-dlp
pip install -U yt-dlp

# 3. Descargar y compilar Whisper.cpp para Android
REPO_WHISPER="https://github.com""/ggerganov/whisper.cpp.git"
if [ ! -d "whisper.cpp" ]; then
    git clone "$REPO_WHISPER"
    cd whisper.cpp
    cmake -B build
    cmake --build build --config Release -j4
    cp build/bin/whisper-cli ../whisper-cli
    cd ..
fi

# 4. Descargar el modelo ggml-base.bin (el mismo que usas en tu PC)
URL_MODELO="https://huggingface.co""/ggerganov/whisper.cpp/resolve/main/ggml-base.bin"
if [ ! -f "ggml-base.bin" ]; then
    wget "$URL_MODELO"
fi

# 5. Instalar librerías de Node.js
npm install

echo "✅ ¡TODO LISTO! Para encender el motor escribe: node server.js"
