# VibeTrack 🎧

An **AI Photo-to-Song Matcher** web app that analyzes your photos to match **trending Instagram songs** and **aesthetic one-line captions** based on your photo.

## ✨ Features

- **Photo-to-Vibe Matching:** Upload any portrait, selfie, group photo, or pet photo to detect the mood and get tailored music + caption matches.
- **Smart Living-Subject Validation:** Automatically rejects screenshots, UI mockups, text images, and non-living objects with a friendly prompt.
- **Dual-Provider AI Fallback:** Uses **Google Gemini** as primary and **Groq Vision** as automatic fallback for fast, reliable uptime.
- **Strict Language & Vibe Filters:** Supports `Mixed`, `Hindi`, `Punjabi`, and `English` paired with `Aesthetic`, `Romantic`, `Sad`, `Chill`, and `Swag`.
- **2026 Trending Reference Pool:** Prioritizes viral Instagram Reels/Stories tracks from top Punjabi, Hindi, and English artists.
- **100% Playable Previews + Spotify Links:** Uses the iTunes Search API with a 7-candidate filter to guarantee 5 playable 30s audio previews, plus direct **Listen on Spotify** deep links.
- **One-Line Captions:** Generates 5 short, photo-matched Instagram captions with one-click copy.
- **Rate Limited & Analytics Ready:** Protected with `express-rate-limit` (12 requests / 15 min per IP) and integrated with **Vercel Web Analytics**.

## 🛠️ Tech Stack

- **Frontend:** React, Vite, Tailwind CSS, Vercel Analytics
- **Backend:** Node.js, Express, `express-rate-limit`, CORS
- **AI & Media:** Gemini API, Groq Vision API, iTunes Search API

## 🚀 Getting Started

### 1. Clone the repository
```bash
git clone [https://github.com/Priyanshu12334/vibetrack.git](https://github.com/Priyanshu12334/vibetrack.git)
cd vibetrack
```

### 2. Backend Setup
```bash
cd backend
npm install
```
Create a `.env` file inside `backend/`:
```env
PORT=5000
GEMINI_API_KEY=your_gemini_api_key
GROQ_API_KEY=your_groq_api_key
```
Start the backend server:
```bash
npm start
```

### 3. Frontend Setup
```bash
cd ../frontend
npm install
```
Create a `.env` file inside `frontend/` (for production deployment):
```env
VITE_API_URL=http://localhost:5000
```
Start the frontend dev server:
```bash
npm run dev
```

## 👨‍💻 Author

**Priyanshu Suyal**
- Portfolio: [priyanshusuyal.vercel.app](https://priyanshusuyal.vercel.app)
- GitHub: [@Priyanshu12334](https://github.com/Priyanshu12334)
- LinkedIn: [priyanshu-suyal](https://www.linkedin.com/in/priyanshu-suyal-5732b224a)