# DCE Memo — Photo Booth

Pick a layout, shoot with your camera, design the strip, then download or print.
Guest photos stay on the device. Stickers are uploaded in the admin panel and stored in MongoDB.

**Couple date:** one partner shoots the left side and sends a private link; the other shoots the right side.
Photos are encrypted in the browser with the link's secret plus the couple date, so the server cannot read them.
MongoDB deletes each one after 7 days.

## Set up (once)

1. Install packages: `npm install`
2. In MongoDB Atlas, create a free cluster and a database user, and allow your IP under **Network Access**.
3. Open `.env` (copy it from `.env.example` if missing) and fill in:
   - `MONGODB_URI` — from Atlas > Connect > Drivers
   - `ADMIN_PASSWORD` — at least 8 characters

## Run

```
npm start
```

- Booth: http://localhost:5173
- Admin: http://localhost:5173/admin.html

Restart the server after changing `.env`.
The booth still works without a database; only stickers are unavailable.

## Deploy (Vercel)

Import the project and add `MONGODB_URI` and `ADMIN_PASSWORD` as environment variables.
Atlas must accept connections from Vercel (Network Access).

## Files

| What | Where |
| --- | --- |
| Server, sticker and couple date API | `server.js` |
| Couple date | `public/js/couple.js` |
| Booth page | `public/index.html`, `public/js/app.js` |
| Frames, layouts, filters | `public/js/render.js` |
| Admin panel | `public/admin.html`, `public/js/admin.js` |
| Colours (DCE theme) | top of `public/css/style.css` |
| Icons | `public/js/icons.js` |
| Logo | `public/Assets/Logo/Logo.png` |
