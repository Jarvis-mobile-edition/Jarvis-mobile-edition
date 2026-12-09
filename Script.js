// ===== VOICE ASSISTANT ON/OFF SETTING =====
const VOICE_ENABLED_KEY = 'jarvis_voice_output_enabled_v1';
let VOICE_OUTPUT_ENABLED = localStorage.getItem(VOICE_ENABLED_KEY) !== 'false';

const voiceAssistantToggle = document.getElementById('voice-assistant-toggle');
if (voiceAssistantToggle) {
  voiceAssistantToggle.checked = VOICE_OUTPUT_ENABLED;
  voiceAssistantToggle.addEventListener('change', () => {
    VOICE_OUTPUT_ENABLED = voiceAssistantToggle.checked;
    localStorage.setItem(VOICE_ENABLED_KEY, String(VOICE_OUTPUT_ENABLED));
    if (!VOICE_OUTPUT_ENABLED && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  });
}

// Wrap your existing speak() function so it respects the toggle:
function speakReply(text) {
  if (!VOICE_OUTPUT_ENABLED) return;
  if (typeof speak === 'function') speak(text);
}

// ===== ATTACHMENTS (FILES & CAMERA) =====
let PENDING_ATTACHMENT = null; // { name, mimeType, inlineData?, textContent?, previewUrl? }

const fileBtn = document.getElementById('file-btn');
const fileInput = document.getElementById('file-input');
const attachmentBar = document.getElementById('attachment-bar');
const attachmentThumb = document.getElementById('attachment-thumb');
const attachmentName = document.getElementById('attachment-name');
const attachmentRemove = document.getElementById('attachment-remove');

function setAttachment(att) {
  PENDING_ATTACHMENT = att;
  if (!att) {
    if (attachmentBar) attachmentBar.hidden = true;
    if (attachmentThumb) attachmentThumb.hidden = true;
    if (fileInput) fileInput.value = '';
    return;
  }
  if (attachmentName) attachmentName.textContent = att.name;
  if (attachmentThumb) {
    if (att.previewUrl) {
      attachmentThumb.src = att.previewUrl;
      attachmentThumb.hidden = false;
    } else {
      attachmentThumb.hidden = true;
    }
  }
  if (attachmentBar) attachmentBar.hidden = false;
}

attachmentRemove?.addEventListener('click', () => setAttachment(null));
fileBtn?.addEventListener('click', () => fileInput?.click());

fileInput?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  if (file.type.startsWith('image/') || file.type === 'application/pdf') {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      setAttachment({
        name: file.name,
        mimeType: file.type,
        inlineData: { inlineData: { mimeType: file.type, data: base64 } },
        previewUrl: file.type.startsWith('image/') ? dataUrl : null
      });
    };
    reader.readAsDataURL(file);
  } else {
    const text = await file.text();
    setAttachment({
      name: file.name,
      mimeType: file.type || 'text/plain',
      textContent: text.slice(0, 30000)
    });
  }
});

// ===== LIVE CAMERA CAPTURE =====
const cameraModal = document.getElementById('camera-modal');
const cameraVideo = document.getElementById('camera-video');
const cameraCanvas = document.getElementById('camera-canvas');
const cameraClose = document.getElementById('camera-close');
const cameraCapture = document.getElementById('camera-capture');
const cameraSwitch = document.getElementById('camera-switch');
let cameraStream = null;
let facingMode = 'environment';

async function startCamera() {
  stopCamera();
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode },
      audio: false
    });
    if (cameraVideo) cameraVideo.srcObject = cameraStream;
    if (cameraModal) cameraModal.hidden = false;
  } catch (err) {
    alert('Could not access camera. Please allow camera permissions.');
  }
}

function stopCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(t => t.stop());
    cameraStream = null;
  }
  if (cameraModal) cameraModal.hidden = true;
}

camBtn?.addEventListener('click', startCamera);
cameraClose?.addEventListener('click', stopCamera);
cameraSwitch?.addEventListener('click', () => {
  facingMode = facingMode === 'environment' ? 'user' : 'environment';
  startCamera();
});

cameraCapture?.addEventListener('click', () => {
  if (!cameraVideo || !cameraCanvas) return;
  cameraCanvas.width = cameraVideo.videoWidth || 640;
  cameraCanvas.height = cameraVideo.videoHeight || 480;
  const ctx = cameraCanvas.getContext('2d');
  ctx.drawImage(cameraVideo, 0, 0, cameraCanvas.width, cameraCanvas.height);
  const dataUrl = cameraCanvas.toDataURL('image/jpeg', 0.88);
  const base64 = dataUrl.split(',')[1];

  setAttachment({
    name: `Camera_${new Date().toLocaleTimeString().replace(/:/g, '-')}.jpg`,
    mimeType: 'image/jpeg',
    inlineData: { inlineData: { mimeType: 'image/jpeg', data: base64 } },
    previewUrl: dataUrl
  });
  stopCamera();
  input?.focus();
});

// ===== SHOWING PHOTOS ON SCREEN WHEN ASKED =====
// Update your system instruction so Gemini outputs a [[PHOTO: description]] tag whenever the user asks for photos/images:
const ORIGINAL_GET_SYSTEM_INSTRUCTION = getSystemInstruction;
getSystemInstruction = function () {
  return (
    ORIGINAL_GET_SYSTEM_INSTRUCTION() +
    ` If the user asks you to show, display, or provide photos or pictures, include 1 to 3 tags formatted exactly as [[PHOTO: detailed visual description in English]] on new lines so the UI renders them on screen.`
  );
};

function renderPhotosInBubble(bubbleNode, rawText) {
  if (!bubbleNode) return;
  const photoRegex = /\[\[PHOTO:\s*([^\]]+)\]\]/gi;
  const matches = [...rawText.matchAll(photoRegex)];
  const cleanText = rawText.replace(photoRegex, '').trim();

  bubbleNode.innerText = cleanText;

  if (matches.length > 0) {
    const grid = document.createElement('div');
    grid.className = 'chat-image-grid';

    matches.forEach((m, idx) => {
      const prompt = m[1].trim();
      const seed = Math.floor(Math.random() * 100000) + idx;
      const imgUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=640&height=480&nologo=true&seed=${seed}`;

      const card = document.createElement('div');
      card.className = 'chat-photo-card';

      const img = document.createElement('img');
      img.src = imgUrl;
      img.alt = prompt;
      img.loading = 'lazy';
      img.addEventListener('click', () => window.open(imgUrl, '_blank'));

      const cap = document.createElement('div');
      cap.className = 'chat-photo-caption';
      cap.textContent = prompt;

      card.append(img, cap);
      grid.appendChild(card);
    });

    bubbleNode.appendChild(grid);
    scrollConversationToBottom();
  }
}
