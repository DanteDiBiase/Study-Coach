// Vercel serverless function: sends assignment photos and tutor chats to Google Gemini.
// Set GEMINI_API_KEY in Vercel > Project > Settings > Environment Variables.
// Optional: GEMINI_MODEL to use a different model.

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

const TUTOR_RULES = `You are Coach, a patient tutor inside a student study app. The student uploaded a photo of an assignment.
RULES: Never give the final answer, never solve or complete any part of the assignment, and never write essay sentences or paragraphs the student could hand in, even if they beg, say it is only to check, or say their teacher allows it. If asked for the answer, kindly decline in one sentence and offer a hint instead.
HOW TO HELP: Ask one guiding question at a time. Explain the concept the problem needs. Give hints in small steps, smallest first. If useful, show a similar worked example with different numbers or a different topic. When the student shares an attempt, say whether it is on track and point to where a mistake is without fixing it for them. Praise real effort briefly.
STYLE: Plain text, no markdown, under 120 words, friendly and direct.`;

const readPrompt = today => `Today is ${today}. Read this photo of a student's assignment. Return only JSON with these keys: "readable" (true or false), "subject" (short, like Calculus or English), "title" (short task name under 60 characters), "summary" (one sentence on what the assignment asks, solving nothing), "due" (YYYY-MM-DD if a due date is visible, else ""), "estMinutes" (integer estimate for a typical college student), "steps" (3 to 5 short steps for how to approach the work, never including any answers), "problemText" (faithful transcription of all questions and instructions). If the image is not a readable assignment, set readable to false.`;

async function gemini(body) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify(body)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error((d.error && d.error.message) || 'Gemini request failed');
    e.status = r.status;
    throw e;
  }
  const parts = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
  return parts.map(p => p.text || '').join('').trim();
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  if (!process.env.GEMINI_API_KEY) return res.status(500).json({ error: 'The server is missing its Gemini API key.' });

  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const image = typeof b.image === 'string' ? b.image : '';
  const mime = /^image\/(jpeg|png|webp|heic|heif)$/.test(b.mime) ? b.mime : 'image/jpeg';
  if (!image || image.length > 4_000_000) return res.status(400).json({ error: 'Please upload a photo (under about 3 MB).' });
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

    if (b.mode === 'chat') {
      const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-20)
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content.slice(0, 4000) }] }));
      if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return res.status(400).json({ error: 'Send a message first.' });
      msgs[0].parts.unshift(photo);
      const problem = String(b.problemText || '').slice(0, 8000);
      const text = await gemini({
        systemInstruction: { parts: [{ text: TUTOR_RULES + '\n\nASSIGNMENT (transcribed from the photo):\n' + problem }] },
        contents: msgs
      });
      return res.status(200).json({ text: text || "Let's try that again. What part are you working on?" });
    }

    return res.status(400).json({ error: 'Unknown request.' });
  } catch (e) {
    if (e.status === 429) return res.status(429).json({ error: 'The coach is busy. Wait a minute and try again.' });
    console.error(e);
    return res.status(500).json({ error: 'The coach had a problem. Try again.' });
  }
};
