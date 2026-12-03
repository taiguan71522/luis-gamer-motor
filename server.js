const express = require('express');
const cors = require('cors');
const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(cors());
app.use(express.json());

const dirSalidas = path.join(__dirname, 'salidas');
if (!fs.existsSync(dirSalidas)) fs.mkdirSync(dirSalidas);
app.use('/salidas', express.static(dirSalidas));

app.get('/', (req, res) => {
    res.send('Motor Luis Gamer Nube Activo 24/7');
});

// Limpieza automática cada 10 min: borra clips viejos para no llenar el espacio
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

// 1. DETECTOR AUTOMÁTICO DE MOMENTOS VIRALES
app.post('/api/detectar-virales', (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: 'Falta el enlace del video' });

    const idScan = 'scan_' + Date.now();
    const audioTemp = path.join(dirSalidas, idScan + '.m4a');
    const cmdAudio = `yt-dlp --no-playlist --js-runtimes node -f "ba[ext=m4a]/ba" -o "${audioTemp}" "${url}"`;

    exec(cmdAudio, (err) => {
        if (err || !fs.existsSync(audioTemp)) {
            return res.status(500).json({ error: 'No se pudo analizar el audio (solo funciona en videos terminados).' });
        }

        const cmdVol = `ffmpeg -i "${audioTemp}" -af "silencedetect=noise=-22dB:d=1.5" -f null -`;
        exec(cmdVol, (errVol, stdoutVol, stderrVol) => {
            if (fs.existsSync(audioTemp)) fs.unlinkSync(audioTemp);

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
    });
});

// 2. GENERADOR DE CLIPS (EN VIVO + VOD, 16:9, 9:16 VERTICAL Y SPLIT CÁMARA+JUEGO)
app.post('/api/generar-clip', (req, res) => {
    const { url, inicio, fin, formato, textoSubtitulo } = req.body;
    if (!url) return res.status(400).json({ error: 'Falta el enlace del video o directo' });

    const idArchivo = 'clip_' + Date.now();
    const tempVideo = path.join(dirSalidas, idArchivo + '_raw.mp4');
    const finalVideo = path.join(dirSalidas, idArchivo + '_final.mp4');

    const segInicio = Number(inicio) || 0;
    const duracion = Math.max(5, Math.min(90, (Number(fin) || 30) - segInicio));
    const baseUrl = `${req.protocol}://${req.get('host')}`;

    exec(`yt-dlp --no-playlist --js-runtimes node --print is_live "${url}"`, (errInfo, stdoutInfo) => {
        const esEnVivo = (stdoutInfo || '').trim().toLowerCase() === 'true';

        if (esEnVivo) {
            exec(`yt-dlp --no-playlist --js-runtimes node -g "${url}"`, (errUrl, streamUrl) => {
                const realStream = (streamUrl || '').trim().split('\n')[0];
                if (errUrl || !realStream) return res.status(500).json({ error: 'No se pudo obtener el flujo en vivo.' });

                const cmdLiveClip = `ffmpeg -y -i "${realStream}" -t ${duracion} -c:v libx264 -preset ultrafast -crf 24 -c:a aac "${tempVideo}"`;
                exec(cmdLiveClip, (errLive) => {
                    if (errLive || !fs.existsSync(tempVideo)) return res.status(500).json({ error: 'Error capturando el directo en vivo.' });
                    renderizarFinal(tempVideo, finalVideo, formato, textoSubtitulo, idArchivo, baseUrl, res);
                });
            });
        } else {
            const cmdDescarga = `yt-dlp --no-playlist --js-runtimes node --download-sections "*${segInicio}-${segInicio + duracion}" --force-keyframes-at-cuts -o "${tempVideo}" "${url}"`;
            exec(cmdDescarga, (err) => {
                if (err || !fs.existsSync(tempVideo)) return res.status(500).json({ error: 'No se pudo descargar el fragmento del video.' });
                renderizarFinal(tempVideo, finalVideo, formato, textoSubtitulo, idArchivo, baseUrl, res);
            });
        }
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

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Motor Luis Gamer Nube listo en puerto ' + PORT));
