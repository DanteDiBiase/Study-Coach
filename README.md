# Study Coach

A student time management app with an AI homework coach powered by Google Gemini.
Students can create an account (saved to Supabase, syncs across devices) or use it as a guest (saved in their browser).

## Files
- `index.html`: home page
- `app.html`: the app (log in / sign up / guest, planner, focus timer, homework coach, week view, time log)
- `api/coach.js`: sends assignment photos and tutor chats to Gemini
- `api/config.js`: gives the app your public Supabase settings
- `supabase-setup.sql`: creates the database table and security rules

## 1. Set up Supabase
1. Create a new project at https://supabase.com.
2. Go to SQL Editor > New query, paste everything from `supabase-setup.sql`, and click Run.
3. Go to Authentication > URL Configuration. Set Site URL to your Vercel link (for example https://study-coach.vercel.app) and add `https://YOUR-LINK/app.html` under Redirect URLs.
4. Optional for a class demo: Authentication > Sign In / Providers > Email > turn off "Confirm email" so new accounts work right away without an email link.
5. Go to Project Settings > API and copy the Project URL and the anon public key.

## 2. Deploy on Vercel
1. Put this folder in a new GitHub repo (keep the `api` folder).
2. In Vercel: Add New > Project > import the repo. No build settings needed.
3. Settings > Environment Variables, add:
   - `GEMINI_API_KEY`: free key from https://aistudio.google.com
   - `SUPABASE_URL`: your Supabase Project URL
   - `SUPABASE_ANON_KEY`: your Supabase anon public key
4. Redeploy so the variables take effect.

Optional: set `GEMINI_MODEL` to use a different Gemini model (default `gemini-3.8-flash`).

If the Supabase variables are missing, the app still works in guest mode.
