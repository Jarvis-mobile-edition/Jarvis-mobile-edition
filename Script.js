// ===== 1. API KEY, AUTO-DISCOVERY MODEL ENGINE & LANGUAGE CONFIG =====
const FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite'
];

let DISCOVERED_MODELS = [];

const USER_NAME = 'Boss';
const BOT_NAME = 'JARVIS';
const LANGUAGE_KEY = 'jarvis_selected_language_v9';
const VOICE_ENABLED_KEY = 'jarvis_voice_output_enabled_v1';
const SEARCH_ENABLED_KEY = 'jarvis_web_search_enabled_v1';
const WAKEUP_GREETING_KEY = 'jarvis_wakeup_greeting_v1';
const PERSONAL_INTEL_KEY = 'jarvis_personal_intel_v1';
const VOICE_INDEX_KEY = 'jarvis_selected_voice_index_v1';
const MODEL_KEY = 'jarvis_selected_model_v9';

// Clean legacy storage keys
try {
  [
    'jarvis_selected_language_v1',
    'jarvis_selected_language_v2',
    'jarvis_selected_language_v5',
    'jarvis_selected_language_v7',
    'jarvis_selected_language_v8',
    'jarvis_language',
    'jarvis_selected_model_v1',
    'jarvis_selected_model_v7',
    'jarvis_selected_model_v8'
  ].forEach(function (k) { localStorage.removeItem(k); });
} catch (e) {}

const LANGUAGES = {
  'en-IN': {
    label: 'English',
    promptRule: 'CRITICAL RULE: You MUST respond 100% in English ONLY. Never write in Kannada, Telugu, Hindi, Tamil, or Malayalam script under any circumstances. Address the user as ' + USER_NAME + '.'
  },
  'kn-IN': {
    label: 'Kannada',
    promptRule: 'Reply clearly in natural spoken Kannada (ಕನ್ನಡ script), addressing the user as ' + USER_NAME + '.'
  },
  'hi-IN': {
    label: 'Hindi',
    promptRule: 'Reply clearly in natural Hindi (हिन्दी script), addressing the user as ' + USER_NAME + '.'
  },
  'te-IN': {
    label: 'Telugu',
    promptRule: 'Reply clearly in natural Telugu (తెలుగు script), addressing the user as ' + USER_NAME + '.'
  },
  'ta-IN': {
    label: 'Tamil',
    promptRule: 'Reply clearly in natural Tamil (தமிழ் script), addressing the user as ' + USER_NAME + '.'
  },
  'ml-IN': {
    label: 'Malayalam',
    promptRule: 'Reply clearly in natural Malayalam (മലയാളം script), addressing the user as ' + USER_NAME + '.'
  }
};

let SELECTED_LANG = localStorage.getItem(LANGUAGE_KEY) || 'en-IN';
if (!LANGUAGES[SELECTED_LANG]) SELECTED_LANG = 'en-IN';
localStorage.setItem(LANGUAGE_KEY, SELECTED_LANG);

let SELECTED_MODEL = localStorage.getItem(MODEL_KEY) || 'auto';
let VOICE_OUTPUT_ENABLED = localStorage.getItem(VOICE_ENABLED_KEY) !== 'false';
let WEB_SEARCH_ENABLED = localStorage.getItem(SEARCH_ENABLED_KEY) !== 'false';
let WAKEUP_GREETING_ENABLED = localStorage.getItem(WAKEUP_GREETING_KEY) !== 'false';
let PERSONAL_INTEL_ENABLED = localStorage.getItem(PERSONAL_INTEL_KEY) !== 'false';
let ACTIVE_TOOL_MODE = null;

const TOOL_MODE_INSTRUCTIONS = {
  'create-images': 'ACTIVE TOOL — CREATE IMAGES: Describe the visual concept vividly and include 1 to 2 [[PHOTO: clean 2-4 word search subject in English]] tags so realistic high-resolution photos render immediately on screen.',
  'create-videos': 'ACTIVE TOOL — CREATE VIDEOS: Write a complete cinematic video concept including scene-by-scene visual shots, camera angles, narration/dialogue, and pacing cues to bring ' + USER_NAME + "'s idea to life.",
  'create-music': 'ACTIVE TOOL — CREATE MUSIC: Compose original song lyrics, chord progression, tempo (BPM), and instrument arrangement tailored to ' + USER_NAME + "'s request.",
  'canvas': 'ACTIVE TOOL — CANVAS: Produce clean, complete, production-ready code, structured writing, or slide-by-slide presentation outlines inside well-organized Markdown headings and fenced code blocks.',
  'deep-research': 'ACTIVE TOOL — DEEP RESEARCH: Deliver a comprehensive, structured executive report with an Executive Summary, Key Findings, Detailed Breakdown, and Actionable Recommendations.',
  'guided-learning': 'ACTIVE TOOL — GUIDED LEARNING: Teach step-by-step like an encouraging tutor—break concepts into clear stages, give an example, and end with a quick practice check for ' + USER_NAME + '.'
};

function getSystemInstruction() {
  const langRule = (LANGUAGES[SELECTED_LANG] || LANGUAGES['en-IN']).promptRule;
  const nowStr = new Date().toLocaleString('en-IN', { dateStyle: 'full', timeStyle: 'short' });
  const toolRule = (ACTIVE_TOOL_MODE && TOOL_MODE_INSTRUCTIONS[ACTIVE_TOOL_MODE.id])
    ? '\n' + TOOL_MODE_INSTRUCTIONS[ACTIVE_TOOL_MODE.id] + '\n'
    : '';
  const personalRule = PERSONAL_INTEL_ENABLED
    ? 'Personalize advice warmly for ' + USER_NAME + ' when helpful.'
    : 'Keep answers objective and neutral without personalizing.';

  return (
    'You are ' + BOT_NAME + ', an advanced personal AI assistant like ChatGPT and Gemini built for ' + USER_NAME + '. Current date and time: ' + nowStr + '.\n' +
    langRule + '\n' + personalRule + '\n' + toolRule + '\n' +
    'RESPONSE GUIDELINES:\n' +
    '1. Answer ANY question accurately, clearly, and thoroughly using clean Markdown formatting (headings with ###, bullet lists with *, bold text with **, and fenced code blocks ```lang ... ```). Use Google Search grounding whenever real-time facts, news, prices, sports scores, or current info are needed.\n' +
    '2. Always include a concise, practical **Pro Tip** or **Smart Suggestion**.\n' +
    '3. REALISTIC PHOTOS (ONLY WHEN REQUESTED): ONLY output [[PHOTO: clean 2-4 word search subject in English]] when ' + USER_NAME + " EXPLICITLY asks to see, show, get, or create a photo, picture, image, or wallpaper, OR when 'Create images' mode is active. NEVER output [[PHOTO: ...]] for normal questions, greetings, explanations, or general search.\n" +
    '4. FOLLOW-UP SUGGESTIONS: At the end of your reply, include 2 short clickable follow-up prompts formatted strictly as [[SUGGEST: short follow-up prompt]].'
  );
}

let API_KEY = (localStorage.getItem('jarvis_key') || '').trim();
function promptForApiKey(force) {
  if (!force && API_KEY) return API_KEY;
  const entered = window.prompt('Welcome ' + USER_NAME + '! Enter your Gemini API Key (starts with AIza...):', API_KEY || '');
  if (entered && entered.trim()) {
    API_KEY = entered.trim();
    localStorage.setItem('jarvis_key', API_KEY);
    DISCOVERED_MODELS = [];
  }
  return API_KEY;
}

// Auto-discover active Gemini models for the user's API key so we never hit a 404 model error
async function discoverActiveModels(cleanKey) {
  if (DISCOVERED_MODELS.length > 0) return DISCOVERED_MODELS;
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(cleanKey));
    if (!res.ok) return FALLBACK_MODELS;
    const data = await res.json();
    const models = Array.isArray(data && data.models) ? data.models : [];
    const usable = models
      .filter(function (m) {
        const methods = m && m.supportedGenerationMethods;
        const name = (m && m.name) || '';
        return Array.isArray(methods) &&
          methods.indexOf('generateContent') !== -1 &&
          /gemini/i.test(name) &&
          !/embedding|imagen|veo|aqa|vision-only|tts|live/i.test(name);
      })
      .map(function (m) { return m.name.replace(/^models\//, ''); });

    // Sort newest flash models first
    usable.sort(function (a, b) {
      const score = function (id) {
        if (/gemini-3|gemini-4/i.test(id) && /flash/i.test(id)) return 100;
        if (/gemini-2\.5-flash$/i.test(id)) return 90;
        if (/gemini-2\.5-flash-lite/i.test(id)) return 85;
        if (/gemini-2\.0-flash$/i.test(id)) return 80;
        if (/flash/i.test(id)) return 70;
        if (/pro/i.test(id)) return 60;
        return 10;
      };
      return score(b) - score(a);
    });

    if (usable.length > 0) {
      DISCOVERED_MODELS = usable.slice(0, 6);
      return DISCOVERED_MODELS;
    }
  } catch (e) {}
  return FALLBACK_MODELS;
}

function extractGeminiText(data) {
  const candidates = data && data.candidates;
  const parts = candidates && candidates[0] && candidates[0].content && candidates[0].content.parts;
  if (Array.isArray(parts)) {
    const text = parts
      .map(function (p) { return (p && typeof p.text === 'string') ? p.text : ''; })
      .join('\n')
      .trim();
    if (text) return text;
  }
  if (data && typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  return '';
}

function extractGroundingSources(data) {
  const candidates = data && data.candidates;
  const meta = candidates && candidates[0] && candidates[0].groundingMetadata;
  const chunks = meta && meta.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = {};
  const sources = [];
  chunks.forEach(function (c) {
    const uri = c && c.web && c.web.uri;
    const title = (c && c.web && c.web.title) || uri;
    if (uri && !seen[uri]) {
      seen[uri] = true;
      sources.push({ title: title, uri: uri });
    }
  });
  return sources.slice(0, 5);
}

// Live Web Search Helper (Wikipedia Search API fallback)
async function fetchLiveWebContext(query) {
  const cleanQ = String(query || '').replace(/\[Respond strictly in English\]/gi, '').trim();
  if (!cleanQ) return { contextText: '', fallbackSources: [] };

  const fallbackSources = [];
  const snippets = [];

  try {
    const wikiUrl = 'https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(cleanQ) + '&srlimit=3&utf8=&format=json&origin=*';
    const res = await fetch(wikiUrl);
    if (res.ok) {
      const data = await res.json();
      const results = (data && data.query && data.query.search) || [];
      results.forEach(function (item) {
        const plainSnippet = String(item.snippet || '').replace(/<[^>]+>/g, '');
        snippets.push('- ' + item.title + ': ' + plainSnippet);
        fallbackSources.push({
          title: item.title,
          uri: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(item.title.replace(/\s+/g, '_'))
        });
      });
    }
  } catch (e) {}

  return {
    contextText: snippets.length ? '\n[Live Reference Results for "' + cleanQ + '":\n' + snippets.join('\n') + ']\n' : '',
    fallbackSources: fallbackSources
  };
}

async function callGeminiModel(model, contents, systemInstruction, useGoogleSearch, timeoutMs) {
  const cleanKey = (API_KEY || '').trim();
  if (!cleanKey) {
    throw new Error('Gemini API key is missing. Click Settings → Update Gemini API Key.');
  }

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(function () { controller.abort(); }, timeoutMs || 22000) : null;

  const payload = { contents: contents };
  if (systemInstruction) {
    payload.systemInstruction = { parts: [{ text: systemInstruction }] };
  }
  if (useGoogleSearch) {
    payload.tools = [{ google_search: {} }];
  }

  try {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(cleanKey);
    const fetchOpts = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    };
    if (controller) fetchOpts.signal = controller.signal;

    const response = await fetch(url, fetchOpts);
    const data = await response.json().catch(function () { return {}; });

    if (!response.ok || (data && data.error)) {
      const msg = (data && data.error && data.error.message) || ('Gemini request failed (' + response.status + ').');
      const err = new Error(msg);
      err.status = response.status;
      throw err;
    }

    const reply = extractGeminiText(data);
    if (!reply) {
      throw new Error('Gemini returned an empty response.');
    }
    return { reply: reply, sources: extractGroundingSources(data) };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('Request timed out. Please try again.');
    }
    throw err;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function requestGeminiReply(userText, attachmentPart, onStatus) {
  let cleanKey = (API_KEY || '').trim();
  if (!cleanKey) {
    cleanKey = promptForApiKey(true);
    if (!cleanKey) {
      throw new Error('Gemini API key is required. Tap Settings → Update Gemini API Key.');
    }
  }

  const filteredHistory = MEMORY.slice(-16).filter(function (m) {
    if (SELECTED_LANG === 'en-IN' && /[\u0900-\u0D7F]/.test(m.text)) {
      return false;
    }
    return true;
  });

  const historySlice = filteredHistory.map(function (m) {
    return {
      role: m.role === 'model' ? 'model' : 'user',
      parts: [{ text: m.text }]
    };
  });

  const currentParts = [];
  if (userText && userText.trim()) {
    const prefix = SELECTED_LANG === 'en-IN' ? '[Respond strictly in English] ' : '';
    currentParts.push({ text: prefix + userText.trim() });
  }
  if (attachmentPart) {
    currentParts.push(attachmentPart);
  }
  if (!currentParts.length) {
    currentParts.push({ text: 'Analyze this attachment and explain clearly in English.' });
  }

  const contents = historySlice.concat([{ role: 'user', parts: currentParts }]);
  const sysInstruction = getSystemInstruction();

  const discovered = await discoverActiveModels(cleanKey);
  const candidatePool = [];
  if (SELECTED_MODEL && SELECTED_MODEL !== 'auto') {
    candidatePool.push(SELECTED_MODEL);
  }
  discovered.concat(FALLBACK_MODELS).forEach(function (m) {
    if (candidatePool.indexOf(m) === -1) candidatePool.push(m);
  });

  const wantsSearch = WEB_SEARCH_ENABLED && !attachmentPart;
  let lastError = null;

  for (let i = 0; i < candidatePool.length; i++) {
    const model = candidatePool[i];
    if (wantsSearch) {
      try {
        if (typeof onStatus === 'function') onStatus(BOT_NAME + ' is searching the web (' + model + ')...');
        return await callGeminiModel(model, contents, sysInstruction, true, 22000);
      } catch (searchErr) {
        lastError = searchErr;
        if (searchErr && (searchErr.status === 400 || searchErr.status === 401 || searchErr.status === 403)) {
          if (/api key/i.test(searchErr.message)) throw searchErr;
        }
        // Fallback: fetch live Wikipedia context + run standard generateContent without grounding tool
        try {
          if (typeof onStatus === 'function') onStatus(BOT_NAME + ' is gathering live web results...');
          const liveRef = await fetchLiveWebContext(userText);
          const enrichedParts = currentParts.slice();
          if (liveRef.contextText && enrichedParts[0] && enrichedParts[0].text) {
            enrichedParts[0] = { text: enrichedParts[0].text + liveRef.contextText };
          }
          const fallbackRes = await callGeminiModel(
            model,
            historySlice.concat([{ role: 'user', parts: enrichedParts }]),
            sysInstruction,
            false,
            22000
          );
          return {
            reply: fallbackRes.reply,
            sources: fallbackRes.sources.length ? fallbackRes.sources : liveRef.fallbackSources
          };
        } catch (innerErr) {
          lastError = innerErr;
        }
      }
    } else {
      try {
        if (typeof onStatus === 'function') onStatus(BOT_NAME + ' is thinking (' + model + ')...');
        return await callGeminiModel(model, contents, sysInstruction, false, 22000);
      } catch (err) {
        lastError = err;
        if (err && (err.status === 400 || err.status === 401 || err.status === 403)) {
          if (/api key/i.test(err.message)) throw err;
        }
      }
    }
  }

  throw lastError || new Error('Unable to reach Gemini. Check your API key or internet connection.');
}

// ===== 2. MEMORY & UI REFERENCES =====
let MEMORY = [];
try {
  const storedMemory = JSON.parse(localStorage.getItem('jarvis_memory') || '[]');
  if (Array.isArray(storedMemory)) {
    MEMORY = storedMemory.filter(function (m) {
      return m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string';
    });
  } else {
    localStorage.removeItem('jarvis_memory');
  }
} catch (e) {
  localStorage.removeItem('jarvis_memory');
}

const chat = document.getElementById('chat');
const conversationStage = document.getElementById('conversation-stage');
const scrollBottomBtn = document.getElementById('scroll-bottom-btn');
const input = document.getElementById('msg');
const sendBtn = document.getElementById('send');
const clearBtn = document.getElementById('clear-btn');
const newChatBtn = document.getElementById('new-chat');
const plusBtn = document.getElementById('plus-btn');
const plusSheet = document.getElementById('plus-sheet');
const plusScrim = document.getElementById('plus-scrim');
const tilePhotos = document.getElementById('tile-photos');
const tileCamera = document.getElementById('tile-camera');
const tileAvatar = document.getElementById('tile-avatar');
const tileFiles = document.getElementById('tile-files');
const photoInput = document.getElementById('photo-input');
const fileInput = document.getElementById('file-input');
const activeModeBar = document.getElementById('active-mode-bar');
const activeModeLabel = document.getElementById('active-mode-label');
const activeModeClear = document.getElementById('active-mode-clear');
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
const modelSelect = document.getElementById('model-select');
const languageSelect = document.getElementById('language-select');
const themeSelect = document.getElementById('theme-select');
const voiceSelect = document.getElementById('voice-select');
const webSearchToggle = document.getElementById('web-search-toggle');
const voiceAssistantToggle = document.getElementById('voice-assistant-toggle');
const voicePillBtn = document.getElementById('voice-pill-btn');
const voicePillLabel = document.getElementById('voice-pill-label');
const wakeupGreetingToggle = document.getElementById('wakeup-greeting-toggle');
const personalIntelToggle = document.getElementById('personal-intel-toggle');
const testVoiceBtn = document.getElementById('test-voice-btn');
const changeApiKeyBtn = document.getElementById('change-api-key-btn');
const clearMemorySetting = document.getElementById('clear-memory-setting');
const thinkingStatus = document.getElementById('thinking-status');
const thinkingLabel = document.getElementById('thinking-label');
const welcomeGreeting = document.getElementById('welcome-greeting');
const welcomeTip = document.getElementById('welcome-tip');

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

if (modelSelect) {
  const validOption = Array.from(modelSelect.options).some(function (o) { return o.value === SELECTED_MODEL; });
  modelSelect.value = validOption ? SELECTED_MODEL : 'auto';
}
if (languageSelect) languageSelect.value = SELECTED_LANG;
if (webSearchToggle) webSearchToggle.checked = WEB_SEARCH_ENABLED;
if (wakeupGreetingToggle) wakeupGreetingToggle.checked = WAKEUP_GREETING_ENABLED;
if (personalIntelToggle) personalIntelToggle.checked = PERSONAL_INTEL_ENABLED;

function syncVoiceToggleUI() {
  if (voiceAssistantToggle) voiceAssistantToggle.checked = VOICE_OUTPUT_ENABLED;
  if (voicePillBtn) voicePillBtn.classList.toggle('on', VOICE_OUTPUT_ENABLED);
  if (voicePillLabel) voicePillLabel.textContent = VOICE_OUTPUT_ENABLED ? 'VOICE: ON' : 'VOICE: OFF';
  if (!VOICE_OUTPUT_ENABLED) {
    stopSpeaking();
  }
}

function setVoiceEnabled(enabled) {
  VOICE_OUTPUT_ENABLED = Boolean(enabled);
  localStorage.setItem(VOICE_ENABLED_KEY, String(VOICE_OUTPUT_ENABLED));
  syncVoiceToggleUI();
}

syncVoiceToggleUI();

if (voiceAssistantToggle) {
  voiceAssistantToggle.addEventListener('change', function () {
    setVoiceEnabled(voiceAssistantToggle.checked);
  });
}
if (voicePillBtn) {
  voicePillBtn.addEventListener('click', function () {
    setVoiceEnabled(!VOICE_OUTPUT_ENABLED);
  });
}
if (webSearchToggle) {
  webSearchToggle.addEventListener('change', function () {
    WEB_SEARCH_ENABLED = webSearchToggle.checked;
    localStorage.setItem(SEARCH_ENABLED_KEY, String(WEB_SEARCH_ENABLED));
  });
}
if (personalIntelToggle) {
  personalIntelToggle.addEventListener('change', function () {
    PERSONAL_INTEL_ENABLED = personalIntelToggle.checked;
    localStorage.setItem(PERSONAL_INTEL_KEY, String(PERSONAL_INTEL_ENABLED));
  });
}
if (modelSelect) {
  modelSelect.addEventListener('change', function () {
    SELECTED_MODEL = modelSelect.value;
    localStorage.setItem(MODEL_KEY, SELECTED_MODEL);
  });
}
if (changeApiKeyBtn) {
  changeApiKeyBtn.addEventListener('click', function () {
    promptForApiKey(true);
  });
}

// ===== 3. GEMINI-STYLE "+" ACTION SHEET & TOOL MODES =====
function openPlusSheet() {
  if (plusSheet) plusSheet.hidden = false;
  if (plusScrim) plusScrim.hidden = false;
  if (plusBtn) plusBtn.classList.add('open');
}

function closePlusSheet() {
  if (plusSheet) plusSheet.hidden = true;
  if (plusScrim) plusScrim.hidden = true;
  if (plusBtn) plusBtn.classList.remove('open');
}

if (plusBtn) {
  plusBtn.addEventListener('click', function () {
    if (plusSheet && plusSheet.hidden) openPlusSheet();
    else closePlusSheet();
  });
}
if (plusScrim) plusScrim.addEventListener('click', closePlusSheet);

function setToolMode(modeObj) {
  ACTIVE_TOOL_MODE = modeObj;
  document.querySelectorAll('.tool-row').forEach(function (row) {
    row.classList.toggle('selected', Boolean(modeObj && row.dataset.toolMode === modeObj.id));
  });
  if (!modeObj) {
    if (activeModeBar) activeModeBar.hidden = true;
    if (input) input.placeholder = 'Ask J.A.R.V.I.S anything, Boss...';
    return;
  }
  if (activeModeLabel) activeModeLabel.textContent = '✦ ' + modeObj.label;
  if (activeModeBar) activeModeBar.hidden = false;
  if (input && modeObj.placeholder) {
    input.placeholder = modeObj.placeholder;
    input.focus();
  }
}

if (activeModeClear) {
  activeModeClear.addEventListener('click', function () { setToolMode(null); });
}

document.querySelectorAll('.tool-row').forEach(function (row) {
  row.addEventListener('click', function () {
    setToolMode({
      id: row.dataset.toolMode,
      label: row.dataset.toolLabel,
      placeholder: row.dataset.placeholder
    });
    closePlusSheet();
  });
});

if (tilePhotos) {
  tilePhotos.addEventListener('click', function () {
    closePlusSheet();
    if (photoInput) photoInput.click();
  });
}
if (tileCamera) {
  tileCamera.addEventListener('click', function () {
    closePlusSheet();
    startCamera();
  });
}
if (tileFiles) {
  tileFiles.addEventListener('click', function () {
    closePlusSheet();
    if (fileInput) fileInput.click();
  });
}
if (tileAvatar) {
  tileAvatar.addEventListener('click', function () {
    closePlusSheet();
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(256, 220, 30, 256, 256, 256);
    grad.addColorStop(0, '#2e7dff');
    grad.addColorStop(0.55, '#0f2854');
    grad.addColorStop(1, '#060a14');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(107, 164, 255, 0.7)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(256, 256, 185, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(256, 256, 145, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#eef3fa';
    ctx.font = 'bold 44px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('J.A.R.V.I.S', 256, 250);
    ctx.fillStyle = '#6ba4ff';
    ctx.font = '600 18px Inter, system-ui, sans-serif';
    ctx.fillText('BOSS EDITION · AVATAR', 256, 288);

    const dataUrl = canvas.toDataURL('image/png');
    const base64 = dataUrl.split(',')[1];
    setAttachment({
      name: 'JARVIS_Boss_Avatar.png',
      mimeType: 'image/png',
      inlineData: { inlineData: { mimeType: 'image/png', data: base64 } },
      previewUrl: dataUrl
    });
    if (input) {
      input.value = 'Create a custom futuristic avatar profile description and style ideas for this avatar.';
      input.focus();
    }
  });
}

// Initialize Blue Core Orb
(function initOrb() {
  const container = document.getElementById('jarvis-core-container');
  if (container && window.Orbs) {
    try {
      new window.Orbs(container, {
        color: '#2e7dff',
        secondaryColor: '#6ba4ff',
        speed: 1.5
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
      .filter(function (c) { return c && typeof c.id === 'string' && Array.isArray(c.messages); })
      .map(function (c) {
        return {
          id: c.id,
          title: c.title,
          updatedAt: c.updatedAt,
          messages: c.messages.filter(function (m) {
            return m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string';
          })
        };
      });
  }
} catch (e) {
  localStorage.removeItem(HISTORY_KEY);
}

function makeConversationId() {
  return 'chat_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

function conversationTitle(messages) {
  const first = (messages || []).find(function (m) { return m && m.role === 'user' && typeof m.text === 'string'; });
  return first ? (first.text.replace(/\s+/g, ' ').trim().slice(0, 42) || 'New chat') : 'New chat';
}

let ACTIVE_CONVERSATION_ID = localStorage.getItem(ACTIVE_CONVERSATION_KEY) || '';
let initialConversation = CONVERSATIONS.find(function (c) { return c.id === ACTIVE_CONVERSATION_ID; });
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
  return CONVERSATIONS.find(function (c) { return c.id === ACTIVE_CONVERSATION_ID; });
}

function saveMemory() {
  localStorage.setItem('jarvis_memory', JSON.stringify(MEMORY));
  const current = currentConversation();
  if (current) {
    current.messages = MEMORY.slice(-120);
    current.updatedAt = Date.now();
    current.title = conversationTitle(current.messages) || current.title || 'New chat';
    CONVERSATIONS.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    CONVERSATIONS = CONVERSATIONS.slice(0, 30);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(CONVERSATIONS));
    localStorage.setItem(ACTIVE_CONVERSATION_KEY, ACTIVE_CONVERSATION_ID);
    renderHistoryList();
  }
}

// ===== 4. MARKDOWN RENDERER + REALISTIC PHOTOS + SEARCH SOURCES =====
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInlineMarkdown(text) {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

function renderRichMarkdown(container, rawText) {
  container.replaceChildren();
  const text = String(rawText || '').trim();
  if (!text) return;

  const segments = text.split(/(```[\s\S]*?```)/g);
  segments.forEach(function (seg) {
    if (!seg) return;
    if (seg.startsWith('```') && seg.endsWith('```')) {
      const inner = seg.slice(3, -3);
      const firstNewline = inner.indexOf('\n');
      const lang = firstNewline > -1 ? (inner.slice(0, firstNewline).trim() || 'code') : 'code';
      const codeBody = firstNewline > -1 ? inner.slice(firstNewline + 1) : inner;

      const wrap = document.createElement('div');
      wrap.className = 'code-block-wrap';

      const head = document.createElement('div');
      head.className = 'code-block-head';
      const langSpan = document.createElement('span');
      langSpan.textContent = lang;

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'code-copy-btn';
      copyBtn.textContent = 'Copy code';
      copyBtn.addEventListener('click', function () {
        if (navigator.clipboard) navigator.clipboard.writeText(codeBody);
        copyBtn.textContent = 'Copied!';
        setTimeout(function () { copyBtn.textContent = 'Copy code'; }, 1500);
      });

      head.append(langSpan, copyBtn);

      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = codeBody;
      pre.appendChild(code);

      wrap.append(head, pre);
      container.appendChild(wrap);
      return;
    }

    const lines = seg.split('\n');
    let listEl = null;
    let listType = null;

    function flushList() {
      if (listEl) {
        container.appendChild(listEl);
        listEl = null;
        listType = null;
      }
    }

    lines.forEach(function (line) {
      const trimmed = line.trim();
      if (!trimmed) {
        flushList();
        return;
      }
      if (/^#{1,4}\s+/.test(trimmed)) {
        flushList();
        const h = document.createElement('h4');
        h.innerHTML = formatInlineMarkdown(trimmed.replace(/^#{1,4}\s+/, ''));
        container.appendChild(h);
        return;
      }
      if (/^[-*•]\s+/.test(trimmed)) {
        if (listType !== 'ul') {
          flushList();
          listEl = document.createElement('ul');
          listType = 'ul';
        }
        const li = document.createElement('li');
        li.innerHTML = formatInlineMarkdown(trimmed.replace(/^[-*•]\s+/, ''));
        listEl.appendChild(li);
        return;
      }
      if (/^\d+\.\s+/.test(trimmed)) {
        if (listType !== 'ol') {
          flushList();
          listEl = document.createElement('ol');
          listType = 'ol';
        }
        const li = document.createElement('li');
        li.innerHTML = formatInlineMarkdown(trimmed.replace(/^\d+\.\s+/, ''));
        listEl.appendChild(li);
        return;
      }
      flushList();
      const p = document.createElement('p');
      p.innerHTML = formatInlineMarkdown(trimmed);
      container.appendChild(p);
    });
    flushList();
  });
}

function openLightbox(url, caption) {
  if (!photoLightbox || !lightboxImg) return;
  lightboxImg.src = url;
  if (lightboxTitle) lightboxTitle.textContent = caption || 'Realistic Original Photo';
  if (lightboxDownload) lightboxDownload.href = url;
  photoLightbox.hidden = false;
}

if (lightboxClose) {
  lightboxClose.addEventListener('click', function () {
    if (photoLightbox) photoLightbox.hidden = true;
  });
}
if (photoLightbox) {
  photoLightbox.addEventListener('click', function (e) {
    if (e.target === photoLightbox) photoLightbox.hidden = true;
  });
}

async function fetchRealisticPhotoUrl(query, offset) {
  const cleanQuery = String(query || 'nature').replace(/[^\w\s-]/g, ' ').trim();
  const keywords = cleanQuery.split(/\s+/).slice(0, 4).join(',');
  const fallbackUrl = 'https://loremflickr.com/800/600/' + encodeURIComponent(keywords || 'nature') + '?lock=' + ((Date.now() % 10000) + (offset || 0));

  try {
    const apiUrl = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=' + encodeURIComponent(cleanQuery + ' filetype:bitmap') + '&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|size&iiurlwidth=900&format=json&origin=*';
    const res = await fetch(apiUrl);
    if (!res.ok) return fallbackUrl;
    const data = await res.json();
    const pages = Object.values((data && data.query && data.query.pages) || {});
    const validPhotos = pages
      .map(function (p) { return p && p.imageinfo && p.imageinfo[0]; })
      .filter(function (info) { return info && (info.thumburl || info.url) && !/\.svg$/i.test(info.url || ''); });

    if (validPhotos.length > 0) {
      const chosen = validPhotos[(offset || 0) % validPhotos.length];
      return chosen.thumburl || chosen.url;
    }
  } catch (e) {}

  return fallbackUrl;
}

function matchAllCompat(str, regex) {
  const results = [];
  let m;
  const rx = new RegExp(regex.source, regex.flags);
  while ((m = rx.exec(str)) !== null) {
    results.push(m);
  }
  return results;
}

async function renderPhotosAndSuggestionsInBubble(bubbleNode, rawText, sourcePrompt, usedModeLabel, sources) {
  if (!bubbleNode) return;
  bubbleNode.replaceChildren();

  const strippedPrefix = String(rawText || '').replace(/^JARVIS:\s*/i, '');
  const photoRegex = /\[\[PHOTO:\s*([^\]]+)\]\]/gi;
  const suggestRegex = /\[\[SUGGEST:\s*([^\]]+)\]\]/gi;

  const explicitPhotoIntent =
    usedModeLabel === 'Create images' ||
    /\b(photo|photos|image|images|picture|pictures|pic|pics|wallpaper|wallpapers|draw|generate image|show me a|show a)\b/i.test(sourcePrompt || '');
  const photoMatches = explicitPhotoIntent ? matchAllCompat(strippedPrefix, photoRegex) : [];
  const suggestMatches = matchAllCompat(strippedPrefix, suggestRegex);

  const cleanText = strippedPrefix
    .replace(photoRegex, '')
    .replace(suggestRegex, '')
    .trim();

  const headerRow = document.createElement('div');
  headerRow.className = 'ai-header-row';
  headerRow.innerHTML = '<span class="ai-sparkle">✦</span><span>' + BOT_NAME + '</span>' +
    (usedModeLabel ? '<span class="ai-mode-tag">' + escapeHtml(usedModeLabel) + '</span>' : '') +
    (sources && sources.length ? '<span class="ai-mode-tag">🌐 Web Verified</span>' : '');
  bubbleNode.appendChild(headerRow);

  const bodyEl = document.createElement('div');
  bodyEl.className = 'ai-body';
  renderRichMarkdown(bodyEl, cleanText || '...');
  bubbleNode.appendChild(bodyEl);

  if (Array.isArray(sources) && sources.length > 0) {
    const srcBox = document.createElement('div');
    srcBox.className = 'search-sources-box';
    sources.forEach(function (src) {
      const a = document.createElement('a');
      a.className = 'source-pill';
      a.href = src.uri;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = '🔗 ' + src.title;
      srcBox.appendChild(a);
    });
    bubbleNode.appendChild(srcBox);
  }

  if (photoMatches.length > 0) {
    const grid = document.createElement('div');
    grid.className = 'chat-image-grid';

    photoMatches.forEach(function (m, idx) {
      const prompt = m[1].trim();
      const card = document.createElement('div');
      card.className = 'chat-photo-card';

      const header = document.createElement('div');
      header.className = 'chat-photo-header';
      header.innerHTML = '<span>📸 REALISTIC ORIGINAL PHOTO</span><span>HD</span>';

      const img = document.createElement('img');
      img.alt = prompt;
      img.loading = 'lazy';

      const footer = document.createElement('div');
      footer.className = 'chat-photo-actions';

      const cap = document.createElement('span');
      cap.className = 'chat-photo-caption';
      cap.style.padding = '0';
      cap.textContent = prompt;

      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'chat-photo-download';
      viewBtn.textContent = 'View Original';

      card.append(header, img, footer);
      footer.append(cap, viewBtn);
      grid.appendChild(card);

      fetchRealisticPhotoUrl(prompt, idx).then(function (realUrl) {
        img.src = realUrl;
        img.addEventListener('click', function () { openLightbox(realUrl, prompt); });
        viewBtn.addEventListener('click', function () { openLightbox(realUrl, prompt); });
        scrollConversationToBottom();
      });
    });

    bubbleNode.appendChild(grid);
  }

  if (suggestMatches.length > 0) {
    const row = document.createElement('div');
    row.className = 'ai-followups';
    suggestMatches.forEach(function (m) {
      const suggestionText = m[1].trim();
      if (!suggestionText) return;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'followup-chip';
      chip.textContent = '💡 ' + suggestionText;
      chip.addEventListener('click', function () { handleSend(suggestionText); });
      row.appendChild(chip);
    });
    bubbleNode.appendChild(row);
  }

  if (cleanText && cleanText !== '...') {
    const toolbar = document.createElement('div');
    toolbar.className = 'msg-toolbar';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'msg-action-btn';
    copyBtn.textContent = '📋 Copy';
    copyBtn.addEventListener('click', function () {
      if (navigator.clipboard) navigator.clipboard.writeText(cleanText);
      copyBtn.textContent = '✓ Copied';
      setTimeout(function () { copyBtn.textContent = '📋 Copy'; }, 1500);
    });

    const speakBtn = document.createElement('button');
    speakBtn.type = 'button';
    speakBtn.className = 'msg-action-btn';
    speakBtn.textContent = '🔊 Read Aloud: OFF';
    speakBtn.addEventListener('click', function () { speak(cleanText, true, speakBtn); });

    toolbar.append(copyBtn, speakBtn);

    if (sourcePrompt) {
      const regenBtn = document.createElement('button');
      regenBtn.type = 'button';
      regenBtn.className = 'msg-action-btn';
      regenBtn.textContent = '↻ Regenerate';
      regenBtn.addEventListener('click', function () { handleSend(sourcePrompt); });
      toolbar.appendChild(regenBtn);
    }

    bubbleNode.appendChild(toolbar);
  }

  scrollConversationToBottom();
}

function add(text, role, attachmentMeta, sourcePrompt, usedModeLabel, sources) {
  if (!chat) return null;
  document.body.classList.add('has-conversation');
  const div = document.createElement('div');
  div.className = 'msg ' + (role === 'user' ? 'user' : 'ai');

  if (role === 'user') {
    const cleanUserText = String(text || '').replace(/^YOU:\s*/i, '');
    if (attachmentMeta) {
      if (attachmentMeta.previewUrl) {
        const img = document.createElement('img');
        img.src = attachmentMeta.previewUrl;
        img.alt = attachmentMeta.name;
        img.className = 'msg-user-photo';
        img.addEventListener('click', function () { openLightbox(attachmentMeta.previewUrl, attachmentMeta.name); });
        div.appendChild(img);
      }
      const badge = document.createElement('div');
      badge.className = 'msg-attachment-badge';
      badge.textContent = '📎 ' + attachmentMeta.name;
      div.appendChild(badge);
    }
    const textSpan = document.createElement('div');
    textSpan.innerText = cleanUserText;
    div.appendChild(textSpan);
  } else {
    renderPhotosAndSuggestionsInBubble(div, text, sourcePrompt || '', usedModeLabel || '', sources || []);
  }

  chat.appendChild(div);
  scrollConversationToBottom();
  return div;
}

function renderHistoryList() {
  if (!historyList) return;
  const visible = CONVERSATIONS.filter(function (c) { return c.messages && c.messages.length; }).sort(
    function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); }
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

  visible.forEach(function (item) {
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
    button.addEventListener('click', function () { switchConversation(item.id); });
    historyList.appendChild(button);
  });
}

function setThinking(active, message) {
  const on = Boolean(active);
  if (on && thinkingLabel) thinkingLabel.textContent = message || (BOT_NAME + ' is thinking for ' + USER_NAME + '...');
  document.body.classList.toggle('is-thinking', on);
  if (thinkingStatus) thinkingStatus.hidden = !on;
}

function scrollConversationToBottom() {
  if (!chat) return;
  const scroll = function () {
    chat.scrollTop = chat.scrollHeight;
    if (scrollBottomBtn) scrollBottomBtn.hidden = true;
  };
  if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(scroll);
  else setTimeout(scroll, 16);
}

if (chat) {
  chat.addEventListener('scroll', function () {
    if (!scrollBottomBtn) return;
    const distFromBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight;
    scrollBottomBtn.hidden = distFromBottom < 140;
  });
}
if (scrollBottomBtn) scrollBottomBtn.addEventListener('click', scrollConversationToBottom);

function setReply(node, text, sourcePrompt, usedModeLabel, sources) {
  if (!node) return;
  renderPhotosAndSuggestionsInBubble(node, text, sourcePrompt || '', usedModeLabel || '', sources || []);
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
  const next = CONVERSATIONS.find(function (c) { return c.id === id; });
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
  MEMORY.forEach(function (m, i) {
    const prevUser = (m.role === 'model' && MEMORY[i - 1] && MEMORY[i - 1].role === 'user') ? MEMORY[i - 1].text : '';
    add(m.text, m.role === 'user' ? 'user' : 'ai', null, prevUser);
  });
  document.body.classList.toggle('has-conversation', MEMORY.length > 0);
  renderHistoryList();
  scrollConversationToBottom();
  closeSidebarOnMobile();
}

function startNewConversation() {
  if (!MEMORY.length) {
    if (input) input.focus();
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
  if (settingsClose) settingsClose.focus();
}

function closeSettings() {
  if (settingsPanel) settingsPanel.hidden = true;
  if (settingsScrim) settingsScrim.hidden = true;
  if (window.matchMedia('(max-width: 780px)').matches && !document.body.classList.contains('sidebar-open')) {
    if (menuButton) menuButton.focus();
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
MEMORY.forEach(function (m, i) {
  const prevUser = (m.role === 'model' && MEMORY[i - 1] && MEMORY[i - 1].role === 'user') ? MEMORY[i - 1].text : '';
  add(m.text, m.role === 'user' ? 'user' : 'ai', null, prevUser);
});

// ===== 5. ATTACHMENTS (PHOTOS & FILES) =====
let PENDING_ATTACHMENT = null;

function setAttachment(att) {
  PENDING_ATTACHMENT = att;
  if (!att) {
    if (attachmentBar) attachmentBar.hidden = true;
    if (attachmentThumb) attachmentThumb.hidden = true;
    if (photoInput) photoInput.value = '';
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

if (attachmentRemove) {
  attachmentRemove.addEventListener('click', function () { setAttachment(null); });
}

async function handleSelectedFile(file) {
  if (!file) return;
  if (file.type.startsWith('image/') || file.type === 'application/pdf') {
    const reader = new FileReader();
    reader.onload = function () {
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
}

if (photoInput) {
  photoInput.addEventListener('change', function (e) {
    handleSelectedFile(e.target.files && e.target.files[0]);
  });
}
if (fileInput) {
  fileInput.addEventListener('change', function (e) {
    handleSelectedFile(e.target.files && e.target.files[0]);
  });
}

// ===== 6. LIVE CAMERA CAPTURE =====
let cameraStream = null;
let facingMode = 'environment';

async function startCamera() {
  stopCamera();
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: facingMode },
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
    cameraStream.getTracks().forEach(function (t) { t.stop(); });
    cameraStream = null;
  }
  if (cameraModal) cameraModal.hidden = true;
}

if (cameraClose) cameraClose.addEventListener('click', stopCamera);
if (cameraSwitch) {
  cameraSwitch.addEventListener('click', function () {
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    startCamera();
  });
}
if (cameraCapture) {
  cameraCapture.addEventListener('click', function () {
    if (!cameraVideo || !cameraCanvas) return;
    cameraCanvas.width = cameraVideo.videoWidth || 640;
    cameraCanvas.height = cameraVideo.videoHeight || 480;
    const ctx = cameraCanvas.getContext('2d');
    ctx.drawImage(cameraVideo, 0, 0, cameraCanvas.width, cameraCanvas.height);
    const dataUrl = cameraCanvas.toDataURL('image/jpeg', 0.88);
    const base64 = dataUrl.split(',')[1];

    setAttachment({
      name: 'Camera_' + new Date().toLocaleTimeString().replace(/:/g, '-') + '.jpg',
      mimeType: 'image/jpeg',
      inlineData: { inlineData: { mimeType: 'image/jpeg', data: base64 } },
      previewUrl: dataUrl
    });
    stopCamera();
    if (input) input.focus();
  });
}

// ===== 7. VOICE OUTPUT (TTS WITH ON/OFF SETTING) =====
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
  VOICE_STYLES.forEach(function (v, idx) {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = v.label;
    voiceSelect.appendChild(opt);
  });
  const savedIdx = localStorage.getItem(VOICE_INDEX_KEY) || '0';
  voiceSelect.value = savedIdx;
  voiceSelect.addEventListener('change', function () {
    localStorage.setItem(VOICE_INDEX_KEY, voiceSelect.value);
  });
}

let ACTIVE_SPEAK_BTN = null;

function resetActiveSpeakBtn() {
  if (ACTIVE_SPEAK_BTN) {
    ACTIVE_SPEAK_BTN.textContent = '🔊 Read Aloud: OFF';
    ACTIVE_SPEAK_BTN.classList.remove('active');
    ACTIVE_SPEAK_BTN = null;
  }
}

function stopSpeaking() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  resetActiveSpeakBtn();
}

function speak(text, forceTest, triggerBtn) {
  if (!forceTest && !VOICE_OUTPUT_ENABLED) return;
  if (!('speechSynthesis' in window)) return;

  if (triggerBtn && ACTIVE_SPEAK_BTN === triggerBtn) {
    stopSpeaking();
    return;
  }

  const clean = String(text || '')
    .replace(/\[\[PHOTO:[^\]]+\]\]/gi, '')
    .replace(/\[\[SUGGEST:[^\]]+\]\]/gi, '')
    .replace(/```[\s\S]*?```/g, 'Code block provided on screen.')
    .replace(/[*#_`]/g, '')
    .trim();
  if (!clean) return;

  stopSpeaking();

  const utter = new SpeechSynthesisUtterance(clean);
  const styleIdx = Number((voiceSelect && voiceSelect.value) || 0);
  const style = VOICE_STYLES[styleIdx] || VOICE_STYLES[0];
  const voices = window.speechSynthesis.getVoices();

  const targetLang = SELECTED_LANG !== 'en-IN' ? SELECTED_LANG : style.lang;
  const matchedVoice =
    voices.find(function (v) { return v.lang.toLowerCase() === targetLang.toLowerCase(); }) ||
    voices.find(function (v) { return v.lang.toLowerCase().startsWith(targetLang.split('-')[0].toLowerCase()); });

  if (matchedVoice) utter.voice = matchedVoice;
  utter.lang = targetLang;
  utter.pitch = style.pitch;
  utter.rate = style.rate;

  if (triggerBtn) {
    ACTIVE_SPEAK_BTN = triggerBtn;
    triggerBtn.textContent = '🔊 Read Aloud: ON';
    triggerBtn.classList.add('active');
  }

  utter.onend = resetActiveSpeakBtn;
  utter.onerror = resetActiveSpeakBtn;
  window.speechSynthesis.speak(utter);
}

if (wakeupGreetingToggle) {
  wakeupGreetingToggle.addEventListener('change', function () {
    WAKEUP_GREETING_ENABLED = wakeupGreetingToggle.checked;
    localStorage.setItem(WAKEUP_GREETING_KEY, String(WAKEUP_GREETING_ENABLED));
  });
}

if (testVoiceBtn) {
  testVoiceBtn.addEventListener('click', function () {
    speak('Systems online and ready in English, ' + USER_NAME + '.', true);
  });
}

// ===== 8. INSTANT WAKE-UP WHEN OPENED =====
const DAILY_TIPS = [
  'Pro Tip: Live Web Search is active—ask about today’s news, weather, prices, or any real-time topic.',
  'Pro Tip: Tap the + button to access Photos, Camera, Avatar, Files, Create Images, Canvas, Deep Research, and Guided Learning.',
  'Pro Tip: Toggle Voice Output ON or OFF anytime right from the top header bar or inside Settings.',
  'Pro Tip: Ask me to "Show realistic photos of..." any subject to view real high-resolution photography on screen.'
];

function wakeUpJarvis(isTabReturn) {
  document.body.classList.add('system-awake');
  const hour = new Date().getHours();
  const timeGreeting =
    hour < 12 ? ('Good morning, ' + USER_NAME + '.') :
    hour < 17 ? ('Good afternoon, ' + USER_NAME + '.') :
    ('Good evening, ' + USER_NAME + '.');

  const tip = DAILY_TIPS[Math.floor(Math.random() * DAILY_TIPS.length)];

  if (welcomeGreeting) welcomeGreeting.textContent = timeGreeting;
  if (welcomeTip) welcomeTip.textContent = tip;

  if (!WAKEUP_GREETING_ENABLED) return;

  if (MEMORY.length > 0 && chat && !isTabReturn) {
    const banner = document.createElement('div');
    banner.className = 'wake-banner';
    banner.innerHTML = '<span class="wake-banner-dot"></span><span><strong>' + BOT_NAME + ' Awake:</strong> ' + timeGreeting + ' ' + tip + '</span>';
    chat.appendChild(banner);
    scrollConversationToBottom();
  }

  if (!isTabReturn) {
    setTimeout(function () {
      speak(timeGreeting + ' J.A.R.V.I.S is online and ready to assist you.');
    }, 350);
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', function () { wakeUpJarvis(false); });
} else {
  wakeUpJarvis(false);
}

document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible') {
    wakeUpJarvis(true);
  }
});

// ===== 9. SEND MESSAGE HANDLER =====
async function handleSend(overrideText) {
  const hasOverride = typeof overrideText === 'string';
  const rawText = hasOverride ? overrideText : ((input && input.value) || '');
  const trimmed = rawText.trim();
  const attachment = PENDING_ATTACHMENT;
  const activeMode = ACTIVE_TOOL_MODE;

  if (!trimmed && !attachment) return;

  if (input && !hasOverride) {
    input.value = '';
    input.style.height = 'auto';
  }
  setAttachment(null);

  const displayMsg = trimmed || ('Analyze ' + attachment.name);
  add(displayMsg, 'user', attachment);

  let promptForModel = displayMsg;
  if (attachment && attachment.textContent) {
    promptForModel = '[Attached File: ' + attachment.name + ']\n' + attachment.textContent + '\n\nUser request: ' + displayMsg;
  }

  MEMORY.push({ role: 'user', text: promptForModel });
  saveMemory();

  const usedModeLabel = activeMode ? activeMode.label.split('·')[0].trim() : '';
  const aiBubble = add('...', 'ai', null, displayMsg, usedModeLabel);
  setThinking(true, activeMode ? (BOT_NAME + ' · ' + usedModeLabel + '...') : (BOT_NAME + ' is thinking & searching...'));

  try {
    const res = await requestGeminiReply(
      promptForModel,
      (attachment && attachment.inlineData) || null,
      function (statusMsg) { setThinking(true, statusMsg); }
    );
    setReply(aiBubble, res.reply, displayMsg, usedModeLabel, res.sources);
    MEMORY.push({ role: 'model', text: res.reply });
    saveMemory();
    speak(res.reply);
  } catch (err) {
    const errMsg = (err && err.message) || 'Something went wrong.';
    setReply(aiBubble, '⚠️ ' + errMsg, displayMsg, usedModeLabel);
  } finally {
    setThinking(false);
    if (input) input.focus();
  }
}

if (sendBtn) sendBtn.addEventListener('click', function () { handleSend(); });
if (input) {
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });
  input.addEventListener('input', function () {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 180) + 'px';
  });
}

document.querySelectorAll('.prompt-card').forEach(function (card) {
  card.addEventListener('click', function () {
    const p = card.dataset.prompt;
    if (p) handleSend(p);
  });
});

if (menuButton) menuButton.addEventListener('click', toggleSidebar);
if (sidebarToggle) sidebarToggle.addEventListener('click', toggleSidebar);
if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', closeSidebarOnMobile);
if (newChatBtn) newChatBtn.addEventListener('click', startNewConversation);
if (clearBtn) clearBtn.addEventListener('click', clearCurrentConversation);
if (clearMemorySetting) {
  clearMemorySetting.addEventListener('click', function () {
    clearCurrentConversation();
    closeSettings();
  });
}
if (settingsOpen) settingsOpen.addEventListener('click', openSettings);
if (topbarSettingsBtn) topbarSettingsBtn.addEventListener('click', openSettings);
if (settingsClose) settingsClose.addEventListener('click', closeSettings);
if (settingsScrim) settingsScrim.addEventListener('click', closeSettings);

if (languageSelect) {
  languageSelect.addEventListener('change', function () {
    SELECTED_LANG = languageSelect.value;
    localStorage.setItem(LANGUAGE_KEY, SELECTED_LANG);
  });
}

if (themeSelect) {
  themeSelect.addEventListener('change', function () {
    applyTheme(themeSelect.value);
  });
}
