const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json());

const dirSalidas = path.join(__dirname, 'salidas');
if (!fs.existsSync(dirSalidas)) fs.mkdirSync(dirSalidas);
app.use('/salidas', express.static(dirSalidas));

// Cargar cookies de YouTube desde variable de entorno YT_COOKIES en Render
const cookiesPath = '/tmp/cookies.txt';
let cookieFlag = '';
if (process.env.YT_COOKIES && process.env.YT_COOKIES.trim()) {
    fs.writeFileSync(cookiesPath, process.env.YT_COOKIES.trim());
    cookieFlag = `--cookies "${cookiesPath}"`;
    console.log('Cookies de YouTube cargadas correctamente.');
}

const upload = multer({
    dest: dirSalidas,
    limits: { fileSize: 500 * 1024 * 1024 } // Máx 500 MB por archivo subido
});

const YT_ARGS = `--no-playlist --js-runtimes node --extractor-args "youtube:player_client=tv,mweb,web" ${cookieFlag}`;


app.get('/', (req, res) => {
    res.send('Motor Luis Gamer Nube Seguro Activo 24/7');
});

// Limpieza automática cada 10 min: borra archivos con más de 20 min
setInterval(() => {
    fs.readdir(dirSalidas, (err, archivos) => {
        if (err) return;
        const ahora = Date.now();
        archivos.forEach(archivo => {
            const ruta = path.join(dirSalidas, archivo);
            fs.stat(ruta, (errStat, stats) => {
                if (!errStat && (ahora - stats.mtimeMs > 20 * 60 * 1000)) {
                    fs.unlink(ruta, () => {});
                }
            });
        });
    });
}, 10 * 60 * 1000);

// 1. DETECTOR DE MOMENTOS VIRALES (POR ENLACE)
app.post('/api/detectar-virales', (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: 'Falta el enlace del video' });

    const idScan = 'scan_' + Date.now();
    const audioTemp = path.join(dirSalidas, idScan + '.m4a');
    const cmdAudio = `yt-dlp ${YT_ARGS} -f "ba[ext=m4a]/ba" -o "${audioTemp}" "${url}"`;

    exec(cmdAudio, (err, stdout, stderr) => {
        if (err || !fs.existsSync(audioTemp)) {
            console.error('Error yt-dlp scan:', stderr);
            return res.status(500).json({ error: 'No se pudo analizar el audio de este enlace (si es un directo en curso, usa Renderizar Clips directo).' });
        }
        analizarPicosAudio(audioTemp, res);
    });
});

// 1B. DETECTOR DE MOMENTOS VIRALES (POR ARCHIVO SUBIDO DESDE PC/CELULAR)
app.post('/api/detectar-virales-archivo', upload.single('video'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo de video.' });
    analizarPicosAudio(req.file.path, res);
});

function analizarPicosAudio(rutaArchivo, res) {
    const cmdVol = `ffmpeg -i "${rutaArchivo}" -af "silencedetect=noise=-22dB:d=1.5" -f null -`;
    exec(cmdVol, (errVol, stdoutVol, stderrVol) => {
        if (fs.existsSync(rutaArchivo)) fs.unlinkSync(rutaArchivo);

        const lineas = (stderrVol || '').split('\n');
        const momentos = [];
        let ultimoFinSilencio = 5;

        for (const l of lineas) {
            const matchEnd = l.match(/silence_end:\s*([\d.]+)/);
            if (matchEnd) {
                const seg = Math.max(0, Math.floor(parseFloat(matchEnd[1])) - 3);
                if (seg - ultimoFinSilencio >= 25) {
                    momentos.push({ inicio: seg, fin: seg + 30, etiqueta: 'Pico viral' });
                    ultimoFinSilencio = seg;
                }
            }
            if (momentos.length >= 10) break;
        }

        if (momentos.length === 0) {
            for (let k = 0; k < 5; k++) {
                momentos.push({ inicio: k * 45, fin: (k * 45) + 30, etiqueta: 'Corte #' + (k + 1) });
            }
        }
        res.json({ ok: true, momentos });
    });
}

// 2. GENERADOR DE CLIPS POR ENLACE (YOUTUBE, DIRECTOS EN VIVO, TWITCH, KICK)
app.post('/api/generar-clip', (req, res) => {
    const { url, inicio, fin, formato, textoSubtitulo } = req.body;
    if (!url) return res.status(400).json({ error: 'Falta el enlace del video o directo' });

    const idArchivo = 'clip_' + Date.now();
    const tempVideo = path.join(dirSalidas, idArchivo + '_raw.mp4');
    const finalVideo = path.join(dirSalidas, idArchivo + '_final.mp4');

    const segInicio = Number(inicio) || 0;
    const duracion = Math.max(5, Math.min(90, (Number(fin) || 30) - segInicio));
    const baseUrl = `${req.protocol}://${req.get('host')}`;

    exec(`yt-dlp ${YT_ARGS} --print is_live "${url}"`, (errInfo, stdoutInfo) => {
        const esEnVivo = (stdoutInfo || '').trim().toLowerCase() === 'true';

        if (esEnVivo) {
            exec(`yt-dlp ${YT_ARGS} -f "best[protocol*=m3u8]/best" -g "${url}"`, (errUrl, streamUrl, stderrUrl) => {
                const realStream = (streamUrl || '').trim().split('\n')[0];
                if (errUrl || !realStream) {
                    console.error('Error live URL:', stderrUrl);
                    return res.status(500).json({ error: 'No se pudo obtener el flujo en vivo.' });
                }

                const cmdLiveClip = `ffmpeg -y -i "${realStream}" -t ${duracion} -c:v libx264 -preset ultrafast -crf 24 -c:a aac "${tempVideo}"`;
                exec(cmdLiveClip, (errLive) => {
                    if (errLive || !fs.existsSync(tempVideo)) return res.status(500).json({ error: 'Error capturando el directo en vivo.' });
                    renderizarFinal(tempVideo, finalVideo, formato, textoSubtitulo, idArchivo, baseUrl, res);
                }); });
        } else {       

            const cmdDescarga = `yt-dlp ${YT_ARGS} -f "bestvideo[ext=mp4][height<=1080]+bestaudio[ext=m4a]/best[ext=mp4]/best" --download-sections "*${segInicio}-${segInicio + duracion}" --force-keyframes-at-cuts -o "${tempVideo}" "${url}"`;
            exec(cmdDescarga, (err, stdout, stderr) => {
                if (!err && fs.existsSync(tempVideo)) {
                    return renderizarFinal(tempVideo, finalVideo, formato, textoSubtitulo, idArchivo, baseUrl, res);
                }
                exec(`yt-dlp ${YT_ARGS} -f "best[protocol*=m3u8]/best" -g "${url}"`, (errFallback, streamFallback) => {
                    const urlStream = (streamFallback || '').trim().split('\n')[0];
                    if (errFallback || !urlStream) {
                        console.error('Error yt-dlp clip:', stderr);
                        return res.status(500).json({ error: 'No se pudo descargar el fragmento del video.' });
                    }
                    const cmdStream = `ffmpeg -y -i "${urlStream}" -t ${duracion} -c:v libx264 -preset ultrafast -crf 24 -c:a aac "${tempVideo}"`;
                    exec(cmdStream, (errStream) => {
                        if (errStream || !fs.existsSync(tempVideo)) {
                            return res.status(500).json({ error: 'No se pudo capturar el flujo del video.' });
                        }
                        renderizarFinal(tempVideo, finalVideo, formato, textoSubtitulo, idArchivo, baseUrl, res);
                    });
                });
            });
        }

        }
    });
});

// 2B. GENERADOR DE CLIPS DESDE ARCHIVO SUBIDO (100% INFALIBLE EN LA NUBE)
app.post('/api/generar-clip-archivo', upload.single('video'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No se recibió el archivo de video.' });

    const { inicio, fin, formato, textoSubtitulo } = req.body;
    const idArchivo = 'clip_' + Date.now();
    const tempVideo = path.join(dirSalidas, idArchivo + '_cut.mp4');
    const finalVideo = path.join(dirSalidas, idArchivo + '_final.mp4');

    const segInicio = Number(inicio) || 0;
    const duracion = Math.max(5, Math.min(90, (Number(fin) || 30) - segInicio));
    const baseUrl = `${req.protocol}://${req.get('host')}`;

    const cmdCut = `ffmpeg -y -ss ${segInicio} -i "${req.file.path}" -t ${duracion} -c:v libx264 -preset ultrafast -crf 23 -c:a aac "${tempVideo}"`;
    exec(cmdCut, (errCut) => {
        if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        if (errCut || !fs.existsSync(tempVideo)) {
            return res.status(500).json({ error: 'Error al recortar el video subido.' });
        }
        renderizarFinal(tempVideo, finalVideo, formato, textoSubtitulo, idArchivo, baseUrl, res);
    });
});

function renderizarFinal(tempVideo, finalVideo, formato, textoSubtitulo, idArchivo, baseUrl, res) {
    const filtros = [];

    if (formato === '9:16') {
        filtros.push('split[original][copia];[copia]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,boxblur=15:8[fondo];[original]scale=720:-2[frente];[fondo][frente]overlay=(W-w)/2:(H-h)/2');
    } else if (formato === 'split') {
        filtros.push('split[cam][game];[cam]crop=iw*0.35:ih*0.35:0:0,scale=720:480:force_original_aspect_ratio=increase,crop=720:480[top];[game]scale=720:800:force_original_aspect_ratio=increase,crop=720:800[bot];[top][bot]vstack=inputs=2');
    }

    const textoLimpio = (textoSubtitulo || '').replace(/['":\\]/g, '').trim();
    if (textoLimpio) {
        filtros.push(`drawtext=text='${textoLimpio}':fontcolor=yellow:bordercolor=black:borderw=3:fontsize=34:x=(w-text_w)/2:y=h*0.12`);
    }

    const vfArg = filtros.length > 0 ? `-vf "${filtros.join(',')}"` : '';
    const cmdRender = `ffmpeg -y -i "${tempVideo}" ${vfArg} -c:v libx264 -preset ultrafast -crf 23 -c:a aac "${finalVideo}"`;

    exec(cmdRender, (errRender) => {
        if (fs.existsSync(tempVideo)) fs.unlinkSync(tempVideo);
        if (errRender || !fs.existsSync(finalVideo)) {
            return res.status(500).json({ error: 'Error al renderizar el video final.' });
        }
        res.json({
            ok: true,
            mp4Url: `${baseUrl}/salidas/${idArchivo}_final.mp4`
        });
    });
}

// Manejo de errores de subida (ej. archivo demasiado grande)
app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        return res.status(400).json({ error: 'El video excede el límite máximo de 500 MB.' });
    }
    res.status(500).json({ error: err.message || 'Error interno en el servidor.' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Motor Luis Gamer Nube Seguro listo en puerto ' + PORT));
