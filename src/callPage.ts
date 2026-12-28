// The page that carries a call's sound. It runs in a hidden WebView, so the app needs no extra native code.
// It talks to CallScreen with short messages.
// Two ways, at the same time: straight from phone to phone (WebRTC), and until that works, or when a mobile
// network does not allow it, in small pieces through the server (8 kHz, like an ordinary phone call).
export const STUN_SERVERS = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'];

export const callPage = `<!doctype html><meta charset="utf-8"><audio id="speaker" autoplay playsinline></audio><script>
const RELAY_RATE = 8000;        // samples a second when the sound goes through the server
const RELAY_PIECE = 1600;       // samples in one message: five messages a second
const MAX_DELAY_SECONDS = 1.2;  // further behind than this, a piece is skipped

let connection, microphone, audioContext;
let relayIsOpen = false, isDirect = false, hasHeardOther = false, nextPlayTime = 0;

const sendToApp = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message));

async function openMicrophone() {
  microphone = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  audioContext = new (window.AudioContext || window.webkitAudioContext)();
  audioContext.resume();
  startRelayCapture();

  connection = new RTCPeerConnection({ iceServers: [{ urls: ${JSON.stringify(STUN_SERVERS)} }] });
  microphone.getTracks().forEach((track) => connection.addTrack(track, microphone));
  connection.ontrack = (event) => {
    const speaker = document.getElementById('speaker');
    speaker.srcObject = event.streams[0];
    speaker.play().catch(() => {});
  };
  connection.onconnectionstatechange = () => {
    isDirect = connection.connectionState === 'connected';
    sendToApp({ state: connection.connectionState });
  };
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

// ---- the way through the server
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
  audioContext.createMediaStreamSource(microphone).connect(recorder);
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
      await openMicrophone();
      await connection.setLocalDescription(await connection.createOffer());
      await allPathsFound();
      sendToApp({ offer: connection.localDescription.sdp });
    }
    if (command.offer) {
      await openMicrophone();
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
    if (command.mute !== undefined) microphone.getTracks().forEach((track) => { track.enabled = !command.mute; });
    if (command.stop) {
      relayIsOpen = false;
      if (microphone) microphone.getTracks().forEach((track) => track.stop());
      if (connection) connection.close();
      if (audioContext) audioContext.close();
    }
  } catch (error) {
    sendToApp({ error: String((error && error.name) || error) });
  }
}
sendToApp({ ready: true });
</script>`;
