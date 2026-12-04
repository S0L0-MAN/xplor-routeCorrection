# Route Correction APIs

API documentation · Xplor internal server · module `app/api/route_correction/route_correction.py`

## Contents

1. [Overview](#1-overview)
2. [Authentication and API keys](#2-authentication-and-api-keys)
3. [POST /fix-stops — correct stop coordinates](#3-post-fix-stops)
4. [GET /download/{job_id} — download the corrected CSV](#4-get-downloadjob_id)
5. [POST /route-order — validate stop order](#5-post-route-order)
6. [Error reference](#6-error-reference)
7. [Configuration and deployment](#7-configuration-and-deployment)
8. [Security notes](#8-security-notes)

---

## 1. Overview

Two tools for cleaning bus-route data, integrated from the standalone ROUTE-CORRECTION-APIs Flask projects into the main FastAPI server.

| Tool | What it does | Endpoints |
|---|---|---|
| Stop coordinate correction | Reads a routes CSV, asks Gemini which stops have anomalous GPS coordinates, finds corrected coordinates with Google Places, and returns an updated CSV. | `POST /fix-stops`<br>`GET /download/{job_id}` |
| Stop order validation | Clusters real trip GPS trails for a route and asks Gemini whether the official stop order is geographically consistent. Returns a recommendation only; nothing is modified. | `POST /route-order` |

**Base path:** `/api/route-correction`. All paths below are relative to it, for example `https://<host>/api/route-correction/fix-stops`.

## 2. Authentication and API keys

| Item | Where it goes | Details |
|---|---|---|
| JWT | `token` request header | Required on every endpoint. Same internal JWT used by the other dashboards. Missing header returns 422; invalid or expired token returns 401. |
| Gemini API key | Request body (`api_key`) | Required on `/fix-stops` (form field) and `/route-order` (JSON field). Never read from the server environment, never logged, never returned. |
| Google Places key | Server environment | `GOOGLE_PLACES_API_KEY`. Set by the server operator; clients do not send it. |

## 3. POST /fix-stops

```
POST /api/route-correction/fix-stops
```

Uploads a routes CSV and detects and corrects stops with anomalous coordinates, route by route, starting from the route position given in `count`. Content type: `multipart/form-data`.

### Headers

| Header | Required | Description |
|---|---|---|
| `token` | Yes | JWT. |

### Form fields

| Field | Type | Required | Description |
|---|---|---|---|
| `file` | file (CSV) | Yes | Routes CSV to process. See the column layout below. |
| `count` | integer | Yes | Route position to start from: a zero-based index into the distinct `route_id` values in file order. Processing continues from this route until all routes are done or an error stops it. |
| `api_key` | string | Yes | Gemini API key used for anomaly detection. |

### CSV layout

The CSV needs a `route_id` column and `location_id`, `latitude` and `longitude` columns (these are read by name). The stop data itself is read by column position, so keep the column order of the standard routes export:

| Position (1-based) | Meaning |
|---|---|
| 3 | Stop sequence key (orders the stops within a route) |
| 4 | Stop / location ID |
| 5 | Stop name |
| 6 | Latitude |
| 7 | Longitude |

### How it works

1. For each route, the distance and bearing between consecutive stops are calculated.
2. Gemini returns the stops that look anomalous (confidence of 0.60 or higher) based on distances, detours, direction changes and duplicate coordinates.
3. For each flagged stop, Google Places is searched for the stop name near its neighbouring stops (10 km bias). Stops with a result get the new coordinates; the rest are left unchanged.
4. The corrected coordinates are written for that `location_id` across the CSV and the next route is processed.

### Success response — 200

```json
{
  "response": "csv updated till 10...continue with route count as 11\nThe error that occured is []\n",
  "next_route_count": 10,
  "job_id": "3f9c1c0e2b7a4d5c8a1e6f0b9d2c4a77",
  "download_endpoint": "/api/route-correction/download/3f9c1c0e2b7a4d5c8a1e6f0b9d2c4a77"
}
```

| Field | Description |
|---|---|
| `response` | Status message. `CSV UPDATED SUCCESSFULLY` when every route has been processed; otherwise it states the route count to continue with and the reason processing stopped (any key in the error text is redacted). |
| `next_route_count` | Route position reached by this run. |
| `job_id` | Identifier of the output file for this run. |
| `download_endpoint` | Path to call to download the corrected CSV (see [section 4](#4-get-downloadjob_id)). |

### Continuing a partial run

1. Download the corrected CSV from `download_endpoint`.
2. Upload that corrected CSV (not the original) in the next request, with the `count` stated in `response`. This keeps earlier corrections.
3. Repeat until `response` is `CSV UPDATED SUCCESSFULLY`.

### Example

```bash
curl -X POST "https://<host>/api/route-correction/fix-stops" \
  -H "token: <JWT>" \
  -F "file=@routes.csv" \
  -F "count=0" \
  -F "api_key=<GEMINI_API_KEY>"
```

```python
import requests

base = "https://<host>/api/route-correction"
headers = {"token": "<JWT>"}

with open("routes.csv", "rb") as f:
    r = requests.post(
        f"{base}/fix-stops",
        headers=headers,
        files={"file": f},
        data={"count": 0, "api_key": "<GEMINI_API_KEY>"},
        timeout=1800,   # one Gemini call per route; large files take a while
    )
r.raise_for_status()
result = r.json()
print(result["response"])

csv = requests.get("https://<host>" + result["download_endpoint"], headers=headers)
open("updated_routes.csv", "wb").write(csv.content)
```

> **Note:** This request is long-running (at least one Gemini call per route). Use a generous client timeout and make sure any reverse proxy timeout allows it.

## 4. GET /download/{job_id}

```
GET /api/route-correction/download/{job_id}
```

Downloads the corrected CSV produced by a `/fix-stops` call.

| Parameter | In | Description |
|---|---|---|
| `job_id` | path | The `job_id` returned by `/fix-stops`. |
| `token` | header | JWT. |

**Response:** 200 with the CSV file (`text/csv`, downloaded as `processed_file.csv`). The response is the file itself, not JSON; save it in binary mode.

> **Note:** Output files are kept for 24 hours and then removed, so download promptly. Each run has its own file, so concurrent users do not overwrite each other.

```bash
curl -H "token: <JWT>" -o updated_routes.csv \
  "https://<host>/api/route-correction/download/<job_id>"
```

## 5. POST /route-order

```
POST /api/route-correction/route-order
```

Validates the order of a route's official stops against the route's real GPS trails. The trails come from the route's most recent completed trips (the same data as the Firestore route export, fetched by a direct function call). Gemini compares the official stops with the clustered trail and returns a verdict and suggested order. The suggestion is a recommendation only; no stop data is changed. Content type: `application/json`.

### Headers

| Header | Required | Description |
|---|---|---|
| `token` | Yes | JWT. |

### Request body

| Field | Type | Required | Description |
|---|---|---|---|
| `route_id` | integer | Yes | Route to analyse. |
| `stops` | object | Yes | The official stops in the sequence to validate. Keys are the integer positions (`"0"`, `"1"`, …). Each value is `[latitude, longitude, location_name, location_id]`, in that order. Must not be empty. |
| `api_key` | string | Yes | Gemini API key. |

```json
{
  "route_id": 3280,
  "api_key": "<GEMINI_API_KEY>",
  "stops": {
    "0": [8.8392976, 76.6334046, "THANNI", 1561],
    "1": [8.867273, 76.6233, "ERAVIPURAM", 2612],
    "2": [8.8659834, 76.6094997, "MUNDAKKAL", 1559],
    "3": [8.8766984, 76.5925416, "KOCHUVILAMOODU", 1558],
    "4": [8.8876647, 76.5870376, "CHINNAKKADA", 1323],
    "5": [8.893218, 76.575158, "COLLECTORATE JUNCTION", 2615]
  }
}
```

### Success response — 200

```json
{
  "route_sequence_error": "yes",
  "reasons": "Stops 1 (ERAVIPURAM) and 2 (MUNDAKKAL) are visited in the opposite order along the GPS progression ...",
  "suggested_order": [0, 2, 1, 3, 4, 5]
}
```

| Field | Description |
|---|---|
| `route_sequence_error` | `"yes"` if the official order conflicts with the GPS progression, otherwise `"no"`. |
| `reasons` | Gemini's explanation, naming the affected stop indices and the geographic evidence. |
| `suggested_order` | Complete list of original stop indices in the suggested order, each appearing exactly once. Equals the original order when no correction is justified. The first and last stops are preserved. |

### Example

```python
import requests

r = requests.post(
    "https://<host>/api/route-correction/route-order",
    headers={"token": "<JWT>"},
    json={
        "route_id": 3280,
        "api_key": "<GEMINI_API_KEY>",
        "stops": {
            "0": [8.8392976, 76.6334046, "THANNI", 1561],
            "1": [8.867273, 76.6233, "ERAVIPURAM", 2612],
            "2": [8.8659834, 76.6094997, "MUNDAKKAL", 1559],
        },
    },
    timeout=300,
)
print(r.status_code, r.json())
```

> **Note:** A bad request body returns a generic 400 that never repeats the body, so the API key cannot leak through validation messages.

## 6. Error reference

Errors are returned as JSON: `{"detail": "..."}`.

| Status | Endpoint | Meaning |
|---|---|---|
| 400 | all | `/fix-stops`: `api_key` empty or too long, or `count` is beyond the number of routes in the file. `/route-order`: missing or invalid `route_id`, `stops` or `api_key`, or empty `stops`. `/download`: invalid `job_id`. |
| 401 | all | Invalid or expired token. |
| 404 | `/download`, `/route-order` | `/download`: file not found or expired. `/route-order`: route not found, or no completed trips for the route. |
| 422 | all | `/fix-stops`, `/download`: missing or malformed required field or header (for example no file, non-integer `count`, no `token` header). `/route-order`: not enough GPS trip data to validate the route, or missing `token` header. |
| 500 | `/fix-stops` | `GOOGLE_PLACES_API_KEY` is not configured on the server. |
| 502 | `/fix-stops`, `/route-order` | Upstream or processing failure (for example Gemini rejected the key, or returned non-JSON). The message includes only the error type; details are in the server log with secrets redacted. |
| 503 | all processing endpoints | Optional dependencies not installed, trip export module not present on this deployment, or Firestore unavailable. |

## 7. Configuration and deployment

| Setting | Required | Description |
|---|---|---|
| `GOOGLE_PLACES_API_KEY` | For `/fix-stops` | Google Places API key (Places API New, text search). |
| `ROUTE_CORRECTION_GEMINI_MODEL` | No | Gemini model name. Default: `gemini-3.6-flash`. |

### Dependencies

Added to `requirements.txt`: `langgraph`, `langchain-core`, `langchain-google-genai`, `pyproj`, `hdbscan` (plus the existing `scikit-learn`, `pandas`, `openpyxl`). They are imported lazily, so the server still starts if they are missing; the affected endpoint then returns 503.

### Branch note

`/route-order` calls `export_route_firestore_details()` from `app/api/internal_dashboard/trip_firestore.py`, which also needs `app/common/firebase_client.py`. At the time of writing these exist on the `production_internal` branches. On a branch without them, `/route-order` returns 503 and the other endpoints keep working.

## 8. Security notes

- Send the Gemini key only over HTTPS. It travels in the request body.
- The key is held in memory for the duration of the request only. It is not stored, logged or returned, and is redacted from error text.
- The Google Places key never leaves the server.
- All endpoints require the internal JWT, because they consume Gemini and Places quota.
- Downloaded files are addressed by an unguessable random `job_id`, validated before use, and removed after 24 hours.

---

*Route Correction APIs · Xplor internal server*
