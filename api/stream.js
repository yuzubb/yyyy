const express = require('express');
const { spawn } = require('child_process');
const { kv } = require('@vercel/kv');

const app = express();
const CACHE_TTL_SECONDS = 3600;

function fetchYtdlpInfo(videoId) {
    return new Promise((resolve, reject) => {
        const ytdlp = spawn('yt-dlp', [
            `https://www.youtube.com/watch?v=${videoId}`,
            '--skip-download',
            '--no-playlist',
            '--flat-playlist',
            '--dump-json'
        ]);

        let stdout = '';
        let stderr = '';

        ytdlp.stdout.on('data', (data) => {
            stdout += data;
        });

        ytdlp.stderr.on('data', (data) => {
            stderr += data;
        });

        ytdlp.on('close', (code) => {
            if (code === 0) {
                try {
                    const json = JSON.parse(stdout);
                    const result = {
                        title: json.title,
                        channel_name: json.channel,
                        stream_urls: json.formats
                            .filter(f => f.url && f.acodec !== 'none' && f.vcodec !== 'none')
                            .map(f => ({
                                url: f.url,
                                quality: f.format_note || f.format_id,
                                ext: f.ext
                            }))
                            .sort((a, b) => {
                                const qA = parseInt(a.quality);
                                const qB = parseInt(b.quality);
                                return qB - qA;
                            })
                    };
                    resolve(result);
                } catch (e) {
                    reject(new Error('Failed to parse yt-dlp output or video not found.'));
                }
            } else {
                reject(new Error(`yt-dlp failed with code ${code}. Error: ${stderr}`));
            }
        });
    });
}

app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', 'https://yuzu-sigma.vercel.app');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.sendStatus(200);
    }
    next();
});

app.get('/stream/:videoid', async (req, res) => {
    const videoId = req.params.videoid;
    const cacheKey = `ytdlp:${videoId}`;

    try {
        const cachedData = await kv.get(cacheKey);
        if (cachedData) {
            return res.json(cachedData); 
        }

        const info = await fetchYtdlpInfo(videoId);
        
        await kv.set(cacheKey, info, { ex: CACHE_TTL_SECONDS }); 
        
        res.json(info);

    } catch (error) {
        res.status(500).json({ error: error.message || 'Internal Server Error' });
    }
});

module.exports = app;
