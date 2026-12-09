// ===== 1. API KEY, LANGUAGE & MODEL CONFIG =====
const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const USER_NAME = 'Boss';
const BOT_NAME = 'JARVIS';
const LANGUAGE_KEY = 'jarvis_selected_language_v2';
const VOICE_ENABLED_KEY = 'jarvis_voice_output_enabled_v1';
const VOICE_INDEX_KEY = 'jarvis_selected_voice_index_v1';

const LANGUAGES = {
  'en-IN': {
    label: 'English',
    promptRule: `IMPORTANT: You must reply strictly and exclusively in English. Never use Kannada, Telugu, or Hindi script. Address the user as ${USER_NAME}. Keep replies clear, warm, concise, and easy to speak aloud.`
  },
  'kn-IN': {
    label: 'Kannada',
    promptRule: `Reply clearly in natural spoken Kannada (ಕನ್ನಡ script), addressing the user as ${USER_NAME}. Use simple, everyday Kannada words so text-to-speech pronounces them cleanly.`
  },
  'hi-IN': {
    label: 'Hindi',
    promptRule: `Reply clearly in natural Hindi (हिन्दी script), addressing the user as ${USER_NAME}. Keep replies concise and easy to speak aloud.`
  },
  'te-IN': {
    label: 'Telugu',
    promptRule: `Reply clearly in natural Telugu (తెలుగు script), addressing the user as ${USER_NAME}. Keep replies concise and easy to speak aloud.`
  },
  'ta-IN': {
    label: 'Tamil',
    promptRule: `Reply clearly in natural Tamil (தமிழ் script), addressing the user as ${USER_NAME}. Keep replies concise and easy to speak aloud.`
  },
  'ml-IN': {
    label: 'Malayalam',
    promptRule: `Reply clearly in natural Malayalam (മലയാളം script), addressing the user as ${USER_NAME}. Keep replies concise and easy to speak aloud.`
  }
};

let SELECTED_LANG = localStorage.getItem(LANGUAGE_KEY) || 'en-IN';
if (!LANGUAGES[SELECTED_LANG]) SELECTED_LANG = 'en-IN';

let VOICE_OUTPUT_ENABLED = localStorage.getItem(VOICE_ENABLED_KEY) !== 'false';

function getSystemInstruction() {
  const langRule = (LANGUAGES[SELECTED_LANG] || LANGUAGES['en-IN']).promptRule;
  return (
    `You are ${BOT_NAME}, a smart, helpful personal AI assistant for ${USER_NAME}. ${langRule} ` +
    `If the user asks you to show, display, generate, or provide photos, pictures, or images on screen, include 1 to 3 tags formatted strictly as [[PHOTO: detailed visual description in English]] on separate lines so the interface displays them on screen. ` +
    `If you do not know something, say so plainly.`
  );
}

let API_KEY = (localStorage.getItem('jarvis_key') || '').trim();
if (!API_KEY) {
  const entered = prompt(`Welcome ${USER_NAME}! Enter your Gemini API Key:`);
  if (entered && entered.trim()) {
    API_KEY = entered.trim();
    localStorage.setItem('jarvis_key', API_KEY);
  }
} else {
  localStorage.setItem('jarvis_key', API_KEY);
}

function extractGeminiText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    const text = parts
      .map(p => (typeof p?.text === 'string' ? p.text : ''))
      .join('\n')
      .trim();
    if (text) return text;
  }
  if (typeof data?.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  return '';
}

async function callGeminiModel(model, contents, systemInstruction = getSystemInstruction(), timeoutMs = 25000) {
  const cleanKey = (API_KEY || '').trim();
  if (!cleanKey) {
    throw new Error('Gemini API key is missing. Reload the page and enter it again.');
  }

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  const payload = {
    contents,
    ...(systemInstruction
      ? { systemInstruction: { parts: [{ text: systemInstruction }] } }
      : {})
  };

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      ...(controller ? { signal: controller.signal } : {})
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.error) {
      const msg = data?.error?.message || `Gemini request failed (${response.status}).`;
      const err = new Error(msg);
      err.status = response.status;
      throw err;
    }

    const reply = extractGeminiText(data);
    if (!reply) {
      throw new Error('Gemini returned an empty response.');
    }
    return reply;
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Request timed out. Please try again.');
    }
    throw err;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function requestGeminiReply(userText, attachmentPart = null, onStatus = null) {
  const filteredHistory = MEMORY.slice(-16).filter(m => {
    if (SELECTED_LANG === 'en-IN' && m.role === 'model' && /[\u0C00-\u0D7F\u0900-\u097F]/.test(m.text)) {
      return false;
    }
    return true;
  });

  const historySlice = filteredHistory.map(m => ({
    role: m.role === 'model' ? 'model' : 'user',
    parts: [{ text: m.text }]
  }));

  const currentParts = [];
  if (userText && userText.trim()) {
    const suffix = SELECTED_LANG === 'en-IN' ? ' (Reply strictly in English)' : '';
    currentParts.push({ text: userText.trim() + suffix });
  }
  if (attachmentPart) {
    currentParts.push(attachmentPart);
  }
  if (!currentParts.length) {
    currentParts.push({ text: 'Analyze this attachment and explain clearly.' });
  }

  const contents = [...historySlice, { role: 'user', parts: currentParts }];
  const sysInstruction = getSystemInstruction();

  let lastError = null;
  for (let i = 0; i < GEMINI_MODELS.length; i++) {
    const model = GEMINI_MODELS[i];
    try {
      return await callGeminiModel(model, contents, sysInstruction);
    } catch (err) {
      lastError = err;
      if (err?.status === 400 || err?.status === 401 || err?.status === 403) {
        if (/api key/i.test(err.message)) throw err;
      }
      if (i < GEMINI_MODELS.length - 1 && typeof onStatus === 'function') {
        onStatus('Primary model busy, trying backup model...');
      }
    }
  }
  throw lastError || new Error('Unable to reach Gemini.');
}

// ===== 2. MEMORY & UI REFERENCES =====
let MEMORY = [];
try {
  const storedMemory = JSON.parse(localStorage.getItem('jarvis_memory') || '[]');
  if (Array.isArray(storedMemory)) {
    MEMORY = storedMemory.filter(
      m => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string'
    );
  } else {
    localStorage.removeItem('jarvis_memory');
  }
} catch (e) {
  localStorage.removeItem('jarvis_memory');
}

const chat = document.getElementById('chat');
const conversationStage = document.getElementById('conversation-stage');
const input = document.getElementById('msg');
const sendBtn = document.getElementById('send');
const micBtn = document.getElementById('mic-btn');
const wakeBtn = document.getElementById('wake-btn');
const wakeStatus = document.getElementById('wake-status');
const clearBtn = document.getElementById('clear-btn');
const newChatBtn = document.getElementById('new-chat');
const camBtn = document.getElementById('cam-btn');
const fileBtn = document.getElementById('file-btn');
const fileInput = document.getElementById('file-input');
const attachmentBar = document.getElementById('attachment-bar');
const attachmentThumb = document.getElementById('attachment-thumb');
const attachmentName = document.getElementById('attachment-name');
const attachmentRemove = document.getElementById('attachment-remove');
const historyList = document.getElementById('history-list');
const historyCount = document.getElementById('history-count');
const menuButton = document.getElementById('menu-btn');
const sidebarToggle = document.getElementById('sidebar-toggle');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');
const settingsOpen = document.getElementById('settings-open');
const topbarSettingsBtn = document.getElementById('topbar-settings-btn');
const settingsClose = document.getElementById('settings-close');
const settingsPanel = document.getElementById('settings-panel');
const settingsScrim = document.getElementById('settings-scrim');
const languageSelect = document.getElementById('language-select');
const themeSelect = document.getElementById('theme-select');
const voiceSelect = document.getElementById('voice-select');
const voiceAssistantToggle = document.getElementById('voice-assistant-toggle');
const testVoiceBtn = document.getElementById('test-voice-btn');
const enrollVoiceBtn = document.getElementById('enroll-voice-btn');
const resetVoiceLockBtn = document.getElementById('reset-voice-lock-btn');
const voiceLockStatus = document.getElementById('voice-lock-status');
const clearMemorySetting = document.getElementById('clear-memory-setting');
const thinkingStatus = document.getElementById('thinking-status');
const thinkingLabel = document.getElementById('thinking-label');

// Camera & Lightbox Elements
const cameraModal = document.getElementById('camera-modal');
const cameraVideo = document.getElementById('camera-video');
const cameraCanvas = document.getElementById('camera-canvas');
const cameraClose = document.getElementById('camera-close');
const cameraCapture = document.getElementById('camera-capture');
const cameraSwitch = document.getElementById('camera-switch');
const photoLightbox = document.getElementById('photo-lightbox');
const lightboxImg = document.getElementById('lightbox-img');
const lightboxTitle = document.getElementById('lightbox-title');
const lightboxDownload = document.getElementById('lightbox-download');
const lightboxClose = document.getElementById('lightbox-close');

if (languageSelect) languageSelect.value = SELECTED_LANG;
if (voiceAssistantToggle) voiceAssistantToggle.checked = VOICE_OUTPUT_ENABLED;

// Initialize Blue Core Orb
(function initOrb() {
  const container = document.getElementById('jarvis-core-container');
  if (container && window.Orbs) {
    try {
      new window.Orbs(container, {
        color: '#2e7dff',
        secondaryColor: '#6ba4ff',
        speed: 1.4
      });
    } catch (e) {}
  }
})();

const HISTORY_KEY = 'jarvis_conversation_history_v1';
const ACTIVE_CONVERSATION_KEY = 'jarvis_active_conversation_v1';
let CONVERSATIONS = [];

try {
  const stored = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
  if (Array.isArray(stored)) {
    CONVERSATIONS = stored
      .filter(c => c && typeof c.id === 'string' && Array.isArray(c.messages))
      .map(c => ({
        ...c,
        messages: c.messages.filter(m => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string')
      }));
  }
} catch (e) {
  localStorage.removeItem(HISTORY_KEY);
}

function makeConversationId() {
  return 'chat_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

function conversationTitle(messages) {
  const first = (messages || []).find(m => m && m.role === 'user' && typeof m.text === 'string');
  return first ? first.text.replace(/\s+/g, ' ').trim().slice(0, 42) || 'New chat' : 'New chat';
}

let ACTIVE_CONVERSATION_ID = localStorage.getItem(ACTIVE_CONVERSATION_KEY) || '';
let initialConversation = CONVERSATIONS.find(c => c.id === ACTIVE_CONVERSATION_ID);
if (!initialConversation) {
  initialConversation = {
    id: makeConversationId(),
    title: conversationTitle(MEMORY),
    updatedAt: Date.now(),
    messages: MEMORY.slice(-120)
  };
  CONVERSATIONS.unshift(initialConversation);
  ACTIVE_CONVERSATION_ID = initialConversation.id;
} else {
  MEMORY = initialConversation.messages.length ? initialConversation.messages.slice(-120) : MEMORY.slice(-120);
  initialConversation.messages = MEMORY.slice(-120);
  initialConversation.title = conversationTitle(MEMORY) || initialConversation.title || 'New chat';
}
localStorage.setItem('jarvis_memory', JSON.stringify(MEMORY));
localStorage.setItem(ACTIVE_CONVERSATION_KEY, ACTIVE_CONVERSATION_ID);

function currentConversation() {
  return CONVERSATIONS.find(c => c.id === ACTIVE_CONVERSATION_ID);
}

function saveMemory() {
  localStorage.setItem('jarvis_memory', JSON.stringify(MEMORY));
  const current = currentConversation();
  if (current) {
    current.messages = MEMORY.slice(-120);
    current.updatedAt = Date.now();
    current.title = conversationTitle(current.messages) || current.title || 'New chat';
    CONVERSATIONS.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    CONVERSATIONS = CONVERSATIONS.slice(0, 30);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(CONVERSATIONS));
    localStorage.setItem(ACTIVE_CONVERSATION_KEY, ACTIVE_CONVERSATION_ID);
    renderHistoryList();
  }
}

// ===== 3. ON-SCREEN PHOTO RENDERER & LIGHTBOX =====
function openLightbox(url, caption) {
  if (!photoLightbox || !lightboxImg) return;
  lightboxImg.src = url;
  if (lightboxTitle) lightboxTitle.textContent = caption || 'Visual Display';
  if (lightboxDownload) lightboxDownload.href = url;
  photoLightbox.hidden = false;
}

lightboxClose?.addEventListener('click', () => {
  if (photoLightbox) photoLightbox.hidden = true;
});
photoLightbox?.addEventListener('click', (e) => {
  if (e.target === photoLightbox) photoLightbox.hidden = true;
});

function renderPhotosInBubble(bubbleNode, rawText) {
  if (!bubbleNode) return;
  const photoRegex = /\[\[PHOTO:\s*([^\]]+)\]\]/gi;
  const matches = [...String(rawText || '').matchAll(photoRegex)];
  const cleanText = String(rawText || '').replace(photoRegex, '').trim();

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
      img.addEventListener('click', () => openLightbox(imgUrl, prompt));

      const footer = document.createElement('div');
      footer.className = 'chat-photo-actions';

      const cap = document.createElement('span');
      cap.className = 'chat-photo-caption';
      cap.style.padding = '0';
      cap.textContent = prompt;

      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'chat-photo-download';
      viewBtn.textContent = 'Expand';
      viewBtn.addEventListener('click', () => openLightbox(imgUrl, prompt));

      footer.append(cap, viewBtn);
      card.append(img, footer);
      grid.appendChild(card);
    });

    bubbleNode.appendChild(grid);
    scrollConversationToBottom();
  }
}

function add(text, role = 'ai', attachmentMeta = null) {
  if (!chat) return null;
  document.body.classList.add('has-conversation');
  const div = document.createElement('div');
  div.className = 'msg ' + (role === 'user' ? 'user' : 'ai');

  if (role === 'user' && attachmentMeta) {
    if (attachmentMeta.previewUrl) {
      const img = document.createElement('img');
      img.src = attachmentMeta.previewUrl;
      img.alt = attachmentMeta.name;
      img.className = 'msg-user-photo';
      img.addEventListener('click', () => openLightbox(attachmentMeta.previewUrl, attachmentMeta.name));
      div.appendChild(img);
    }
    const badge = document.createElement('div');
    badge.className = 'msg-attachment-badge';
    badge.textContent = `📎 ${attachmentMeta.name}`;
    div.appendChild(badge);
    const textSpan = document.createElement('div');
    textSpan.innerText = text;
    div.appendChild(textSpan);
  } else if (role === 'ai') {
    renderPhotosInBubble(div, text);
  } else {
    div.innerText = text;
  }

  chat.appendChild(div);
  scrollConversationToBottom();
  return div;
}

function renderHistoryList() {
  if (!historyList) return;
  const visible = CONVERSATIONS.filter(c => c.messages && c.messages.length).sort(
    (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
  );
  if (historyCount) historyCount.textContent = visible.length ? String(visible.length) : '';
  historyList.replaceChildren();
  if (!visible.length) {
    const empty = document.createElement('p');
    empty.className = 'history-empty';
    empty.textContent = 'Your conversations will appear here';
    historyList.appendChild(empty);
    return;
  }

  visible.forEach(item => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'history-item';
    button.dataset.conversationId = item.id;
    button.setAttribute('aria-current', String(item.id === ACTIVE_CONVERSATION_ID));

    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5zM5 5.5v15M9 7h6M9 10h7');
    icon.appendChild(path);

    const label = document.createElement('span');
    label.className = 'history-item-label';
    label.textContent = item.title || conversationTitle(item.messages);

    button.append(icon, label);
    button.addEventListener('click', () => switchConversation(item.id));
    historyList.appendChild(button);
  });
}

function setThinking(active, message) {
  const on = Boolean(active);
  if (on && thinkingLabel) thinkingLabel.textContent = message || `${BOT_NAME} is thinking for ${USER_NAME}...`;
  document.body.classList.toggle('is-thinking', on);
  if (thinkingStatus) thinkingStatus.hidden = !on;
}

function scrollConversationToBottom() {
  if (!chat) return;
  const scroll = () => {
    chat.scrollTop = chat.scrollHeight;
  };
  if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(scroll);
  else setTimeout(scroll, 16);
}

function setReply(node, text) {
  if (!node) return;
  renderPhotosInBubble(node, text);
  scrollConversationToBottom();
}

function closeSidebarOnMobile() {
  if (window.matchMedia('(max-width: 780px)').matches) {
    document.body.classList.remove('sidebar-open');
    if (sidebarBackdrop) sidebarBackdrop.hidden = true;
  }
}

function toggleSidebar() {
  if (window.matchMedia('(max-width: 780px)').matches) {
    const open = !document.body.classList.contains('sidebar-open');
    document.body.classList.toggle('sidebar-open', open);
    if (sidebarBackdrop) sidebarBackdrop.hidden = !open;
  } else {
    document.body.classList.toggle('sidebar-collapsed');
  }
}

function switchConversation(id) {
  if (id === ACTIVE_CONVERSATION_ID) {
    closeSidebarOnMobile();
    return;
  }
  const next = CONVERSATIONS.find(c => c.id === id);
  if (!next) return;
  const current = currentConversation();
  if (current) {
    current.messages = MEMORY.slice(-120);
    current.updatedAt = Date.now();
  }
  ACTIVE_CONVERSATION_ID = id;
  MEMORY = next.messages.slice(-120);
  localStorage.setItem(ACTIVE_CONVERSATION_KEY, id);
  localStorage.setItem('jarvis_memory', JSON.stringify(MEMORY));
  chat.replaceChildren();
  MEMORY.forEach(m =>
    add((m.role === 'user' ? 'YOU: ' : `${BOT_NAME}: `) + m.text, m.role === 'user' ? 'user' : 'ai')
  );
  document.body.classList.toggle('has-conversation', MEMORY.length > 0);
  renderHistoryList();
  scrollConversationToBottom();
  closeSidebarOnMobile();
}

function startNewConversation() {
  if (!MEMORY.length) {
    input?.focus();
    closeSidebarOnMobile();
    return;
  }
  const current = currentConversation();
  if (current) {
    current.messages = MEMORY.slice(-120);
    current.updatedAt = Date.now();
  }
  const fresh = { id: makeConversationId(), title: 'New chat', updatedAt: Date.now(), messages: [] };
  CONVERSATIONS.unshift(fresh);
  CONVERSATIONS = CONVERSATIONS.slice(0, 30);
  ACTIVE_CONVERSATION_ID = fresh.id;
  MEMORY = [];
  localStorage.setItem('jarvis_memory', '[]');
  localStorage.setItem(ACTIVE_CONVERSATION_KEY, ACTIVE_CONVERSATION_ID);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(CONVERSATIONS));
  chat.replaceChildren();
  document.body.classList.remove('has-conversation');
  chat.scrollTop = 0;
  if (conversationStage) conversationStage.scrollTop = 0;
  renderHistoryList();
  if (input) {
    input.value = '';
    input.style.height = 'auto';
    input.focus();
  }
}

function clearCurrentConversation() {
  MEMORY = [];
  const current = currentConversation();
  if (current) {
    current.messages = [];
    current.title = 'New chat';
    current.updatedAt = Date.now();
  }
  localStorage.setItem('jarvis_memory', '[]');
  localStorage.setItem(HISTORY_KEY, JSON.stringify(CONVERSATIONS));
  chat.replaceChildren();
  document.body.classList.remove('has-conversation');
  renderHistoryList();
}

function openSettings() {
  if (settingsPanel) settingsPanel.hidden = false;
  if (settingsScrim) settingsScrim.hidden = false;
  closeSidebarOnMobile();
  settingsClose?.focus();
}

function closeSettings() {
  if (settingsPanel) settingsPanel.hidden = true;
  if (settingsScrim) settingsScrim.hidden = true;
  if (window.matchMedia('(max-width: 780px)').matches && !document.body.classList.contains('sidebar-open')) {
    menuButton?.focus();
  }
}

function applyTheme(theme) {
  const chosen = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = chosen;
  localStorage.setItem('jarvis_theme', chosen);
  if (themeSelect) themeSelect.value = chosen;
}

renderHistoryList();
applyTheme(localStorage.getItem('jarvis_theme') || 'dark');
MEMORY.forEach(m =>
  add((m.role === 'user' ? 'YOU: ' : `${BOT_NAME}: `) + m.text, m.role === 'user' ? 'user' : 'ai')
);

// ===== 4. ATTACHMENTS (FILES & CAMERA) =====
let PENDING_ATTACHMENT = null;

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

// ===== 5. LIVE CAMERA CAPTURE =====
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
    alert('Could not access camera. Please allow camera permissions in your browser.');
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

// ===== 6. VOICE OUTPUT (TTS WITH ON/OFF SETTING) =====
const VOICE_STYLES = [
  { label: '1. JARVIS Classic (UK Deep)', lang: 'en-GB', pitch: 0.88, rate: 1.0 },
  { label: '2. JARVIS Tactical (US Crisp)', lang: 'en-US', pitch: 0.92, rate: 1.05 },
  { label: '3. FRIDAY Assistant (Female)', lang: 'en-GB', pitch: 1.12, rate: 1.02 },
  { label: '4. Indian English Male', lang: 'en-IN', pitch: 0.95, rate: 1.0 },
  { label: '5. Indian English Female', lang: 'en-IN', pitch: 1.15, rate: 1.02 },
  { label: '6. Calm Strategist', lang: 'en-US', pitch: 0.82, rate: 0.94 },
  { label: '7. Rapid Briefing', lang: 'en-US', pitch: 1.0, rate: 1.18 },
  { label: '8. Deep Command', lang: 'en-GB', pitch: 0.76, rate: 0.95 },
  { label: '9. Warm Companion', lang: 'en-US', pitch: 1.06, rate: 0.98 },
  { label: '10. Studio Narrator', lang: 'en-GB', pitch: 0.9, rate: 0.96 },
  { label: '11. Bright Assistant', lang: 'en-US', pitch: 1.18, rate: 1.06 },
  { label: '12. Australian Guide', lang: 'en-AU', pitch: 0.98, rate: 1.02 },
  { label: '13. Kannada Natural', lang: 'kn-IN', pitch: 1.0, rate: 0.98 },
  { label: '14. Hindi Natural', lang: 'hi-IN', pitch: 1.0, rate: 1.0 },
  { label: '15. Telugu Natural', lang: 'te-IN', pitch: 1.0, rate: 1.0 },
  { label: '16. Tamil Natural', lang: 'ta-IN', pitch: 1.0, rate: 1.0 },
  { label: '17. Malayalam Natural', lang: 'ml-IN', pitch: 1.0, rate: 1.0 },
  { label: '18. Midnight Low', lang: 'en-US', pitch: 0.72, rate: 0.92 },
  { label: '19. Energetic Host', lang: 'en-US', pitch: 1.14, rate: 1.12 },
  { label: '20. Neutral System', lang: 'en-US', pitch: 1.0, rate: 1.0 }
];

if (voiceSelect) {
  VOICE_STYLES.forEach((v, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = v.label;
    voiceSelect.appendChild(opt);
  });
  const savedIdx = localStorage.getItem(VOICE_INDEX_KEY) || '0';
  voiceSelect.value = savedIdx;
  voiceSelect.addEventListener('change', () => {
    localStorage.setItem(VOICE_INDEX_KEY, voiceSelect.value);
  });
}

function speak(text, forceTest = false) {
  if (!forceTest && !VOICE_OUTPUT_ENABLED) return;
  if (!('speechSynthesis' in window)) return;
  const clean = String(text || '')
    .replace(/\[\[PHOTO:[^\]]+\]\]/gi, '')
    .replace(/[*#_`]/g, '')
    .trim();
  if (!clean) return;

  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(clean);
  const styleIdx = Number(voiceSelect?.value || 0);
  const style = VOICE_STYLES[styleIdx] || VOICE_STYLES[0];
  const voices = window.speechSynthesis.getVoices();

  const targetLang = SELECTED_LANG !== 'en-IN' ? SELECTED_LANG : style.lang;
  const matchedVoice =
    voices.find(v => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
    voices.find(v => v.lang.toLowerCase().startsWith(targetLang.split('-')[0].toLowerCase()));

  if (matchedVoice) utter.voice = matchedVoice;
  utter.lang = targetLang;
  utter.pitch = style.pitch;
  utter.rate = style.rate;
  window.speechSynthesis.speak(utter);
}

voiceAssistantToggle?.addEventListener('change', () => {
  VOICE_OUTPUT_ENABLED = voiceAssistantToggle.checked;
  localStorage.setItem(VOICE_ENABLED_KEY, String(VOICE_OUTPUT_ENABLED));
  if (!VOICE_OUTPUT_ENABLED && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
});

testVoiceBtn?.addEventListener('click', () => {
  speak(`Systems online and ready, ${USER_NAME}.`, true);
});

// ===== 7. SPEAKER VOICEPRINT LOCK & SPEECH RECOGNITION =====
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const VOICEPRINT_KEY = 'jarvis_boss_voiceprint_v2';
let BOSS_VOICEPRINT = null;
try {
  const savedVp = JSON.parse(localStorage.getItem(VOICEPRINT_KEY) || 'null');
  if (savedVp && typeof savedVp.msPerChar === 'number') {
    BOSS_VOICEPRINT = savedVp;
  }
} catch (e) {}

let isEnrolling = false;
let wakeEnabled = true;
let wakeRecognition = null;

function updateVoiceLockUI() {
  if (!voiceLockStatus) return;
  if (BOSS_VOICEPRINT) {
    const pitchLabel = BOSS_VOICEPRINT.pitchHz ? ` · ${Math.round(BOSS_VOICEPRINT.pitchHz)} Hz` : '';
    voiceLockStatus.textContent = `Locked to ${USER_NAME}'s Voice${pitchLabel}`;
    voiceLockStatus.style.color = '#6ba4ff';
    if (resetVoiceLockBtn) resetVoiceLockBtn.hidden = false;
  } else {
    voiceLockStatus.textContent = 'Unlocked (Responds to any voice)';
    voiceLockStatus.style.color = '#2e7dff';
    if (resetVoiceLockBtn) resetVoiceLockBtn.hidden = true;
  }
}
updateVoiceLockUI();

function verifyIsBossSpeaking(transcript, durationMs, confidence) {
  if (!BOSS_VOICEPRINT) return true;
  const clean = String(transcript || '').trim();
  if (!clean) return false;
  if (typeof confidence === 'number' && confidence > 0 && confidence < 0.58) return false;
  const msPerChar = durationMs / Math.max(1, clean.length);
  const ratio = Math.abs(msPerChar - BOSS_VOICEPRINT.msPerChar) / Math.max(40, BOSS_VOICEPRINT.msPerChar);
  return ratio <= 0.75;
}

function stopWakeListener() {
  if (wakeRecognition) {
    try { wakeRecognition.onend = null; wakeRecognition.stop(); } catch (e) {}
    wakeRecognition = null;
  }
  document.body.classList.remove('wake-active');
}

function startWakeListener() {
  if (!SpeechRecognition || !wakeEnabled || isEnrolling) return;
  stopWakeListener();
  try {
    const rec = new SpeechRecognition();
    rec.lang = SELECTED_LANG;
    rec.continuous = true;
    rec.interimResults = false;
    let speechStart = Date.now();
    rec.onspeechstart = () => { speechStart = Date.now(); };
    rec.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      if (!last || !last.isFinal) return;
      const transcript = last[0].transcript.trim();
      const confidence = last[0].confidence;
      const duration = Date.now() - speechStart;

      if (!verifyIsBossSpeaking(transcript, duration, confidence)) return;

      if (/\bjarvis\b/i.test(transcript)) {
        const command = transcript.replace(/^.*?\bjarvis\b[,:\s]*/i, '').trim();
        if (command) {
          handleSend(command);
        } else {
          speak(`Yes, ${USER_NAME}?`);
        }
      }
    };
    rec.onend = () => {
      if (wakeEnabled && !isEnrolling) setTimeout(startWakeListener, 400);
    };
    rec.start();
    wakeRecognition = rec;
    document.body.classList.add('wake-active');
  } catch (e) {}
}

wakeBtn?.addEventListener('click', () => {
  wakeEnabled = !wakeEnabled;
  wakeBtn.classList.toggle('active', wakeEnabled);
  if (wakeStatus) {
    wakeStatus.textContent = wakeEnabled ? 'WAKE: ON' : 'WAKE: OFF';
    wakeStatus.style.color = wakeEnabled ? '#3b82f6' : 'var(--muted)';
  }
  if (wakeEnabled) startWakeListener();
  else stopWakeListener();
});

enrollVoiceBtn?.addEventListener('click', () => {
  if (isEnrolling || !SpeechRecognition) return;
  stopWakeListener();
  isEnrolling = true;
  enrollVoiceBtn.disabled = true;
  enrollVoiceBtn.textContent = '🔵 Say: "Jarvis, it\'s Boss"...';
  if (voiceLockStatus) {
    voiceLockStatus.textContent = 'Listening for your voice... Speak now!';
    voiceLockStatus.style.color = '#2e7dff';
  }

  const rec = new SpeechRecognition();
  rec.lang = SELECTED_LANG;
  const startTime = Date.now();
  rec.onresult = (e) => {
    const text = e.results[0][0].transcript.trim();
    const duration = Math.max(500, Date.now() - startTime);
    BOSS_VOICEPRINT = { msPerChar: duration / Math.max(1, text.length), sample: text };
    localStorage.setItem(VOICEPRINT_KEY, JSON.stringify(BOSS_VOICEPRINT));
    updateVoiceLockUI();
  };
  rec.onend = () => {
    isEnrolling = false;
    enrollVoiceBtn.disabled = false;
    enrollVoiceBtn.textContent = '🎙️ Record My Voice (3s)';
    updateVoiceLockUI();
    if (wakeEnabled) startWakeListener();
  };
  rec.start();
});

resetVoiceLockBtn?.addEventListener('click', () => {
  BOSS_VOICEPRINT = null;
  localStorage.removeItem(VOICEPRINT_KEY);
  updateVoiceLockUI();
});

// Single-shot Mic Button
micBtn?.addEventListener('click', () => {
  if (!SpeechRecognition) {
    alert('Speech recognition is not supported in this browser.');
    return;
  }
  stopWakeListener();
  const rec = new SpeechRecognition();
  rec.lang = SELECTED_LANG;
  micBtn.classList.add('listening');
  rec.onresult = (e) => {
    const text = e.results[0][0].transcript.trim();
    if (text) handleSend(text);
  };
  rec.onend = () => {
    micBtn.classList.remove('listening');
    if (wakeEnabled) startWakeListener();
  };
  rec.start();
});

// ===== 8. SEND MESSAGE HANDLER =====
async function handleSend(overrideText = null) {
  const rawText = overrideText !== null ? String(overrideText) : (input?.value || '');
  const trimmed = rawText.trim();
  const attachment = PENDING_ATTACHMENT;

  if (!trimmed && !attachment) return;

  if (input && overrideText === null) {
    input.value = '';
    input.style.height = 'auto';
  }
  setAttachment(null);

  const displayMsg = trimmed || `Analyze ${attachment.name}`;
  add(`YOU: ${displayMsg}`, 'user', attachment);

  let promptForModel = displayMsg;
  if (attachment?.textContent) {
    promptForModel = `[Attached File: ${attachment.name}]\n${attachment.textContent}\n\nUser request: ${displayMsg}`;
  }

  MEMORY.push({ role: 'user', text: promptForModel });
  saveMemory();

  const aiBubble = add(`${BOT_NAME}: ...`, 'ai');
  setThinking(true, `${BOT_NAME} is processing for ${USER_NAME}...`);

  try {
    const reply = await requestGeminiReply(
      promptForModel,
      attachment?.inlineData || null,
      (statusMsg) => setThinking(true, statusMsg)
    );
    setReply(aiBubble, `${BOT_NAME}: ${reply}`);
    MEMORY.push({ role: 'model', text: reply });
    saveMemory();
    speak(reply);
  } catch (err) {
    const errMsg = err?.message || 'Something went wrong.';
    setReply(aiBubble, `${BOT_NAME}: ⚠️ ${errMsg}`);
  } finally {
    setThinking(false);
  }
}

sendBtn?.addEventListener('click', () => handleSend());
input?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleSend();
  }
});
input?.addEventListener('input', () => {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 180) + 'px';
});

// Suggested Prompt Cards
document.querySelectorAll('.prompt-card').forEach(card => {
  card.addEventListener('click', () => {
    const p = card.dataset.prompt;
    if (p) handleSend(p);
  });
});

// Navigation & Settings Events
menuButton?.addEventListener('click', toggleSidebar);
sidebarToggle?.addEventListener('click', toggleSidebar);
sidebarBackdrop?.addEventListener('click', closeSidebarOnMobile);
newChatBtn?.addEventListener('click', startNewConversation);
clearBtn?.addEventListener('click', clearCurrentConversation);
clearMemorySetting?.addEventListener('click', () => {
  clearCurrentConversation();
  closeSettings();
});
settingsOpen?.addEventListener('click', openSettings);
topbarSettingsBtn?.addEventListener('click', openSettings);
settingsClose?.addEventListener('click', closeSettings);
settingsScrim?.addEventListener('click', closeSettings);

languageSelect?.addEventListener('change', () => {
  SELECTED_LANG = languageSelect.value;
  localStorage.setItem(LANGUAGE_KEY, SELECTED_LANG);
  if (wakeEnabled) startWakeListener();
});

themeSelect?.addEventListener('change', () => {
  applyTheme(themeSelect.value);
});

if (wakeEnabled) startWakeListener();
