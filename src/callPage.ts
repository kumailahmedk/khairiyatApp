// The page that carries a call's sound. It runs in a hidden WebView, so the app needs no extra native code.
// It talks to CallScreen with short messages.
// Two ways, at the same time: straight from phone to phone (WebRTC), and until that works, or when a mobile
// network does not allow it, in small pieces through the server (8 kHz, like an ordinary phone call).
export const STUN = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'];
export const callPage = `<!doctype html><meta charset="utf-8"><audio id="a" autoplay playsinline></audio><script>
const say = (o) => window.ReactNativeWebView.postMessage(JSON.stringify(o));
let pc, mic, ctx, relay = false, direct = false, next = 0, heard = false;
async function open() {
  mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  ctx.resume();
  capture();
  pc = new RTCPeerConnection({ iceServers: [{ urls: ${JSON.stringify(STUN)} }] });
  mic.getTracks().forEach((t) => pc.addTrack(t, mic));
  pc.ontrack = (e) => { const a = document.getElementById('a'); a.srcObject = e.streams[0]; a.play().catch(() => {}); };
  pc.onconnectionstatechange = () => { direct = pc.connectionState === 'connected'; say({ state: pc.connectionState }); };
}
// ---- through the server: mu-law, 8000 bytes a second, five messages a second
const enc = (x) => { let s = Math.max(-32635, Math.min(32635, x * 32767 | 0)), g = s < 0 ? 128 : 0; s = Math.abs(s) + 132; let e = 7; for (let m = 16384; !(s & m) && e > 0; m >>= 1) e--; return ~(g | e << 4 | s >> e + 3 & 15) & 255; };
const dec = (b) => { b = ~b & 255; const e = b >> 4 & 7, s = ((b & 15) * 8 + 132 << e) - 132; return (b & 128 ? -s : s) / 32768; };
function capture() {
  const node = ctx.createScriptProcessor(2048, 1, 1), step = ctx.sampleRate / 8000;
  let sum = 0, n = 0, pos = 0, out = [];
  node.onaudioprocess = (e) => {
    if (!relay || direct) { out = []; return; }
    for (const x of e.inputBuffer.getChannelData(0)) {
      sum += x; n++; pos++;
      if (pos >= step) { out.push(enc(sum / n)); pos -= step; sum = n = 0; }
    }
    while (out.length >= 1600) say({ sound: btoa(String.fromCharCode(...out.splice(0, 1600))) });
  };
  ctx.createMediaStreamSource(mic).connect(node);
  node.connect(ctx.destination); // it plays nothing, but without this it does not run
}
function play(text) {
  if (!ctx || direct) return;
  const raw = atob(text), buf = ctx.createBuffer(1, raw.length, 8000), d = buf.getChannelData(0);
  for (let i = 0; i < raw.length; i++) d[i] = dec(raw.charCodeAt(i));
  const now = ctx.currentTime;
  if (next > now + 1.2) return; // too far behind: skip a piece, so talking stays natural
  if (next < now + 0.02) next = now + 0.25;
  const s = ctx.createBufferSource();
  s.buffer = buf; s.connect(ctx.destination); s.start(next);
  next += buf.duration;
  if (!heard) { heard = true; say({ heard: true }); }
}
// All network paths go in one message, so there is nothing to exchange later. Most phones need under a second.
const paths = () => new Promise((done) => {
  if (pc.iceGatheringState === 'complete') return done();
  pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') done(); });
  setTimeout(done, 3000);
});
async function host(m) {
  try {
    if (m.start) { await open(); await pc.setLocalDescription(await pc.createOffer()); await paths(); say({ offer: pc.localDescription.sdp }); }
    if (m.offer) { await open(); await pc.setRemoteDescription({ type: 'offer', sdp: m.offer }); await pc.setLocalDescription(await pc.createAnswer()); await paths(); say({ answer: pc.localDescription.sdp }); }
    if (m.answer && pc.signalingState === 'have-local-offer') await pc.setRemoteDescription({ type: 'answer', sdp: m.answer });
    if (m.relay) relay = true;
    if (m.sound) play(m.sound);
    if (m.mute !== undefined) mic.getTracks().forEach((t) => { t.enabled = !m.mute; });
    if (m.stop) { relay = false; if (mic) mic.getTracks().forEach((t) => t.stop()); if (pc) pc.close(); if (ctx) ctx.close(); }
  } catch (e) { say({ error: String(e && e.name || e) }); }
}
say({ ready: true });
</script>`;
