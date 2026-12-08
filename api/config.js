module.exports = (req, res) => {
  let url = (process.env.SUPABASE_URL || '').trim();
  try { url = new URL(url).origin; } catch (e) {}
  const anonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  if (!url || !anonKey) return res.status(404).json({ error: 'Supabase is not configured' });
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ url, anonKey });
};
