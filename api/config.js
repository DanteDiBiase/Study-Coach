// Gives the browser the public Supabase settings from Vercel environment variables.
// The anon key is meant to be public; row level security in setup.sql protects each user's data.
module.exports = (req, res) => {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) return res.status(404).json({ error: 'Supabase is not configured' });
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.status(200).json({ url, anonKey });
};
