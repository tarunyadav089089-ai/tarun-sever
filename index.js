import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import makeWASocket, { useMultiFileAuthState, DisconnectReason, Browsers, fetchLatestBaileysVersion, delay } from "@whiskeysockets/baileys";
import pino from 'pino';
import fs from 'fs';
import path from 'path';
import axios from 'axios';

const app = express();
const server = createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || process.env.SERVER_PORT || 3000;
const sessions = new Map();

if (!fs.existsSync('./sessions')) fs.mkdirSync('./sessions');

// Self-Ping keep alive routine for cloud platforms
const RENDER_EXTERNAL_URL = process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`;
setInterval(() => {
    if (!RENDER_EXTERNAL_URL.includes('localhost')) {
        axios.get(RENDER_EXTERNAL_URL).catch(() => {});
    }
}, 5 * 60 * 1000);

// Helper function: Strictly keeps 'creds.json' and wipes out massive dynamic key junk
function cleanSessionFolder(sessionId) {
    const sessionDir = path.join('./sessions', sessionId);
    if (!fs.existsSync(sessionDir)) return;

    try {
        const files = fs.readdirSync(sessionDir);
        for (const file of files) {
            if (file !== 'creds.json') {
                const filePath = path.join(sessionDir, file);
                fs.rmSync(filePath, { recursive: true, force: true });
            }
        }
    } catch (err) {
        // Silent catch to prevent script execution interruption
    }
}

const htmlContent = `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>ALex-Techyy | PRO MULTI-USER</title>
    <style>
        body { font-family: 'Segoe UI', sans-serif; background: #0f172a; color: white; display: flex; justify-content: center; padding: 20px; }
        .card { background: #1e293b; padding: 25px; border-radius: 12px; width: 450px; border: 1px solid #334155; box-shadow: 0 10px 15px rgba(0,0,0,0.3); }
        input, button, textarea { width: 100%; margin: 8px 0; padding: 12px; border: 1px solid #334155; border-radius: 8px; box-sizing: border-box; background: #0f172a; color: white; }
        button { background: #25d366; font-weight: bold; cursor: pointer; border: none; }
        #pairing-box { background: #1e3a8a; color: #60a5fa; font-size: 24px; text-align: center; display: none; padding: 15px; border-radius: 8px; margin: 10px 0; letter-spacing: 5px; border: 1px solid #334155; }
        .session-info { background: #0f172a; padding: 12px; border-radius: 8px; margin-bottom: 15px; border: 1px solid #334155; }
        .sid-text { color: #25d366; font-family: monospace; font-weight: bold; font-size: 14px; }
        .group-list { max-height: 120px; overflow-y: auto; background: #0f172a; padding: 10px; border: 1px solid #334155; border-radius: 8px; margin-top: 5px; font-size: 11px; }
        .group-item { cursor: pointer; padding: 8px; border-bottom: 1px solid #1e293b; display: block; color: #94a3b8; }
        .group-item:hover { background: #1e293b; color: #25d366; }
        #logs { background: #000; color: #22c55e; height: 120px; overflow-y: auto; padding: 10px; font-size: 12px; border-radius: 8px; border: 1px solid #334155; margin-top: 10px; font-family: monospace; }
        label { font-size: 11px; color: #94a3b8; display: block; margin-top: 10px; }
        .file-label { background: #334155; padding: 8px; border-radius: 5px; text-align: center; cursor: pointer; display: block; font-size: 12px; margin: 5px 0; }
    </style>
</head>
<body>
    <div class="card">
        <h2 style="color: #25d366; text-align:center; margin:0 0 10px 0;">🪷 ALex-Techyy V5 🪷</h2><br><br>
        
        <div class="session-info">
            <label>SESSION ID:</label>
            <div id="sid-display" class="sid-text">Generating...</div>
            <input type="text" id="resume-sid" placeholder="Resume Old ID">
            <button onclick="resumeSession()" style="background:#3b82f6; padding:5px; font-size:11px;">RESUME SESSION</button>
        </div>

        <div id="status" style="text-align:center; font-size:12px; margin-bottom:10px;">⚪ Offline</div>
        
        <input type="text" id="phone" placeholder="Phone Number (e.g. 91...)">
        <button onclick="getPairingCode()">GENERATE PAIRING CODE</button>
        <div id="pairing-box"></div>

        <label>TARGET GROUP (Auto-fills below):</label>
        <div id="groups" class="group-list">Login to see groups...</div>

        <input type="text" id="target" placeholder="Target JID (e.g. 12345@g.us)">
        <input type="text" id="hater" placeholder="Hater Name">
        <input type="text" id="mentions" placeholder="Mentions (comma separated)">
        <input type="number" id="delay" value="10" placeholder="Delay (Seconds)">
        
        <textarea id="messages" placeholder="Messages (one per line)" rows="2"></textarea>
        
        <label class="file-label">📁 UPLOAD .TXT FILE
            <input type="file" id="txtFile" accept=".txt" style="display:none;">
        </label>
        <div id="file-status" style="font-size:10px; color:#22c55e; text-align:center;"></div>

        <button onclick="startBot()" style="margin-top:10px;">⚡ START ⚡</button>
        <button style="background:#ef4444" onclick="stopBot()">🛑 STOP</button>
        
        <div id="logs"></div>
    </div>

    <script src="/socket.io/socket.io.js"></script>
    <script>
        const socket = io();
        let currentSid = "user_" + Math.random().toString(36).substring(7);
        let fileContent = "";

        document.getElementById('sid-display').innerText = currentSid;

        document.getElementById('txtFile').addEventListener('change', function(e) {
            const reader = new FileReader();
            reader.onload = () => {
                fileContent = reader.result;
                document.getElementById('file-status').innerText = "✅ " + e.target.files[0].name + " loaded";
            };
            reader.readAsText(e.target.files[0]);
        });

        function resumeSession() {
            const sid = document.getElementById('resume-sid').value.trim();
            if(!sid) return alert("Enter ID");
            currentSid = sid;
            document.getElementById('sid-display').innerText = currentSid;
            socket.emit('resume-session', currentSid);
        }

        function getPairingCode() {
            socket.emit('request-pairing', { num: document.getElementById('phone').value, sessionId: currentSid });
        }

        function startBot() {
            const msgs = fileContent || document.getElementById('messages').value;
            socket.emit('start-bot', {
                sessionId: currentSid,
                targetJid: document.getElementById('target').value,
                haterName: document.getElementById('hater').value,
                mentionList: document.getElementById('mentions').value,
                delay: parseInt(document.getElementById('delay').value) || 10,
                messages: msgs
            });
        }

        function stopBot() { socket.emit('stop-bot', currentSid); }

        socket.on('pairing-code', code => {
            const box = document.getElementById('pairing-box');
            box.innerText = code; box.style.display = 'block';
        });

        socket.on('group-list', groups => {
            const list = document.getElementById('groups');
            list.innerHTML = groups.map(g => \`
                <div class="group-item" onclick="document.getElementById('target').value='\${g.id}'">
                    <b>\${g.subject}</b><br><small>\${g.id}</small>
                </div>
            \`).join('');
        });

        socket.on('status', s => document.getElementById('status').innerText = s);
        
        // FIXED: Real-time UI log length control mapping strictly between 100-200 lines max
        socket.on('log', msg => {
            const l = document.getElementById('logs');
            l.innerHTML += \`<div>> \${msg}</div>\`;
            
            if (l.children.length > 150) { 
                l.removeChild(l.firstChild); 
            }
            l.scrollTop = l.scrollHeight;
        });
    </script>
</body>
</html>
`;

app.get('/', (req, res) => res.send(htmlContent));

async function startWhatsApp(sessionId, socket) {
    const sessionPath = `./sessions/${sessionId}`;
    const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
    
    const { version } = await fetchLatestBaileysVersion();

    if (sessions.has(sessionId)) {
        try {
            const existing = sessions.get(sessionId);
            if (existing && existing.sock) {
                existing.sock.end(new Error("Cleanup replacement session"));
            }
        } catch (_) {}
    }

    const sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: Browsers.ubuntu('Chrome'),
        keepAliveIntervalMs: 30000,
        connectTimeoutMs: 60000
    });

    const activeSession = sessions.get(sessionId);
    sessions.set(sessionId, { 
        sock, 
        isRunning: activeSession ? activeSession.isRunning : false,
        reconnectAttempts: 0 
    });

    // FIXED: Cleans the store and preserves only core session metadata on credentials patch updates
    sock.ev.on('creds.update', async () => {
        await saveCreds();
        cleanSessionFolder(sessionId);
    });

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (connection === 'open') {
            socket.emit('status', '✅ Online');
            socket.emit('log', "WhatsApp socket authenticated successfully.");
            cleanSessionFolder(sessionId);
            
            // FIXED: Add delay to ensure socket is fully ready before fetching groups
            await delay(2000);
            
            try {
                const groups = await sock.groupFetchAllParticipating();
                socket.emit('log', `Groups loaded: ${Object.keys(groups).length} group(s) found`);
                socket.emit('group-list', Object.values(groups));
            } catch (err) {
                socket.emit('log', "Connected, could not fetch groups: " + err.message);
            }
        }

        if (connection === 'close') {
            const reason = lastDisconnect?.error?.output?.statusCode;
            socket.emit('status', '🔴 Offline');

            if (reason === DisconnectReason.connectionReplaced || reason === 440) {
                socket.emit('log', "🚨 Session Conflict (440). Wiping cache.");
                sessions.delete(sessionId);
                if (fs.existsSync(sessionPath)) {
                    fs.rmSync(sessionPath, { recursive: true, force: true });
                }
                return;
            }

            if (reason === DisconnectReason.loggedOut) {
                socket.emit('log', "Session unlinked completely.");
                sessions.delete(sessionId);
                if (fs.existsSync(sessionPath)) {
                    fs.rmSync(sessionPath, { recursive: true, force: true });
                }
            } else {
                // FIXED: Only reconnect if not already trying, prevent infinite loops
                const session = sessions.get(sessionId);
                if (session) {
                    session.reconnectAttempts = (session.reconnectAttempts || 0) + 1;
                    if (session.reconnectAttempts > 5) {
                        socket.emit('log', "Max reconnection attempts reached. Please restart.");
                        sessions.delete(sessionId);
                        return;
                    }
                    socket.emit('log', `Reconnecting (attempt ${session.reconnectAttempts}/5)...`);
                    setTimeout(() => startWhatsApp(sessionId, socket), 5000);
                }
            }
        }
    });

    return sock;
}

io.on('connection', (socket) => {

    socket.on('resume-session', async (sid) => {
        if (fs.existsSync(`./sessions/${sid}`)) {
            await startWhatsApp(sid, socket);
            socket.emit('log', "Resuming context map: " + sid);
        } else {
            socket.emit('log', "No matching credentials stored locally.");
        }
    });

    socket.on('request-pairing', async (data) => {
        const sessionPath = `./sessions/${data.sessionId}`;
        
        if (fs.existsSync(sessionPath)) {
            fs.rmSync(sessionPath, { recursive: true, force: true });
        }

        const sock = await startWhatsApp(data.sessionId, socket);
        
        // FIXED: Wait longer for full socket initialization and pairing readiness
        await delay(10000);

        if (!sock.authState.creds.registered) {
            const targetNum = data.num.replace(/[^0-9]/g, '');
            if (!targetNum) {
                socket.emit('log', "Error: Destination phone number is empty.");
                return;
            }
            try {
                socket.emit('log', "Requesting verification code for: " + targetNum);
                const code = await sock.requestPairingCode(targetNum);
                socket.emit('pairing-code', code);
                socket.emit('log', "Valid verification token obtained successfully.");
                
                // FIXED: Wait for user to scan/enter pairing code and authenticate
                socket.emit('log', "Waiting for WhatsApp authentication...");
            } catch (err) {
                socket.emit('log', "Pairing submission faulted: " + err.message);
            }
        } else {
            socket.emit('log', "Session already registered. Fetching groups...");
        }
    });

    socket.on('start-bot', async (config) => {
        let session = sessions.get(config.sessionId);

        if (!session) {
            socket.emit('log', "Please spin up or pair a valid connection state first.");
            return;
        }

        if (session.isRunning) {
            socket.emit('log', "Bot processing stream is already running.");
            return;
        }

        session.isRunning = true;

        const msgList = config.messages
            .split('\n')
            .map(m => m.trim())
            .filter(m => m !== "");

        if (msgList.length === 0) {
            socket.emit('log', "Error: Configuration contains zero lines.");
            session.isRunning = false;
            return;
        }

        const mentionJids = config.mentionList
            ? config.mentionList.split(',')
                .map(n => n.trim().replace(/[^0-9]/g, '') + '@s.whatsapp.net')
                .filter(n => n.length > 15)
            : [];

        const mentionTags = mentionJids
            .map(j => `@${j.split('@')[0]}`)
            .join(' ');

        socket.emit('log', "Message generation sequence active for: " + config.sessionId);

        let i = 0;
        let msgCount = 1;

        while (session.isRunning) {
            try {
                session = sessions.get(config.sessionId);

                if (!session || !session.isRunning) break;

                if (!session.sock || !session.sock.user) {
                    socket.emit('log', "Socket sleeping. Waiting for connection recovery layer...");
                    await new Promise(r => setTimeout(r, 5000));
                    continue;
                }

                let target = config.targetJid.trim();
                if (!target.includes('@')) {
                    target = target + "@s.whatsapp.net";
                }

                const lineData = msgList[i];
                const prefix = config.haterName ? `${config.haterName} ${mentionTags}\n` : '';
                const finalMsg = `${prefix}${lineData}\n\n*||📤Line: ${msgCount}||*`;

                let typingDelay = Math.min(Math.max(finalMsg.length * 20, 1500), 5000);
                
                await session.sock.sendPresenceUpdate('composing', target);
                await new Promise(r => setTimeout(r, typingDelay));
                await session.sock.sendPresenceUpdate('paused', target);

                await session.sock.sendMessage(target, {
                    text: finalMsg,
                    mentions: mentionJids
                });

                socket.emit('log', `Line sequence #${msgCount} to ${target}`);

                i = (i + 1) % msgList.length;
                msgCount++;

                await new Promise(r => setTimeout(r, config.delay * 1000));

            } catch (e) {
                socket.emit('log', "Recoverable fault caught in running loop: " + e.message);
                await new Promise(r => setTimeout(r, 5000));
            }
        }
    });

    socket.on('stop-bot', (sid) => {
        if (sessions.has(sid)) {
            sessions.get(sid).isRunning = false;
            socket.emit('log', "Loop termination variable received and executed.");
        }
    });
});

server.listen(PORT, '0.0.0.0', () => console.log(`Dashboard live on port ${PORT}`));
