# SupportVoice

SupportVoice is a voice-ready customer support agent for an online store. It
currently provides a text chatbot API with persistent conversation history and
retrieval-augmented product and policy answers.

## Phase 1: Text chatbot

### Setup

Requires Python 3.11 or newer and a Groq API key.

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Set `GROQ_API_KEY` in `.env`, then start the server from the project root.
The default model is `openai/gpt-oss-120b`; set `GROQ_MODEL` to another model
only if it is available to your Groq account.

```powershell
python -m uvicorn backend.main:app --reload --reload-dir backend --reload-dir frontend --reload-dir knowledge
```

Explicit reload directories keep Uvicorn from watching the virtual environment
and restarting when installed packages change.

The API is available at `http://127.0.0.1:8000`; interactive API documentation
is at `http://127.0.0.1:8000/docs`.

All provider-specific LLM requests are in [backend/llm.py](./backend/llm.py).
It supports OpenAI-style function tools, retries one Groq rate-limit response,
and returns a short spoken fallback if the retry is also rate-limited.

## Phase 2: Database

The SQLite database and tables are created automatically when the API starts.
To add the sample data, run this from the project root with the virtual
environment activated:

```powershell
python -m scripts.seed
```

The seed command is safe to rerun; it does not duplicate its sample customers
or orders. The default database file is `supportvoice.db`. Set `DATABASE_URL`
in `.env` to use another SQLAlchemy database URL.

## Phase 3: Product knowledge

The Markdown sources are in `knowledge/`. Install the added RAG dependencies and
build the local ChromaDB index from the project root:

```powershell
python -m pip install -r requirements.txt
python -m scripts.ingest_knowledge
```

The first ingestion downloads the `all-MiniLM-L6-v2` embedding model; embeddings
and the ChromaDB index are then stored locally in `chroma_db/`. Re-run ingestion
after editing the knowledge documents. Chat requests retrieve up to four relevant
chunks and instruct the LLM to answer only from them. If none meet the relevance
threshold, the assistant gives a spoken fallback and records the question in
`unanswered_questions`.

## Phase 4: Order and support tools

The assistant can look up an order by ID, list orders for an account email, and
create a support ticket. Ticket records are stored in the `tickets` table.
Order lookups use the sample customer/order data from `python -m scripts.seed`.

The order tools use the supplied email or order ID as a lookup key; they do not
verify customer identity. Add an authentication or verification step before
using order lookups with real customer data.

## Phase 5: Voice

The static voice client is served by FastAPI at `http://127.0.0.1:8000/`.
Start the API, open that address in a supported browser such as Chrome or Edge,
and choose **Tap to start**. Allow microphone access when prompted. Speech is
recognized in the browser, sent to `/chat`, and replies are spoken through
browser speech synthesis. If you interrupt a spoken reply, SupportVoice stops
speaking and handles the new transcript.

Use `localhost` or HTTPS for microphone access; browsers generally block the
microphone on an insecure remote origin. The browser STT and TTS adapters live
in `frontend/speech.js`, separate from the conversation flow. Browser timing
measurements appear in the developer console: STT interim-to-final duration
(or barge-in partial duration), TTS startup delay, and TTS playback duration.
The server logs retrieval and LLM durations, and saves total response time with
each assistant message.

## Phase 6: Voice orb

The landing page is a single full-screen dark interface with an animated orb;
it does not display chat history, menus, or text-entry forms. The initial
**Tap to start** control is the required browser gesture for microphone access.
After that, the page listens for speech, shows thinking and speaking states,
and returns to listening. The listening orb reacts to microphone volume.
Interrupting speech stops playback and submits the new transcript.

Run the API as shown above and visit `http://127.0.0.1:8000/` in Chrome or Edge.
To check the page without making an LLM request, open the landing page and
confirm that the orb and **Tap to start** control appear; allow microphone
access to test the full voice loop. Microphone and speech recognition require
a supported browser and a secure context (`localhost` or HTTPS). If speech
recognition or microphone access is unavailable, the page shows an error.

### Chat from the terminal

In another terminal, with the virtual environment activated:

```powershell
python scripts/chat_cli.py
```

The CLI keeps a single `session_id` for the duration of that run. Enter `/quit`
to exit.

### Test the endpoint

```powershell
Invoke-RestMethod -Uri http://127.0.0.1:8000/chat `
  -Method Post `
  -ContentType "application/json" `
  -Body '{"session_id":"demo","message":"When will my order arrive?"}'
```

The response has the shape `{"reply":"..."}`. Reuse the same `session_id` to
continue a conversation. A missing API key is reported as HTTP 503; Groq API
failures are reported as HTTP 502. Conversation history is stored in SQLite.

## Phase 7: Admin dashboard

Set `ADMIN_PASSWORD` in `.env` to a strong, private password, then restart the
server. Visit `http://127.0.0.1:8000/admin` and sign in with username `admin`
and that password when the browser prompts. The dashboard lists recent
conversations, unresolved questions, and messages with negative feedback.
Choose **Export unanswered questions CSV** to download the unresolved questions
for review and knowledge-base updates. Admin routes are unavailable until
`ADMIN_PASSWORD` is configured. Use HTTPS when exposing the dashboard beyond
your local machine.

## Hosting note

GitHub Pages hosts static files only; it cannot run this FastAPI app, SQLite,
ChromaDB, or the `/chat` and `/admin` endpoints. This frontend currently sends
requests to the same origin, so a Pages deployment also needs a configurable
backend URL and CORS restricted to the Pages origin. Host the backend separately
on a Python-capable HTTPS service; the admin dashboard and CSV export must also
be served by that backend. The repository root redirects Pages visitors to the
orb UI in `frontend/`, but chat still requires the separately hosted backend.
Never publish `.env` or API keys to GitHub.
