(function () {
  'use strict';

  // ===== 1. MODEL, IMAGE EDITING, SEARCH & LANGUAGE CONFIG =====
  // OpenRouter model IDs. You can change the default in the model selector.
  var PRIORITY_MODELS = [
    'openai/gpt-4o-mini',
    'anthropic/claude-3.5-haiku',
    'google/gemini-2.5-flash'
  ];
  // Image generation is provider/model dependent on OpenRouter.
  // Active OpenRouter image model. Image requests use this independently of the text-chat model selector.
  // Cloudflare Workers AI (FLUX.1 Schnell) is tried first through your private Worker proxy.
  var IMAGE_GEN_MODELS = ['google/gemini-3.1-flash-image'];
  var CF_IMAGE_WORKER_KEY = 'jarvis_cloudflare_image_worker_url_v1';
  var CF_IMAGE_WORKER_URL = (localStorage.getItem(CF_IMAGE_WORKER_KEY) || '').trim();

  function promptForCloudflareWorker(force) {
    if (!force && CF_IMAGE_WORKER_URL) return CF_IMAGE_WORKER_URL;
    var entered = window.prompt('Enter your deployed Cloudflare Worker URL (https://...workers.dev):', CF_IMAGE_WORKER_URL || '');
    if (entered && /^https:\/\//i.test(entered.trim())) {
      CF_IMAGE_WORKER_URL = entered.trim().replace(/\/$/, '');
      localStorage.setItem(CF_IMAGE_WORKER_KEY, CF_IMAGE_WORKER_URL);
    }
    return CF_IMAGE_WORKER_URL;
  }

  async function callCloudflareImage(parts, timeoutMs) {
    var endpoint = promptForCloudflareWorker(false);
    if (!endpoint) throw new Error('Cloudflare image service is not configured. Deploy the included cloudflare-worker and enter its workers.dev URL.');
    var prompt = (parts || []).filter(function(p) { return p && typeof p.text === 'string'; }).map(function(p) { return p.text.trim(); }).filter(Boolean).join('\n\n');
    if (!prompt) prompt = 'Create an image based on the provided instructions.';
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = controller ? setTimeout(function(){ controller.abort(); }, timeoutMs || 90000) : null;
    try {
      var options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: prompt }) };
      if (controller) options.signal = controller.signal;
      var response = await fetch(endpoint + '/generate', options);
      var data = await response.json().catch(function(){ return {}; });
      if (!response.ok || !data.image) throw new Error(data.error || ('Cloudflare image request failed (' + response.status + ').'));
      return { text: '', generatedImages: [{ url: 'data:' + (data.mimeType || 'image/png') + ';base64,' + data.image, caption: 'Generated with Cloudflare Workers AI' }] };
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('Cloudflare image generation timed out.');
      throw e;
    } finally { if (timer) clearTimeout(timer); }
  }
  var DISCOVERED_MODELS = [];
  var DISCOVERED_IMAGE_MODELS = [];

  var USER_NAME = 'Boss';
  var BOT_NAME = 'JARVIS';
  var LANGUAGE_KEY = 'jarvis_selected_language_v11';
  var VOICE_ENABLED_KEY = 'jarvis_voice_output_enabled_v1';
  var SEARCH_ENABLED_KEY = 'jarvis_web_search_enabled_v1';
  var WAKEUP_GREETING_KEY = 'jarvis_wakeup_greeting_v1';
  var PERSONAL_INTEL_KEY = 'jarvis_personal_intel_v1';
  var VOICE_INDEX_KEY = 'jarvis_selected_voice_index_v1';
  var MODEL_KEY = 'jarvis_selected_model_v11';

  try {
    [
      'jarvis_selected_language_v1',
      'jarvis_selected_language_v2',
      'jarvis_selected_language_v5',
      'jarvis_selected_language_v7',
      'jarvis_selected_language_v8',
      'jarvis_selected_language_v9',
      'jarvis_selected_language_v10',
      'jarvis_language',
      'jarvis_selected_model_v1',
      'jarvis_selected_model_v7',
      'jarvis_selected_model_v8',
      'jarvis_selected_model_v9',
      'jarvis_selected_model_v10'
    ].forEach(function (k) {
      localStorage.removeItem(k);
    });
  } catch (e) {}

  var LANGUAGES = {
    'en-IN': {
      label: 'English',
      promptRule: 'CRITICAL RULE: Respond 100% in English ONLY. Never use Kannada, Telugu, Hindi, Tamil, or Malayalam script. Address the user as ' + USER_NAME + '.'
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

  var SELECTED_LANG = localStorage.getItem(LANGUAGE_KEY) || 'en-IN';
  if (!LANGUAGES[SELECTED_LANG]) SELECTED_LANG = 'en-IN';
  localStorage.setItem(LANGUAGE_KEY, SELECTED_LANG);

  var SELECTED_MODEL = localStorage.getItem(MODEL_KEY) || 'auto';
  var VOICE_OUTPUT_ENABLED = localStorage.getItem(VOICE_ENABLED_KEY) !== 'false';
  var WEB_SEARCH_ENABLED = localStorage.getItem(SEARCH_ENABLED_KEY) !== 'false';
  var WAKEUP_GREETING_ENABLED = localStorage.getItem(WAKEUP_GREETING_KEY) !== 'false';
  var PERSONAL_INTEL_ENABLED = localStorage.getItem(PERSONAL_INTEL_KEY) !== 'false';
  var ACTIVE_TOOL_MODE = null;
  var LAST_PROVIDED_IMAGE = null; // Stores last user/camera image so Boss can say "edit it..." even in a follow-up turn

  var TOOL_MODE_INSTRUCTIONS = {
    'create-images': 'ACTIVE TOOL — CREATE OR EDIT IMAGES: Generate realistic, natural, high-detail photography or edit the provided image accurately according to ' + USER_NAME + "'s instructions. Include [[PHOTO: clean realistic photographic description]] if helpful.",
    'create-videos': 'ACTIVE TOOL — CREATE VIDEOS: Write a complete cinematic video concept including scene-by-scene visual shots, camera angles, narration/dialogue, and pacing cues to bring ' + USER_NAME + "'s idea to life.",
    'create-music': 'ACTIVE TOOL — CREATE MUSIC: Compose original song lyrics, chord progression, tempo (BPM), and instrument arrangement tailored to ' + USER_NAME + "'s request.",
    'canvas': 'ACTIVE TOOL — CANVAS: Produce clean, complete, production-ready code, structured writing, or slide-by-slide presentation outlines inside well-organized Markdown headings and fenced code blocks.',
    'deep-research': 'ACTIVE TOOL — DEEP RESEARCH: Deliver a comprehensive, structured executive report with an Executive Summary, Key Findings, Detailed Breakdown, and Actionable Recommendations.',
    'guided-learning': 'ACTIVE TOOL — GUIDED LEARNING: Teach step-by-step like an encouraging tutor—break concepts into clear stages, give an example, and end with a quick practice check for ' + USER_NAME + '.'
  };

  function getSystemInstruction() {
    var langRule = (LANGUAGES[SELECTED_LANG] || LANGUAGES['en-IN']).promptRule;
    var nowStr = new Date().toLocaleString('en-IN', { dateStyle: 'full', timeStyle: 'short' });
    var toolRule = (ACTIVE_TOOL_MODE && TOOL_MODE_INSTRUCTIONS[ACTIVE_TOOL_MODE.id])
      ? '\n' + TOOL_MODE_INSTRUCTIONS[ACTIVE_TOOL_MODE.id] + '\n'
      : '';
    var personalRule = PERSONAL_INTEL_ENABLED
      ? 'Personalize advice warmly for ' + USER_NAME + ' when helpful.'
      : 'Keep answers objective and neutral without personalizing.';

    return (
      'You are ' + BOT_NAME + ', an advanced personal AI assistant like ChatGPT and Gemini built for ' + USER_NAME + '. Current date and time: ' + nowStr + '.\n' +
      langRule + '\n' + personalRule + '\n' + toolRule + '\n' +
      'RESPONSE GUIDELINES:\n' +
      '1. Answer ANY question accurately, clearly, and thoroughly using clean Markdown formatting (headings with ###, bullet lists with *, bold text with **, and fenced code blocks ```lang ... ```).\n' +
      '2. IMAGE EDITING & REALISTIC PHOTOS: When ' + USER_NAME + ' asks to create or edit an image, generate an actual image using the image output modality. Do not replace the image with a text description or [[PHOTO:...]] tag. When an image-generation request cannot be completed, explain the actual error. Preserve the supplied image subject and requested changes during editing.\n' +
      '3. Always include a concise, practical **Pro Tip** or **Smart Suggestion**.\n' +
      '4. FOLLOW-UP SUGGESTIONS: At the end of your reply, include 2 short clickable follow-up prompts formatted strictly as [[SUGGEST: short follow-up prompt]].'
    );
  }

  var API_KEY = (localStorage.getItem('jarvis_openrouter_key') || localStorage.getItem('jarvis_key') || '').trim();
  function promptForApiKey(force) {
    if (!force && API_KEY) return API_KEY;
    var entered = window.prompt('Welcome ' + USER_NAME + '! Enter your OpenRouter API key (starts with sk-or-...):', API_KEY || '');
    if (entered && entered.trim()) {
      API_KEY = entered.trim();
      localStorage.setItem('jarvis_openrouter_key', API_KEY);
      DISCOVERED_MODELS = [];
      DISCOVERED_IMAGE_MODELS = [];
    }
    return API_KEY;
  }

  // ===== 2. LIVE WEB SEARCH ENGINE =====
  async function fetchLiveWebSearch(query) {
    var cleanQ = String(query || '').replace(/\[Respond strictly in English\]/gi, '').trim();
    if (!cleanQ) return { contextText: '', sources: [] };

    var sources = [];
    var snippets = [];

    try {
      var ddgUrl = 'https://api.duckduckgo.com/?q=' + encodeURIComponent(cleanQ) + '&format=json&no_html=1&skip_disambig=1';
      var ddgRes = await fetch(ddgUrl);
      if (ddgRes.ok) {
        var ddg = await ddgRes.json();
        if (ddg && ddg.AbstractText) {
          snippets.push('- ' + (ddg.Heading || cleanQ) + ': ' + ddg.AbstractText);
          if (ddg.AbstractURL) {
            sources.push({ title: ddg.Heading || 'Web Reference', uri: ddg.AbstractURL });
          }
        }
        var related = Array.isArray(ddg && ddg.RelatedTopics) ? ddg.RelatedTopics : [];
        for (var r = 0; r < related.length && snippets.length < 3; r++) {
          var item = related[r];
          if (item && item.Text && item.FirstURL) {
            snippets.push('- ' + item.Text);
            sources.push({ title: item.Text.slice(0, 48), uri: item.FirstURL });
          }
        }
      }
    } catch (e) {}

    try {
      var wikiUrl = 'https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(cleanQ) + '&srlimit=3&utf8=&format=json&origin=*';
      var wikiRes = await fetch(wikiUrl);
      if (wikiRes.ok) {
        var wData = await wikiRes.json();
        var wResults = (wData && wData.query && wData.query.search) || [];
        wResults.forEach(function (wItem) {
          var plain = String(wItem.snippet || '').replace(/<[^>]+>/g, '');
          snippets.push('- ' + wItem.title + ': ' + plain);
          sources.push({
            title: wItem.title,
            uri: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(wItem.title.replace(/\s+/g, '_'))
          });
        });
      }
    } catch (e) {}

    var seen = {};
    var uniqueSources = [];
    sources.forEach(function (s) {
      if (s && s.uri && !seen[s.uri]) {
        seen[s.uri] = true;
        uniqueSources.push(s);
      }
    });

    return {
      contextText: snippets.length
        ? '\n\n[LIVE WEB SEARCH RESULTS FOR "' + cleanQ + '":\n' + snippets.slice(0, 5).join('\n') + '\nUse these live facts and cite them naturally.]\n'
        : '',
      sources: uniqueSources.slice(0, 5)
    };
  }

  async function discoverModelsList() {
    return { textModels: PRIORITY_MODELS.slice(), imageModels: IMAGE_GEN_MODELS.slice() };
  }

  function extractGeminiParts(data) {
    var candidates = data && data.candidates;
    var parts = candidates && candidates[0] && candidates[0].content && candidates[0].content.parts;
    var textChunks = [];
    var generatedImages = [];

    if (Array.isArray(parts)) {
      parts.forEach(function (p) {
        if (p && typeof p.text === 'string' && p.text.trim()) {
          textChunks.push(p.text.trim());
        }
        if (p && p.inlineData && p.inlineData.data) {
          var mime = p.inlineData.mimeType || 'image/png';
          generatedImages.push({
            url: 'data:' + mime + ';base64,' + p.inlineData.data,
            caption: 'Edited / Realistic Result'
          });
        }
      });
    }

    var text = textChunks.join('\n').trim();
    if (!text && data && typeof data.output_text === 'string' && data.output_text.trim()) {
      text = data.output_text.trim();
    }
    return { text: text, generatedImages: generatedImages };
  }

  function extractGroundingSources(data) {
    var candidates = data && data.candidates;
    var meta = candidates && candidates[0] && candidates[0].groundingMetadata;
    var chunks = meta && meta.groundingChunks;
    if (!Array.isArray(chunks)) return [];
    var seen = {};
    var sources = [];
    chunks.forEach(function (c) {
      var uri = c && c.web && c.web.uri;
      var title = (c && c.web && c.web.title) || uri;
      if (uri && !seen[uri]) {
        seen[uri] = true;
        sources.push({ title: title, uri: uri });
      }
    });
    return sources.slice(0, 5);
  }

  function openRouterMessages(contents, systemInstruction) {
    var messages = [];
    if (systemInstruction) messages.push({ role: 'system', content: systemInstruction });
    (contents || []).forEach(function (entry) {
      var role = entry.role === 'model' || entry.role === 'assistant' ? 'assistant' : 'user';
      var parts = Array.isArray(entry.parts) ? entry.parts : [];
      var textParts = [];
      var imageParts = [];
      parts.forEach(function (part) {
        if (part && typeof part.text === 'string') textParts.push(part.text);
        if (part && part.inlineData && part.inlineData.data) {
          var mime = part.inlineData.mimeType || 'image/jpeg';
          imageParts.push({ type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + part.inlineData.data } });
        }
      });
      var content = [];
      if (textParts.length) content.push({ type: 'text', text: textParts.join('\\n') });
      content = content.concat(imageParts);
      messages.push({ role: role, content: content.length ? content : '' });
    });
    return messages;
  }

  function extractOpenRouterResult(data) {
    var message = data && data.choices && data.choices[0] && data.choices[0].message;
    var text = message && typeof message.content === 'string' ? message.content : '';
    var images = [];
    if (message && Array.isArray(message.images)) {
      message.images.forEach(function (item) {
        var url = item && item.image_url && item.image_url.url;
        if (url) images.push({ url: url, caption: 'Generated image' });
      });
    }
    if (message && Array.isArray(message.content)) {
      message.content.forEach(function (item) {
        if (item && item.type === 'image_url' && item.image_url && item.image_url.url) {
          images.push({ url: item.image_url.url, caption: 'Generated image' });
        }
        if (item && item.type === 'text' && item.text) text += (text ? '\\n' : '') + item.text;
      });
    }
    return { text: text.trim(), generatedImages: images };
  }

  async function openRouterRequest(model, messages, timeoutMs, modalities) {
    var cleanKey = (API_KEY || '').trim();
    if (!cleanKey) throw new Error('OpenRouter API key is missing. Tap Settings → Update OpenRouter API Key.');
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timeoutId = controller ? setTimeout(function () { controller.abort(); }, timeoutMs || 60000) : null;
    var payload = { model: model, messages: messages, temperature: 0.7 };
    if (modalities) payload.modalities = modalities;
    try {
      var opts = {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + cleanKey,
          'Content-Type': 'application/json',
          'HTTP-Referer': window.location.origin || 'https://localhost',
          'X-Title': 'J.A.R.V.I.S Mobile Edition'
        },
        body: JSON.stringify(payload)
      };
      if (controller) opts.signal = controller.signal;
      var response = await fetch('https://openrouter.ai/api/v1/chat/completions', opts);
      var data = await response.json().catch(function () { return {}; });
      if (!response.ok || data.error) {
        var msg = data && data.error && (data.error.message || data.error.metadata && data.error.metadata.raw) ||
          ('OpenRouter request failed (' + response.status + ').');
        var error = new Error(msg);
        error.status = response.status;
        throw error;
      }
      return extractOpenRouterResult(data);
    } catch (err) {
      if (err && err.name === 'AbortError') throw new Error('Request timed out. Please try again.');
      throw err;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  // OpenRouter image models use the dedicated Images API, not chat/completions.
  // The older chat-completions path caused stale/unsupported model errors.
  async function callGeminiImageEditOrGen(model, parts, systemInstruction, timeoutMs) {
    var cleanKey = (API_KEY || '').trim();
    if (!cleanKey) throw new Error('OpenRouter API key is missing. Tap Settings → Update OpenRouter API Key.');

    var promptParts = [];
    var inputReferences = [];
    (parts || []).forEach(function (part) {
      if (part && typeof part.text === 'string' && part.text.trim()) {
        promptParts.push(part.text.trim());
      }
      var inline = part && (part.inlineData || part.inline_data);
      if (inline && inline.data) {
        var mime = inline.mimeType || inline.mime_type || 'image/jpeg';
        inputReferences.push('data:' + mime + ';base64,' + inline.data);
      }
    });

    var prompt = promptParts.join('\n\n').trim();
    if (!prompt) prompt = 'Create an image based on the provided instructions.';
    if (systemInstruction) prompt = systemInstruction + '\n\n' + prompt;

    var payload = { model: model, prompt: prompt };
    if (inputReferences.length) payload.input_references = inputReferences;

    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timeoutId = controller ? setTimeout(function () { controller.abort(); }, timeoutMs || 120000) : null;
    try {
      var options = {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + cleanKey,
          'Content-Type': 'application/json',
          'HTTP-Referer': window.location.origin || 'https://localhost',
          'X-Title': 'J.A.R.V.I.S Mobile Edition'
        },
        body: JSON.stringify(payload)
      };
      if (controller) options.signal = controller.signal;
      var response = await fetch('https://openrouter.ai/api/v1/images', options);
      var data = await response.json().catch(function () { return {}; });
      if (!response.ok || data.error) {
        var detail = data && data.error && (data.error.message || data.error.metadata && data.error.metadata.raw);
        throw new Error(detail || ('OpenRouter Image API failed (' + response.status + '). Check the model slug, provider availability, and account credits.'));
      }

      var generatedImages = [];
      (Array.isArray(data.data) ? data.data : []).forEach(function (item) {
        if (!item) return;
        if (item.url) {
          generatedImages.push({ url: item.url, caption: 'Generated image' });
        } else if (item.b64_json) {
          var format = item.output_format || item.mime_type || 'png';
          var mimeType = String(format).indexOf('/') >= 0 ? format : 'image/' + format;
          generatedImages.push({ url: 'data:' + mimeType + ';base64,' + item.b64_json, caption: 'Generated image' });
        }
      });
      if (!generatedImages.length) {
        throw new Error('OpenRouter returned no image data. Check that the selected model is listed in the OpenRouter Image Models catalog and that your account has credits.');
      }
      return { text: '', generatedImages: generatedImages };
    } catch (err) {
      if (err && err.name === 'AbortError') throw new Error('Image generation timed out. Please try again.');
      throw err;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  async function callGeminiModel(model, contents, systemInstruction, useGoogleSearch, timeoutMs) {
    var messages = openRouterMessages(contents, systemInstruction);
    var result = await openRouterRequest(model, messages, timeoutMs || 30000);
    if (!result.text && !result.generatedImages.length) throw new Error('OpenRouter returned an empty response.');
    return {
      reply: result.text || 'Here is your requested result, Boss.',
      sources: [],
      directImages: result.generatedImages
    };
  }

  async function requestGeminiReply(userText, attachmentPart, onStatus) {
    var cleanKey = (API_KEY || '').trim();
    if (!cleanKey) {
      cleanKey = promptForApiKey(true);
      if (!cleanKey) {
        throw new Error('OpenRouter API key is required. Tap Settings → Update OpenRouter API Key.');
      }
    }

    // If user asks to edit an image without attaching a new one this turn, reuse LAST_PROVIDED_IMAGE if available
    var effectiveImagePart = attachmentPart;
    var isEditRequest = /\b(edit|change|remove|replace|add|make it|color|background|crop|enhance|fix|modify|retouch|turn into)\b/i.test(userText || '');
    if (!effectiveImagePart && isEditRequest && LAST_PROVIDED_IMAGE && LAST_PROVIDED_IMAGE.inlineData) {
      effectiveImagePart = LAST_PROVIDED_IMAGE.inlineData;
    }

    var filteredHistory = MEMORY.slice(-16).filter(function (m) {
      if (SELECTED_LANG === 'en-IN' && /[\u0900-\u0D7F]/.test(m.text)) {
        return false;
      }
      return true;
    });

    var historySlice = filteredHistory.map(function (m) {
      return {
        role: m.role === 'model' ? 'model' : 'user',
        parts: [{ text: m.text }]
      };
    });

    var imageIntentFromText = /\b(photo|photos|image|images|picture|pictures|pic|pics|wallpaper|draw|generate image|edit image|edit photo)\b/i.test(userText || '') ||
      /\b(create|generate|make|draw|design|render|paint|illustrate|produce)\b.{0,55}\b(photo|picture|image|wallpaper|logo|poster|portrait|illustration|artwork|thumbnail|banner|collage)\b/i.test(userText || '');
    var imageModeActive = Boolean(ACTIVE_TOOL_MODE && ACTIVE_TOOL_MODE.id === 'create-images');
    var wantsSearch = WEB_SEARCH_ENABLED && !effectiveImagePart && !imageIntentFromText && !imageModeActive && Boolean(userText && userText.trim());
    var liveSearchData = { contextText: '', sources: [] };
    if (wantsSearch) {
      if (typeof onStatus === 'function') onStatus(BOT_NAME + ' is searching the live web...');
      liveSearchData = await fetchLiveWebSearch(userText);
    }

    var currentParts = [];
    if (userText && userText.trim()) {
      var prefix = SELECTED_LANG === 'en-IN' ? '[Respond strictly in English] ' : '';
      var editPrefix = effectiveImagePart ? '[EDIT THE PROVIDED IMAGE ACCORDING TO THIS INSTRUCTION]: ' : '';
      currentParts.push({ text: prefix + editPrefix + userText.trim() + liveSearchData.contextText });
    }
    if (effectiveImagePart) {
      currentParts.push(effectiveImagePart);
    }
    if (!currentParts.length) {
      currentParts.push({ text: 'Analyze this attachment and explain clearly in English.' });
    }

    var modelSets = await discoverModelsList();
    var sysInstruction = getSystemInstruction();

    // If an image is provided for editing OR user explicitly asked to generate/edit a realistic image, try native IMAGE modality models first
    var wantsImageGen = Boolean(effectiveImagePart) || imageModeActive || imageIntentFromText;

    if (wantsImageGen) {
      if (typeof onStatus === 'function') {
        onStatus(effectiveImagePart ? (BOT_NAME + ' is editing your image...') : (BOT_NAME + ' is creating realistic photography...'));
      }
      // Try the user's Cloudflare Workers AI service first (FLUX.1 Schnell).
      var imageErrors = [];
      if (CF_IMAGE_WORKER_URL || promptForCloudflareWorker(false)) {
        try {
          if (typeof onStatus === 'function') onStatus(BOT_NAME + ' is generating with Cloudflare FLUX.1 Schnell...');
          var cfResult = await callCloudflareImage(currentParts, 90000);
          if (cfResult && cfResult.generatedImages && cfResult.generatedImages.length) {
            return { reply: 'Here is the image you requested, Boss.', sources: [], directImages: cfResult.generatedImages };
          }
        } catch (cfError) {
          imageErrors.push('Cloudflare Workers AI: ' + ((cfError && cfError.message) || 'unknown error'));
        }
      }
      // OpenRouter remains as a fallback; it may require paid credits.
      var imgPool = IMAGE_GEN_MODELS.slice();
      for (var im = 0; im < imgPool.length; im++) {
        try {
          if (typeof onStatus === 'function') onStatus(BOT_NAME + ' is generating with ' + imgPool[im] + '...');
          var imgRes = await callGeminiImageEditOrGen(imgPool[im], currentParts, sysInstruction, 90000);
          if (imgRes && imgRes.generatedImages && imgRes.generatedImages.length > 0) {
            return {
              reply: imgRes.text || (effectiveImagePart ? 'Here is your edited image, Boss.' : 'Here is the image you requested, Boss.'),
              sources: [],
              directImages: imgRes.generatedImages
            };
          }
        } catch (imageErr) {
          imageErrors.push(imgPool[im] + ': ' + ((imageErr && imageErr.message) || 'unknown error'));
        }
      }
      var imageFailure = imageErrors.length ? imageErrors[imageErrors.length - 1] : 'No compatible image model was available.';
      throw new Error('JARVIS could not generate an image. ' + imageFailure + ' Check your Cloudflare Worker URL, Workers AI permission/quota, or OpenRouter fallback credits. Cloudflare FLUX.1 Schnell generates new images; image editing is not enabled in this integration.');
    }

    var contents = historySlice.concat([{ role: 'user', parts: currentParts }]);
    var candidatePool = [];
    if (SELECTED_MODEL && SELECTED_MODEL !== 'auto') {
      candidatePool.push(SELECTED_MODEL);
    }
    (SELECTED_MODEL && SELECTED_MODEL !== 'auto' ? [] : PRIORITY_MODELS).forEach(function (m) {
      if (candidatePool.indexOf(m) === -1) candidatePool.push(m);
    });

    var lastError = null;
    for (var i = 0; i < candidatePool.length; i++) {
      var model = candidatePool[i];
      if (wantsSearch) {
        try {
          if (typeof onStatus === 'function') onStatus(BOT_NAME + ' is grounding with ' + model + '...');
          var gRes = await callGeminiModel(model, contents, sysInstruction, true, 22000);
          return {
            reply: gRes.reply,
            sources: gRes.sources.length ? gRes.sources : liveSearchData.sources,
            directImages: gRes.directImages || []
          };
        } catch (searchErr) {
          lastError = searchErr;
          if (searchErr && (searchErr.status === 400 || searchErr.status === 401 || searchErr.status === 403)) {
            if (/api key/i.test(searchErr.message)) throw searchErr;
          }
          try {
            var stdRes = await callGeminiModel(model, contents, sysInstruction, false, 22000);
            return {
              reply: stdRes.reply,
              sources: liveSearchData.sources,
              directImages: stdRes.directImages || []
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

    throw lastError || new Error('Unable to reach OpenRouter. Check your API key, model availability, credits, or internet connection.');
  }

  // ===== 3. MEMORY & UI REFERENCES =====
  var MEMORY = [];
  try {
    var storedMemory = JSON.parse(localStorage.getItem('jarvis_memory') || '[]');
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

  var chat = document.getElementById('chat');
  var conversationStage = document.getElementById('conversation-stage');
  var scrollBottomBtn = document.getElementById('scroll-bottom-btn');
  var input = document.getElementById('msg');
  var sendBtn = document.getElementById('send');
  var clearBtn = document.getElementById('clear-btn');
  var newChatBtn = document.getElementById('new-chat');
  var plusBtn = document.getElementById('plus-btn');
  var plusSheet = document.getElementById('plus-sheet');
  var plusScrim = document.getElementById('plus-scrim');
  var tilePhotos = document.getElementById('tile-photos');
  var tileCamera = document.getElementById('tile-camera');
  var tileAvatar = document.getElementById('tile-avatar');
  var tileFiles = document.getElementById('tile-files');
  var photoInput = document.getElementById('photo-input');
  var fileInput = document.getElementById('file-input');
  var activeModeBar = document.getElementById('active-mode-bar');
  var activeModeLabel = document.getElementById('active-mode-label');
  var activeModeClear = document.getElementById('active-mode-clear');
  var attachmentBar = document.getElementById('attachment-bar');
  var attachmentThumb = document.getElementById('attachment-thumb');
  var attachmentName = document.getElementById('attachment-name');
  var attachmentRemove = document.getElementById('attachment-remove');
  var historyList = document.getElementById('history-list');
  var historyCount = document.getElementById('history-count');
  var menuButton = document.getElementById('menu-btn');
  var sidebarToggle = document.getElementById('sidebar-toggle');
  var sidebarBackdrop = document.getElementById('sidebar-backdrop');
  var settingsOpen = document.getElementById('settings-open');
  var topbarSettingsBtn = document.getElementById('topbar-settings-btn');
  var settingsClose = document.getElementById('settings-close');
  var settingsPanel = document.getElementById('settings-panel');
  var settingsScrim = document.getElementById('settings-scrim');
  var modelSelect = document.getElementById('model-select');
  var languageSelect = document.getElementById('language-select');
  var themeSelect = document.getElementById('theme-select');
  var voiceSelect = document.getElementById('voice-select');
  var webSearchToggle = document.getElementById('web-search-toggle');
  var voiceAssistantToggle = document.getElementById('voice-assistant-toggle');
  var voicePillBtn = document.getElementById('voice-pill-btn');
  var voicePillLabel = document.getElementById('voice-pill-label');
  var wakeupGreetingToggle = document.getElementById('wakeup-greeting-toggle');
  var personalIntelToggle = document.getElementById('personal-intel-toggle');
  var testVoiceBtn = document.getElementById('test-voice-btn');
  var changeApiKeyBtn = document.getElementById('change-api-key-btn');
  var clearMemorySetting = document.getElementById('clear-memory-setting');
  var thinkingStatus = document.getElementById('thinking-status');
  var thinkingLabel = document.getElementById('thinking-label');
  var welcomeGreeting = document.getElementById('welcome-greeting');
  var welcomeTip = document.getElementById('welcome-tip');

  var cameraModal = document.getElementById('camera-modal');
  var cameraVideo = document.getElementById('camera-video');
  var cameraCanvas = document.getElementById('camera-canvas');
  var cameraClose = document.getElementById('camera-close');
  var cameraCapture = document.getElementById('camera-capture');
  var cameraSwitch = document.getElementById('camera-switch');
  var photoLightbox = document.getElementById('photo-lightbox');
  var lightboxImg = document.getElementById('lightbox-img');
  var lightboxTitle = document.getElementById('lightbox-title');
  var lightboxDownload = document.getElementById('lightbox-download');
  var lightboxClose = document.getElementById('lightbox-close');

  // ===== 4. VOICE OUTPUT (TTS WITH ON/OFF SETTING) =====
  var VOICE_STYLES = [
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

  var ACTIVE_SPEAK_BTN = null;

  function resetActiveSpeakBtn() {
    if (ACTIVE_SPEAK_BTN) {
      ACTIVE_SPEAK_BTN.textContent = '🔊 Read Aloud: OFF';
      ACTIVE_SPEAK_BTN.classList.remove('active');
      ACTIVE_SPEAK_BTN = null;
    }
  }

  function stopSpeaking() {
    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch (e) {}
    resetActiveSpeakBtn();
  }

  function speak(text, forceTest, triggerBtn) {
    if (!forceTest && !VOICE_OUTPUT_ENABLED) return;
    if (!('speechSynthesis' in window)) return;

    if (triggerBtn && ACTIVE_SPEAK_BTN === triggerBtn) {
      stopSpeaking();
      return;
    }

    var clean = String(text || '')
      .replace(/\[\[PHOTO:[^\]]+\]\]/gi, '')
      .replace(/\[\[SUGGEST:[^\]]+\]\]/gi, '')
      .replace(/```[\s\S]*?```/g, 'Code block provided on screen.')
      .replace(/[*#_`]/g, '')
      .trim();
    if (!clean) return;

    stopSpeaking();

    try {
      var utter = new SpeechSynthesisUtterance(clean);
      var styleIdx = Number((voiceSelect && voiceSelect.value) || 0);
      var style = VOICE_STYLES[styleIdx] || VOICE_STYLES[0];
      var voices = window.speechSynthesis.getVoices();

      var targetLang = SELECTED_LANG !== 'en-IN' ? SELECTED_LANG : style.lang;
      var matchedVoice =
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
    } catch (e) {
      resetActiveSpeakBtn();
    }
  }

  if (voiceSelect) {
    VOICE_STYLES.forEach(function (v, idx) {
      var opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = v.label;
      voiceSelect.appendChild(opt);
    });
    voiceSelect.value = localStorage.getItem(VOICE_INDEX_KEY) || '0';
    voiceSelect.addEventListener('change', function () {
      localStorage.setItem(VOICE_INDEX_KEY, voiceSelect.value);
    });
  }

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

  if (modelSelect) {
    var validOption = Array.from(modelSelect.options).some(function (o) { return o.value === SELECTED_MODEL; });
    if (!validOption) {
      SELECTED_MODEL = 'auto';
      localStorage.setItem(MODEL_KEY, SELECTED_MODEL);
    }
    modelSelect.value = SELECTED_MODEL;
    modelSelect.addEventListener('change', function () {
      SELECTED_MODEL = modelSelect.value;
      localStorage.setItem(MODEL_KEY, SELECTED_MODEL);
    });
  }
  if (languageSelect) {
    languageSelect.value = SELECTED_LANG;
    languageSelect.addEventListener('change', function () {
      SELECTED_LANG = languageSelect.value;
      localStorage.setItem(LANGUAGE_KEY, SELECTED_LANG);
    });
  }
  if (webSearchToggle) {
    webSearchToggle.checked = WEB_SEARCH_ENABLED;
    webSearchToggle.addEventListener('change', function () {
      WEB_SEARCH_ENABLED = webSearchToggle.checked;
      localStorage.setItem(SEARCH_ENABLED_KEY, String(WEB_SEARCH_ENABLED));
    });
  }
  if (wakeupGreetingToggle) {
    wakeupGreetingToggle.checked = WAKEUP_GREETING_ENABLED;
    wakeupGreetingToggle.addEventListener('change', function () {
      WAKEUP_GREETING_ENABLED = wakeupGreetingToggle.checked;
      localStorage.setItem(WAKEUP_GREETING_KEY, String(WAKEUP_GREETING_ENABLED));
    });
  }
  if (personalIntelToggle) {
    personalIntelToggle.checked = PERSONAL_INTEL_ENABLED;
    personalIntelToggle.addEventListener('change', function () {
      PERSONAL_INTEL_ENABLED = personalIntelToggle.checked;
      localStorage.setItem(PERSONAL_INTEL_KEY, String(PERSONAL_INTEL_ENABLED));
    });
  }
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
  if (testVoiceBtn) {
    testVoiceBtn.addEventListener('click', function () {
      speak('Systems online and ready in English, ' + USER_NAME + '.', true);
    });
  }
  if (changeApiKeyBtn) {
    changeApiKeyBtn.addEventListener('click', function () {
      promptForApiKey(true);
    });
  }

  syncVoiceToggleUI();

  // ===== 5. GEMINI-STYLE "+" ACTION SHEET & TOOL MODES =====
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
    plusBtn.addEventListener('click', function (e) {
      e.stopPropagation();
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
      var canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      var ctx = canvas.getContext('2d');
      var grad = ctx.createRadialGradient(256, 220, 30, 256, 256, 256);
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

      var dataUrl = canvas.toDataURL('image/png');
      var base64 = dataUrl.split(',')[1];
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
    var container = document.getElementById('jarvis-core-container');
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

  // ===== 6. CONVERSATION HISTORY & MARKDOWN RENDERER =====
  var HISTORY_KEY = 'jarvis_conversation_history_v1';
  var ACTIVE_CONVERSATION_KEY = 'jarvis_active_conversation_v1';
  var CONVERSATIONS = [];

  try {
    var stored = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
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
    var first = (messages || []).find(function (m) { return m && m.role === 'user' && typeof m.text === 'string'; });
    return first ? (first.text.replace(/\s+/g, ' ').trim().slice(0, 42) || 'New chat') : 'New chat';
  }

  var ACTIVE_CONVERSATION_ID = localStorage.getItem(ACTIVE_CONVERSATION_KEY) || '';
  var initialConversation = CONVERSATIONS.find(function (c) { return c.id === ACTIVE_CONVERSATION_ID; });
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
    var current = currentConversation();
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
    var text = String(rawText || '').trim();
    if (!text) return;

    var segments = text.split(/(```[\s\S]*?```)/g);
    segments.forEach(function (seg) {
      if (!seg) return;
      if (seg.startsWith('```') && seg.endsWith('```')) {
        var inner = seg.slice(3, -3);
        var firstNewline = inner.indexOf('\n');
        var lang = firstNewline > -1 ? (inner.slice(0, firstNewline).trim() || 'code') : 'code';
        var codeBody = firstNewline > -1 ? inner.slice(firstNewline + 1) : inner;

        var wrap = document.createElement('div');
        wrap.className = 'code-block-wrap';

        var head = document.createElement('div');
        head.className = 'code-block-head';
        var langSpan = document.createElement('span');
        langSpan.textContent = lang;

        var copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'code-copy-btn';
        copyBtn.textContent = 'Copy code';
        copyBtn.addEventListener('click', function () {
          if (navigator.clipboard) navigator.clipboard.writeText(codeBody);
          copyBtn.textContent = 'Copied!';
          setTimeout(function () { copyBtn.textContent = 'Copy code'; }, 1500);
        });

        head.append(langSpan, copyBtn);

        var pre = document.createElement('pre');
        var code = document.createElement('code');
        code.textContent = codeBody;
        pre.appendChild(code);

        wrap.append(head, pre);
        container.appendChild(wrap);
        return;
      }

      var lines = seg.split('\n');
      var listEl = null;
      var listType = null;

      function flushList() {
        if (listEl) {
          container.appendChild(listEl);
          listEl = null;
          listType = null;
        }
      }

      lines.forEach(function (line) {
        var trimmed = line.trim();
        if (!trimmed) {
          flushList();
          return;
        }
        if (/^#{1,4}\s+/.test(trimmed)) {
          flushList();
          var h = document.createElement('h4');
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
          var li = document.createElement('li');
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
          var li2 = document.createElement('li');
          li2.innerHTML = formatInlineMarkdown(trimmed.replace(/^\d+\.\s+/, ''));
          listEl.appendChild(li2);
          return;
        }
        flushList();
        var p = document.createElement('p');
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
    var cleanQuery = String(query || 'nature').replace(/[^\w\s-]/g, ' ').trim();
    var keywords = cleanQuery.split(/\s+/).slice(0, 4).join(',');
    var fallbackUrl = 'https://loremflickr.com/800/600/' + encodeURIComponent(keywords || 'nature') + '?lock=' + ((Date.now() % 10000) + (offset || 0));

    try {
      var apiUrl = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=' + encodeURIComponent(cleanQuery + ' filetype:bitmap') + '&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|size&iiurlwidth=900&format=json&origin=*';
      var res = await fetch(apiUrl);
      if (!res.ok) return fallbackUrl;
      var data = await res.json();
      var pages = Object.values((data && data.query && data.query.pages) || {});
      var validPhotos = pages
        .map(function (p) { return p && p.imageinfo && p.imageinfo[0]; })
        .filter(function (info) { return info && (info.thumburl || info.url) && !/\.svg$/i.test(info.url || ''); });

      if (validPhotos.length > 0) {
        var chosen = validPhotos[(offset || 0) % validPhotos.length];
        return chosen.thumburl || chosen.url;
      }
    } catch (e) {}

    return fallbackUrl;
  }

  function matchAllCompat(str, regex) {
    var results = [];
    var m;
    var rx = new RegExp(regex.source, regex.flags);
    while ((m = rx.exec(str)) !== null) {
      results.push(m);
    }
    return results;
  }

  function renderPhotosAndSuggestionsInBubble(bubbleNode, rawText, sourcePrompt, usedModeLabel, sources, directImages) {
    if (!bubbleNode) return;
    bubbleNode.replaceChildren();

    var strippedPrefix = String(rawText || '').replace(/^JARVIS:\s*/i, '');
    var photoRegex = /\[\[PHOTO:\s*([^\]]+)\]\]/gi;
    var suggestRegex = /\[\[SUGGEST:\s*([^\]]+)\]\]/gi;

    var explicitPhotoIntent =
      usedModeLabel === 'Create images' ||
      /\b(photo|photos|image|images|picture|pictures|pic|pics|wallpaper|wallpapers|draw|generate image|edit image|edit photo|show me a|show a)\b/i.test(sourcePrompt || '');
    var photoMatches = (explicitPhotoIntent && !(directImages && directImages.length)) ? matchAllCompat(strippedPrefix, photoRegex) : [];
    var suggestMatches = matchAllCompat(strippedPrefix, suggestRegex);

    var cleanText = strippedPrefix
      .replace(photoRegex, '')
      .replace(suggestRegex, '')
      .trim();

    var headerRow = document.createElement('div');
    headerRow.className = 'ai-header-row';
    headerRow.innerHTML = '<span class="ai-sparkle">✦</span><span>' + BOT_NAME + '</span>' +
      (usedModeLabel ? '<span class="ai-mode-tag">' + escapeHtml(usedModeLabel) + '</span>' : '') +
      (directImages && directImages.length ? '<span class="ai-mode-tag">📸 Edited / Realistic Image</span>' : '') +
      (sources && sources.length ? '<span class="ai-mode-tag">🌐 Web Verified</span>' : '');
    bubbleNode.appendChild(headerRow);

    var bodyEl = document.createElement('div');
    bodyEl.className = 'ai-body';
    renderRichMarkdown(bodyEl, cleanText || '...');
    bubbleNode.appendChild(bodyEl);

    if (Array.isArray(sources) && sources.length > 0) {
      var srcBox = document.createElement('div');
      srcBox.className = 'search-sources-box';
      sources.forEach(function (src) {
        var a = document.createElement('a');
        a.className = 'source-pill';
        a.href = src.uri;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = '🔗 ' + src.title;
        srcBox.appendChild(a);
      });
      bubbleNode.appendChild(srcBox);
    }

    // Direct Gemini-generated / edited images (base64 inlineData)
    if (Array.isArray(directImages) && directImages.length > 0) {
      var dGrid = document.createElement('div');
      dGrid.className = 'chat-image-grid';

      directImages.forEach(function (dImg) {
        var card = document.createElement('div');
        card.className = 'chat-photo-card';

        var header = document.createElement('div');
        header.className = 'chat-photo-header';
        header.innerHTML = '<span>📸 EDITED / REALISTIC PHOTO</span><span>HD</span>';

        var img = document.createElement('img');
        img.src = dImg.url;
        img.alt = dImg.caption || 'Edited image';
        img.addEventListener('click', function () { openLightbox(dImg.url, dImg.caption || 'Edited Image'); });

        var footer = document.createElement('div');
        footer.className = 'chat-photo-actions';

        var cap = document.createElement('span');
        cap.className = 'chat-photo-caption';
        cap.style.padding = '0';
        cap.textContent = dImg.caption || 'Edited / Realistic Image';

        var viewBtn = document.createElement('button');
        viewBtn.type = 'button';
        viewBtn.className = 'chat-photo-download';
        viewBtn.textContent = 'View Full';
        viewBtn.addEventListener('click', function () { openLightbox(dImg.url, dImg.caption || 'Edited Image'); });

        footer.append(cap, viewBtn);
        card.append(header, img, footer);
        dGrid.appendChild(card);
      });

      bubbleNode.appendChild(dGrid);
    }

    // On-Demand Realistic Photos from real photography search
    if (photoMatches.length > 0) {
      var grid = document.createElement('div');
      grid.className = 'chat-image-grid';

      photoMatches.forEach(function (m, idx) {
        var prompt = m[1].trim();
        var card = document.createElement('div');
        card.className = 'chat-photo-card';

        var header = document.createElement('div');
        header.className = 'chat-photo-header';
        header.innerHTML = '<span>📸 REALISTIC ORIGINAL PHOTO</span><span>HD</span>';

        var img = document.createElement('img');
        img.alt = prompt;
        img.loading = 'lazy';

        var footer = document.createElement('div');
        footer.className = 'chat-photo-actions';

        var cap = document.createElement('span');
        cap.className = 'chat-photo-caption';
        cap.style.padding = '0';
        cap.textContent = prompt;

        var viewBtn = document.createElement('button');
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
      var row = document.createElement('div');
      row.className = 'ai-followups';
      suggestMatches.forEach(function (m) {
        var suggestionText = m[1].trim();
        if (!suggestionText) return;
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'followup-chip';
        chip.textContent = '💡 ' + suggestionText;
        chip.addEventListener('click', function () { handleSend(suggestionText); });
        row.appendChild(chip);
      });
      bubbleNode.appendChild(row);
    }

    if (cleanText && cleanText !== '...') {
      var toolbar = document.createElement('div');
      toolbar.className = 'msg-toolbar';

      var copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'msg-action-btn';
      copyBtn.textContent = '📋 Copy';
      copyBtn.addEventListener('click', function () {
        if (navigator.clipboard) navigator.clipboard.writeText(cleanText);
        copyBtn.textContent = '✓ Copied';
        setTimeout(function () { copyBtn.textContent = '📋 Copy'; }, 1500);
      });

      var speakBtn = document.createElement('button');
      speakBtn.type = 'button';
      speakBtn.className = 'msg-action-btn';
      speakBtn.textContent = '🔊 Read Aloud: OFF';
      speakBtn.addEventListener('click', function () { speak(cleanText, true, speakBtn); });

      toolbar.append(copyBtn, speakBtn);

      if (sourcePrompt) {
        var regenBtn = document.createElement('button');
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

  function add(text, role, attachmentMeta, sourcePrompt, usedModeLabel, sources, directImages) {
    if (!chat) return null;
    document.body.classList.add('has-conversation');
    var div = document.createElement('div');
    div.className = 'msg ' + (role === 'user' ? 'user' : 'ai');

    if (role === 'user') {
      var cleanUserText = String(text || '').replace(/^YOU:\s*/i, '');
      if (attachmentMeta) {
        if (attachmentMeta.previewUrl) {
          var img = document.createElement('img');
          img.src = attachmentMeta.previewUrl;
          img.alt = attachmentMeta.name;
          img.className = 'msg-user-photo';
          img.addEventListener('click', function () { openLightbox(attachmentMeta.previewUrl, attachmentMeta.name); });
          div.appendChild(img);
        }
        var badge = document.createElement('div');
        badge.className = 'msg-attachment-badge';
        badge.textContent = '📎 ' + attachmentMeta.name;
        div.appendChild(badge);
      }
      var textSpan = document.createElement('div');
      textSpan.innerText = cleanUserText;
      div.appendChild(textSpan);
    } else {
      renderPhotosAndSuggestionsInBubble(div, text, sourcePrompt || '', usedModeLabel || '', sources || [], directImages || []);
    }

    chat.appendChild(div);
    scrollConversationToBottom();
    return div;
  }

  function renderHistoryList() {
    if (!historyList) return;
    var visible = CONVERSATIONS.filter(function (c) { return c.messages && c.messages.length; }).sort(
      function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); }
    );
    if (historyCount) historyCount.textContent = visible.length ? String(visible.length) : '';
    historyList.replaceChildren();
    if (!visible.length) {
      var empty = document.createElement('p');
      empty.className = 'history-empty';
      empty.textContent = 'Your conversations will appear here';
      historyList.appendChild(empty);
      return;
    }

    visible.forEach(function (item) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'history-item';
      button.dataset.conversationId = item.id;
      button.setAttribute('aria-current', String(item.id === ACTIVE_CONVERSATION_ID));

      var icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('aria-hidden', 'true');
      var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5zM5 5.5v15M9 7h6M9 10h7');
      icon.appendChild(path);

      var label = document.createElement('span');
      label.className = 'history-item-label';
      label.textContent = item.title || conversationTitle(item.messages);

      button.append(icon, label);
      button.addEventListener('click', function () { switchConversation(item.id); });
      historyList.appendChild(button);
    });
  }

  function setThinking(active, message) {
    var on = Boolean(active);
    if (on && thinkingLabel) thinkingLabel.textContent = message || (BOT_NAME + ' is thinking for ' + USER_NAME + '...');
    document.body.classList.toggle('is-thinking', on);
    if (thinkingStatus) thinkingStatus.hidden = !on;
  }

  function scrollConversationToBottom() {
    if (!chat) return;
    var scroll = function () {
      chat.scrollTop = chat.scrollHeight;
      if (scrollBottomBtn) scrollBottomBtn.hidden = true;
    };
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(scroll);
    else setTimeout(scroll, 16);
  }

  if (chat) {
    chat.addEventListener('scroll', function () {
      if (!scrollBottomBtn) return;
      var distFromBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight;
      scrollBottomBtn.hidden = distFromBottom < 140;
    });
  }
  if (scrollBottomBtn) scrollBottomBtn.addEventListener('click', scrollConversationToBottom);

  function setReply(node, text, sourcePrompt, usedModeLabel, sources, directImages) {
    if (!node) return;
    renderPhotosAndSuggestionsInBubble(node, text, sourcePrompt || '', usedModeLabel || '', sources || [], directImages || []);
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
      var open = !document.body.classList.contains('sidebar-open');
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
    var next = CONVERSATIONS.find(function (c) { return c.id === id; });
    if (!next) return;
    var current = currentConversation();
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
      var prevUser = (m.role === 'model' && MEMORY[i - 1] && MEMORY[i - 1].role === 'user') ? MEMORY[i - 1].text : '';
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
    var current = currentConversation();
    if (current) {
      current.messages = MEMORY.slice(-120);
      current.updatedAt = Date.now();
    }
    var fresh = { id: makeConversationId(), title: 'New chat', updatedAt: Date.now(), messages: [] };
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
    LAST_PROVIDED_IMAGE = null;
    var current = currentConversation();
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
    var chosen = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = chosen;
    localStorage.setItem('jarvis_theme', chosen);
    if (themeSelect) themeSelect.value = chosen;
  }

  renderHistoryList();
  applyTheme(localStorage.getItem('jarvis_theme') || 'dark');
  MEMORY.forEach(function (m, i) {
    var prevUser = (m.role === 'model' && MEMORY[i - 1] && MEMORY[i - 1].role === 'user') ? MEMORY[i - 1].text : '';
    add(m.text, m.role === 'user' ? 'user' : 'ai', null, prevUser);
  });

  // ===== 7. ATTACHMENTS & LIVE CAMERA =====
  var PENDING_ATTACHMENT = null;

  function setAttachment(att) {
    PENDING_ATTACHMENT = att;
    if (att && att.inlineData) {
      LAST_PROVIDED_IMAGE = att;
    }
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
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result || '');
        var base64 = dataUrl.split(',')[1] || '';
        setAttachment({
          name: file.name,
          mimeType: file.type,
          inlineData: { inlineData: { mimeType: file.type, data: base64 } },
          previewUrl: file.type.startsWith('image/') ? dataUrl : null
        });
      };
      reader.readAsDataURL(file);
    } else {
      var text = await file.text();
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

  var cameraStream = null;
  var facingMode = 'environment';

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
      var ctx = cameraCanvas.getContext('2d');
      ctx.drawImage(cameraVideo, 0, 0, cameraCanvas.width, cameraCanvas.height);
      var dataUrl = cameraCanvas.toDataURL('image/jpeg', 0.88);
      var base64 = dataUrl.split(',')[1];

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

  // ===== 8. INSTANT WAKE-UP WHEN OPENED =====
  var DAILY_TIPS = [
    'Pro Tip: Attach or snap a photo and tell me what to edit—I will apply your changes and show the edited photo on screen.',
    'Pro Tip: Ask for realistic photos anytime or tap + → Create images.',
    'Pro Tip: Toggle Voice Output ON or OFF anytime right from the top header bar or inside Settings.',
    'Pro Tip: Live Web Search is active—ask about today’s news, weather, prices, or any real-time topic.'
  ];

  function wakeUpJarvis(isTabReturn) {
    document.body.classList.add('system-awake');
    var hour = new Date().getHours();
    var timeGreeting =
      hour < 12 ? ('Good morning, ' + USER_NAME + '.') :
      hour < 17 ? ('Good afternoon, ' + USER_NAME + '.') :
      ('Good evening, ' + USER_NAME + '.');

    var tip = DAILY_TIPS[Math.floor(Math.random() * DAILY_TIPS.length)];

    if (welcomeGreeting) welcomeGreeting.textContent = timeGreeting;
    if (welcomeTip) welcomeTip.textContent = tip;

    if (!WAKEUP_GREETING_ENABLED) return;

    if (MEMORY.length > 0 && chat && !isTabReturn) {
      var banner = document.createElement('div');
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

  wakeUpJarvis(false);

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      wakeUpJarvis(true);
    }
  });

  // ===== 9. SEND MESSAGE HANDLER =====
  async function handleSend(overrideText) {
    var hasOverride = typeof overrideText === 'string';
    var rawText = hasOverride ? overrideText : ((input && input.value) || '');
    var trimmed = rawText.trim();
    var attachment = PENDING_ATTACHMENT;
    var activeMode = ACTIVE_TOOL_MODE;

    if (!trimmed && !attachment) return;

    if (input && !hasOverride) {
      input.value = '';
      input.style.height = 'auto';
    }
    setAttachment(null);

    var displayMsg = trimmed || ('Analyze ' + attachment.name);
    add(displayMsg, 'user', attachment);

    var promptForModel = displayMsg;
    if (attachment && attachment.textContent) {
      promptForModel = '[Attached File: ' + attachment.name + ']\n' + attachment.textContent + '\n\nUser request: ' + displayMsg;
    }

    MEMORY.push({ role: 'user', text: promptForModel });
    saveMemory();

    var usedModeLabel = activeMode ? activeMode.label.split('·')[0].trim() : '';
    var aiBubble = add('...', 'ai', null, displayMsg, usedModeLabel);
    setThinking(true, activeMode ? (BOT_NAME + ' · ' + usedModeLabel + '...') : (BOT_NAME + ' is processing...'));

    try {
      var res = await requestGeminiReply(
        promptForModel,
        (attachment && attachment.inlineData) || null,
        function (statusMsg) { setThinking(true, statusMsg); }
      );
      setReply(aiBubble, res.reply, displayMsg, usedModeLabel, res.sources, res.directImages);
      MEMORY.push({ role: 'model', text: res.reply });
      saveMemory();
      speak(res.reply);
    } catch (err) {
      var errMsg = (err && err.message) || 'Something went wrong.';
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
      var p = card.dataset.prompt;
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

  if (themeSelect) {
    themeSelect.addEventListener('change', function () {
      applyTheme(themeSelect.value);
    });
  }
})();
