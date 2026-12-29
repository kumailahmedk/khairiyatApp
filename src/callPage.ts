// The page that carries a call's sound, and for a live video also the child's camera. It runs in a hidden
// WebView for a plain call, and in a full-screen WebView for a video, so the app needs no extra native code.
// It talks to CallScreen with short messages.
// Two ways for the sound, at the same time: straight from phone to phone (WebRTC), and until that works, or
// when a mobile network does not allow it, in small pieces through the server (8 kHz, like an ordinary call).
// The video has only the direct way: on a network that blocks it the sound still gets through, the picture may not.
// STUN helps two phones find a direct path. On many mobile networks that path is blocked, so for the picture
// (which, unlike the sound, has no server fallback) we also list free, public TURN servers that relay it. They
// are best-effort and shared by many apps, so not guaranteed, but they let video connect across networks far more
// often than STUN alone.
export const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
  { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
  { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
  {
    urls: 'turn:openrelay.metered.ca:443?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

export const callPage = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  html,body{margin:0;height:100%;background:#000;overflow:hidden}
  video{position:absolute;background:#000}
  .full{top:0;left:0;width:100%;height:100%;object-fit:cover}
  .pip{right:10px;top:10px;width:96px;height:132px;border-radius:12px;border:2px solid #fff;object-fit:cover;z-index:2}
  .quiet{left:0;top:0;width:1px;height:1px;opacity:0.01}
  .gone{display:none}
</style>
<video id="remote" class="quiet" autoplay playsinline></video>
<video id="local" class="gone" autoplay playsinline muted></video>
<script>
const RELAY_RATE = 8000;        // samples a second when the sound goes through the server
const RELAY_PIECE = 1600;       // samples in one message: five messages a second
const MAX_DELAY_SECONDS = 1.2;  // further behind than this, a piece is skipped

let connection, localStream, audioContext;
let relayIsOpen = false, isDirect = false, hasHeardOther = false, nextPlayTime = 0;
let hasLocalVideo = false, remoteHasVideo = false, facing = 'environment';

const sendToApp = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message));
const element = (id) => document.getElementById(id);

// Decide which picture fills the screen: the camera on the phone that sends it, the picture coming in on the
// phone that watches, and a plain call shows nothing. A hidden video still plays its sound.
function layout() {
  const remote = element('remote'), local = element('local');
  if (remoteHasVideo) {
    remote.className = 'full';
    local.className = hasLocalVideo ? 'pip' : 'gone';
  } else if (hasLocalVideo) {
    local.className = 'full';
    remote.className = 'quiet';
  } else {
    remote.className = 'quiet';
    local.className = 'gone';
  }
}

async function openMedia(wantVideo) {
  localStream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: wantVideo ? { facingMode: facing } : false,
  });
  hasLocalVideo = localStream.getVideoTracks().length > 0;
  if (hasLocalVideo) {
    const local = element('local');
    local.srcObject = localStream;
    local.style.transform = facing === 'user' ? 'scaleX(-1)' : 'none'; // the front camera is shown like a mirror
  }
  audioContext = new (window.AudioContext || window.webkitAudioContext)();
  audioContext.resume();
  startRelayCapture();

  sendToApp({ note: hasLocalVideo ? 'cam-on' : wantVideo ? 'cam-FAIL' : 'audio' });
  connection = new RTCPeerConnection({ iceServers: ${JSON.stringify(ICE_SERVERS)} });
  localStream.getTracks().forEach((track) => connection.addTrack(track, localStream));
  connection.ontrack = (event) => {
    const remote = element('remote');
    remote.srcObject = event.streams[0];
    if (event.track.kind === 'video') {
      remoteHasVideo = true;
      sendToApp({ note: 'got-video' });
    }
    layout();
    remote.play().catch(() => {});
  };
  connection.onconnectionstatechange = () => {
    isDirect = connection.connectionState === 'connected';
    sendToApp({ state: connection.connectionState });
  };
  layout();
}

// Change between the back camera (what is around the child, like a CCTV) and the front one (the child's face).
async function flipCamera() {
  if (!hasLocalVideo) return;
  facing = facing === 'environment' ? 'user' : 'environment';
  const sender = connection.getSenders().find((s) => s.track && s.track.kind === 'video');
  // Free the open camera first. Most phones have one camera unit, so the other side cannot open while this one is on.
  const oldTrack = localStream.getVideoTracks()[0];
  if (oldTrack) { localStream.removeTrack(oldTrack); oldTrack.stop(); }
  const fresh = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } });
  const newTrack = fresh.getVideoTracks()[0];
  if (sender) await sender.replaceTrack(newTrack);
  localStream.addTrack(newTrack);
  const local = element('local');
  local.srcObject = localStream;
  local.style.transform = facing === 'user' ? 'scaleX(-1)' : 'none';
  sendToApp({ note: 'flip-' + facing });
}

// ---- mu-law: one byte for each sample, the format ordinary phone lines use
function encodeMuLaw(level) {
  let sample = Math.max(-32635, Math.min(32635, (level * 32767) | 0));
  const sign = sample < 0 ? 128 : 0;
  sample = Math.abs(sample) + 132;
  let exponent = 7;
  for (let mask = 16384; !(sample & mask) && exponent > 0; mask >>= 1) exponent--;
  const mantissa = (sample >> (exponent + 3)) & 15;
  return ~(sign | (exponent << 4) | mantissa) & 255;
}
function decodeMuLaw(byte) {
  const bits = ~byte & 255;
  const exponent = (bits >> 4) & 7;
  const sample = ((((bits & 15) * 8 + 132) << exponent) - 132);
  return (bits & 128 ? -sample : sample) / 32768;
}

// ---- the way through the server (sound only)
function startRelayCapture() {
  const recorder = audioContext.createScriptProcessor(2048, 1, 1);
  const inputPerOutput = audioContext.sampleRate / RELAY_RATE;
  let sum = 0, inputCount = 0, position = 0, encoded = [];
  recorder.onaudioprocess = (event) => {
    if (!relayIsOpen || isDirect) { encoded = []; return; }
    for (const level of event.inputBuffer.getChannelData(0)) {
      sum += level;
      inputCount++;
      position++;
      if (position >= inputPerOutput) {
        encoded.push(encodeMuLaw(sum / inputCount));
        position -= inputPerOutput;
        sum = inputCount = 0;
      }
    }
    while (encoded.length >= RELAY_PIECE) {
      sendToApp({ sound: btoa(String.fromCharCode(...encoded.splice(0, RELAY_PIECE))) });
    }
  };
  audioContext.createMediaStreamSource(localStream).connect(recorder);
  recorder.connect(audioContext.destination); // it plays nothing, but without this it does not run
}
function playRelayedSound(base64) {
  if (!audioContext || isDirect) return;
  const bytes = atob(base64);
  const buffer = audioContext.createBuffer(1, bytes.length, RELAY_RATE);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < bytes.length; index++) samples[index] = decodeMuLaw(bytes.charCodeAt(index));

  const now = audioContext.currentTime;
  if (nextPlayTime > now + MAX_DELAY_SECONDS) return; // too far behind: skip a piece, so talking stays natural
  if (nextPlayTime < now + 0.02) nextPlayTime = now + 0.25;
  const source = audioContext.createBufferSource();
  source.buffer = buffer;
  source.connect(audioContext.destination);
  source.start(nextPlayTime);
  nextPlayTime += buffer.duration;
  if (!hasHeardOther) { hasHeardOther = true; sendToApp({ heard: true }); }
}

// All network paths go in one message, so there is nothing to exchange later. Most phones need under a second.
const allPathsFound = () => new Promise((resolve) => {
  if (connection.iceGatheringState === 'complete') return resolve();
  connection.addEventListener('icegatheringstatechange', () => {
    if (connection.iceGatheringState === 'complete') resolve();
  });
  setTimeout(resolve, 3000);
});

// The app calls this with one command at a time.
async function host(command) {
  try {
    if (command.start) {
      await openMedia(!!command.video); // only the phone that starts the call sends its camera
      await connection.setLocalDescription(await connection.createOffer());
      await allPathsFound();
      sendToApp({ offer: connection.localDescription.sdp });
    }
    if (command.offer) {
      await openMedia(false); // the phone that answers only watches and talks, it never sends a camera
      await connection.setRemoteDescription({ type: 'offer', sdp: command.offer });
      await connection.setLocalDescription(await connection.createAnswer());
      await allPathsFound();
      sendToApp({ answer: connection.localDescription.sdp });
    }
    if (command.answer && connection.signalingState === 'have-local-offer') {
      await connection.setRemoteDescription({ type: 'answer', sdp: command.answer });
    }
    if (command.relay) relayIsOpen = true;
    if (command.sound) playRelayedSound(command.sound);
    if (command.flip) await flipCamera();
    if (command.mute !== undefined) localStream.getAudioTracks().forEach((track) => { track.enabled = !command.mute; });
    if (command.stop) {
      relayIsOpen = false;
      if (localStream) localStream.getTracks().forEach((track) => track.stop());
      if (connection) connection.close();
      if (audioContext) audioContext.close();
    }
  } catch (error) {
    sendToApp({ error: String((error && error.name) || error) });
  }
}
sendToApp({ ready: true });
</script>`;
