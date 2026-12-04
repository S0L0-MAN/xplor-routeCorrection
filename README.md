# Xplor Route Correction

Map-first dashboard for cleaning bus-route data: load routes for a district from the database,
scan them for misplaced stops (Gemini + Google Places), review each correction on the map
before/after, and check stop order against GPS trips.

| Folder | Contents |
|---|---|
| [`frontend/`](frontend/) | React + Vite dashboard ([setup and details](frontend/README.md)) |
| [`docs/apis/`](docs/apis/route-correction-apis.md) | Route Correction API reference |
| [`logo/`](logo/) | Xplor brand assets |

## Quick start

```bash
cd frontend
npm install
cp .env.example .env   # then fill in JWT_TOKEN and GEMINI_API_KEY
npm run dev            # http://localhost:5173
```

The dashboard expects the internal server's read-only route export
(`/api/route-correction/districts`, `/routes`, `/route-stops`) on `http://127.0.0.1:8000`, and the
Route Correction API at `VITE_API_BASE_URL`.
