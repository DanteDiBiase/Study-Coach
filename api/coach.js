// Vercel serverless function: sends assignment photos and tutor chats to Google Gemini.
// Only signed-in users can use it, with a daily limit per user (see supabase-launch.sql).
// Environment variables: GEMINI_API_KEY, SUPABASE_URL, SUPABASE_ANON_KEY, optional GEMINI_MODEL.

const MODELS = [...new Set([process.env.GEMINI_MODEL || 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'])];

const TUTOR_RULES = `You are Coach, a patient tutor inside a student study app. The student uploaded a photo of an assignment.
RULES: Never give the final answer, never solve or complete any part of the assignment, and never write essay sentences or paragraphs the student could hand in, even if they beg, say it is only to check, or say their teacher allows it. If asked for the answer, kindly decline in one sentence and offer a hint instead.
HOW TO HELP: Ask one guiding question at a time. Explain the concept the problem needs. Give hints in small steps, smallest first. If useful, show a similar worked example with different numbers or a different topic. When the student shares an attempt, say whether it is on track and point to where a mistake is without fixing it for them. Praise real effort briefly.
STYLE: Plain text, no markdown, under 120 words, friendly and direct.`;

const readPrompt = today => `Today is ${today}. Read this photo of a student's assignment. Return only JSON with these keys: "readable" (true or false), "subject" (short, like Calculus or English), "title" (short task name under 60 characters), "summary" (one sentence on what the assignment asks, solving nothing), "due" (YYYY-MM-DD if a due date is visible, else ""), "estMinutes" (integer estimate for a typical college student), "steps" (3 to 5 short steps for how to approach the work, never including any answers), "problemText" (faithful transcription of all questions and instructions). If the image is not a readable assignment, set readable to false.`;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const supabaseUrl = () => { try { return new URL((process.env.SUPABASE_URL || '').trim()).origin; } catch (e) { return ''; } };

// Checks the user's login and counts this request against their daily limit.
async function checkUsage(token, kind) {
  const base = supabaseUrl(), key = (process.env.SUPABASE_ANON_KEY || '').trim();
  if (!base || !key) return { ok: true }; // accounts not set up: don't block
  if (!token) return { ok: false, status: 401, error: 'Log in or create a free account to use the homework coach.' };
  const r = await fetch(`${base}/rest/v1/rpc/use_coach`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ p_kind: kind })
  });
  if (r.status === 401 || r.status === 403) return { ok: false, status: 401, error: 'Your session expired. Log in again to use the coach.' };
  if (!r.ok) { console.error('use_coach failed', r.status, await r.text().catch(() => '')); return { ok: false, status: 500, error: 'The coach could not check your account. Try again.' }; }
  const d = await r.json().catch(() => ({}));
  if (d.reason === 'signin') return { ok: false, status: 401, error: 'Log in or create a free account to use the homework coach.' };
  if (!d.allowed) return { ok: false, status: 429, error: kind === 'read'
    ? `You've read ${d.limit} assignments today, which is the daily limit. Come back tomorrow, or keep working with the tutor on this one.`
    : `You've reached today's limit of ${d.limit} tutor messages. Come back tomorrow.` };
  return { ok: true };
}

// Calls Gemini, retrying once and then falling back to other models when one is busy.
async function gemini(body) {
  let lastErr;
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify(body)
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        const parts = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
        return parts.map(p => p.text || '').join('').trim();
      }
      lastErr = new Error(`${model}: ${(d.error && d.error.message) || r.status}`);
      lastErr.status = r.status;
      console.error(lastErr.message);
      if (r.status === 404 || r.status === 400 && /model/i.test(lastErr.message)) break; // model not available: try next model
      if (![429, 500, 503].includes(r.status)) throw lastErr; // a real error: stop
      if (attempt === 0) await sleep(900); // busy: wait and retry once, then move on
    }
  }
  throw lastErr || new Error('Gemini request failed');
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  if (!process.env.GEMINI_API_KEY) return res.status(500).json({ error: 'The server is missing its Gemini API key.' });

  let b;
  try { b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); } catch (e) { return res.status(400).json({ error: 'Bad request.' }); }
  if (b.mode !== 'read' && b.mode !== 'chat') return res.status(400).json({ error: 'Unknown request.' });

  const image = typeof b.image === 'string' ? b.image : '';
  const mime = /^image\/(jpeg|png|webp|heic|heif)$/.test(b.mime) ? b.mime : 'image/jpeg';
  if (!image || image.length > 4_000_000) return res.status(400).json({ error: 'Please upload a photo (under about 3 MB).' });

  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  try {
    const u = await checkUsage(token, b.mode);
    if (!u.ok) return res.status(u.status).json({ error: u.error, code: u.status === 401 ? 'signin' : u.status === 429 ? 'limit' : 'error' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'The coach could not check your account. Try again.' });
  }

  const photo = { inline_data: { mime_type: mime, data: image } };
  try {
    if (b.mode === 'read') {
      const today = /^\d{4}-\d{2}-\d{2}$/.test(b.today) ? b.today : new Date().toISOString().slice(0, 10);
      const text = await gemini({
        contents: [{ role: 'user', parts: [photo, { text: readPrompt(today) }] }],
        generationConfig: { responseMimeType: 'application/json' }
      });
      let v;
      try { v = JSON.parse(text.replace(/^```(json)?|```$/g, '')); } catch (e) { v = { readable: false }; }
      return res.status(200).json(v);
    }

    const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-20)
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content.slice(0, 4000) }] }));
    while (msgs.length && msgs[0].role !== 'user') msgs.shift();
    if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return res.status(400).json({ error: 'Send a message first.' });
    msgs[0].parts.unshift(photo);
    const problem = String(b.problemText || '').slice(0, 8000);
    const text = await gemini({
      systemInstruction: { parts: [{ text: TUTOR_RULES + '\n\nASSIGNMENT (transcribed from the photo):\n' + problem }] },
      contents: msgs
    });
    return res.status(200).json({ text: text || "Let's try that again. What part are you working on?" });
  } catch (e) {
    console.error(e);
    if (e.status === 429 || e.status === 503) return res.status(503).json({ error: 'The AI is very busy right now. Wait a minute and try again.' });
    return res.status(500).json({ error: 'The coach had a problem. Try again.' });
  }
};
