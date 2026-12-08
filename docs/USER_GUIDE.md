# TRI Tutor — Instructor, Admin & Student User Guide

This guide covers the complete workflow for **Admins / Instructors** (uploading private videos, reviewing extracted knowledge, publishing courses, and onboarding students) and **Students** (joining a workspace, configuring the AI tutor, and learning in the live voice + whiteboard classroom).

---

## Prerequisites (Self-Hosted / Local Setup)

Before using video ingestion and live voice tutoring, ensure:

1. **PostgreSQL (`pgvector`) and Redis** are running (`docker compose up -d postgres redis`).
2. **Environment variables** in `.env` are configured:
   - `OPENAI_API_KEY` (required for Whisper audio transcription, Realtime voice, TTS, and embeddings)
   - `ANTHROPIC_API_KEY` (for Claude knowledge extraction and grounded tutoring; falls back to OpenAI if absent)
   - `GOOGLE_AI_API_KEY` (optional, for Gemini Vision frame analysis; falls back to OpenAI if absent)
3. **Both processes are running** in separate terminals:
   - Web + WebSocket server: `npm run dev` (or `npm start` in production)
   - Ingestion worker: `npm run worker` (or `npm run worker:prod` in production)

---

## Part 1: Admin & Instructor Guide (Upload → Review → Publish)

> **Access:** Sign in at `/login` (or register as `Admin / Instructor Owner` or `Instructor` at `/register`) to open the **Instructor Studio** (`/admin/dashboard`).

### Step 1: Upload Source Educational Videos (`/admin/videos/upload`)

1. In the left sidebar, click **Videos** (`/admin/videos`) → **Upload Video** (`/admin/videos/upload`).
2. Select one or more video files (`.mp4`, `.mov`, `.webm`, or `.mkv`, up to `UPLOAD_MAX_BYTES`, default 500 MB).
3. Fill in the course metadata:
   - **Title** (defaults to the filename if uploading multiple files)
   - **Subject** (e.g., `Software Engineering`)
   - **Software / Domain** (e.g., `React / Node.js`, `Blender`, `Excel`)
   - **Difficulty** (`Beginner`, `Intermediate`, `Advanced`)
   - **Language** (`English`, `Spanish`, `French`, `Hindi`)
   - **Description** (optional instructor notes)
4. Click **Upload & Start AI Knowledge Extraction**.
   - Files are stored privately (`storage/source-videos/...` in local mode or S3) and queued via BullMQ for the worker.
   - Raw source videos are **never** exposed to students.

### Step 2: Monitor Processing (`/admin/processing` & `/admin/videos/[id]`)

1. You will be redirected to **Processing** (`/admin/processing`), which auto-refreshes every 4 seconds through these stages:
   - `queued (5%)` → `inspecting (12%)` → `extracting_audio (24%)` → `transcribing (38%)` → `detecting_scenes (52%)` → `extracting_frames (65%)` → `analyzing_frames (78%)` → `extracting_knowledge (88%)` → `completed (100%)`
2. If a job fails (for example, Redis was offline or an API key was missing), fix the issue, restart `npm run worker` if `.env` changed, go back to **Videos** (`/admin/videos`), and click **Process** to re-queue it.
3. Click any video title or **Inspect Evidence** (`/admin/videos/[id]`) to verify private playback, timestamped transcript segments, and scene-detected frames/OCR.

### Step 3: Review & Approve Knowledge (`/admin/knowledge`)

The AI tutor is strictly grounded and **cannot** teach unapproved content.

1. Open **Knowledge** (`/admin/knowledge`) to launch the **Knowledge Review Workbench**.
2. Use the **source video dropdown** to isolate knowledge records for a specific uploaded video, and optionally filter by **Pending review**.
3. Click each record on the left panel to inspect:
   - **Title**, **Student Explanation**, **Factual Content & Parameters**, and **Extracted Steps** (center panel).
   - **Source Evidence** quotes, timestamps, and extracted frames (right panel).
   - Any yellow **Source conflict flagged** warning where audio and visual OCR differed.
4. For each item (or the whole video):
   - Edit wording/parameters if needed and click **Save Edit**.
   - Click **Approve** on individual items, or click **Approve All** when a specific video is selected to approve all pending records for that video at once (or click **Reject** to exclude an item).
   - *(Optional)* Click **Add Manual** to insert an instructor-authored concept directly into the selected video.

### Step 4: Create & Publish a Topic / Course (`/admin/topics`)

1. Open **Topics** (`/admin/topics`) → **Create Topic** (`/admin/topics/create`).
2. Enter:
   - **Topic Title**, **Subject**, **Difficulty**, and **Description**
   - **Learning Objectives** (one per line)
3. Under **Link Approved Knowledge Records**, use the **source video dropdown** to filter by video and click **Select All** (or check individual approved records) to link them to this topic.
4. Click **Create Topic & Generate Outline**.
   - TRI Tutor creates the draft topic, a default guided lesson, and a 5-stage teaching outline (`HOOK` → `CONCEPT` → `EXAMPLE_1` → `PRACTICE` → `RECAP`).
5. Publish the topic so students can see it:
   - Click **Publish** on `/admin/topics`, **or** click **Publish for Students** inside `/admin/topics/[id]`.
   - **Requirement:** At least **one** linked knowledge record must have `Approved` status before publishing is allowed.

### Step 5: Grant Students Access to Your Workspace (`/admin/students`)

TRI Tutor isolates courses per organization (`organizationId`). Students only see topics published inside the **same organization** they belong to.

1. Open **Students & Q&A** (`/admin/students`).
2. Use either option:
   - **Self-registration:** Copy your **Workspace Organization ID** at the top of `/admin/students` and share it with students. On `/register` (with Role set to `Student`), they paste that UUID into **Organization ID**.
   - **Admin assignment:** Enter a student's email in the **Add / Move Student** form to move an existing student account into your organization, or enter their email + first name + password (8+ chars) to create a new student account directly inside your workspace.
   - *(Note: If a student was moved from another workspace while signed in, ask them to sign out and sign back in so their session refreshes.)*

> **Enrollment Behavior:** If a student has no active `Enrollment` records, they see all published topics in your organization. If explicit `Enrollment` rows exist for that student, they see only their enrolled topics.

### Step 6: Answer Student Escalations (`/admin/students`)

When a student asks a question not covered by approved course knowledge, TRI Tutor abstains and escalates it:
1. View open questions under **Unsupported Student Escalations** on `/admin/students`.
2. Write a verified answer, optionally check **Promote to approved knowledge base** (so the AI tutor can teach that answer going forward), and click **Send Answer**.

---

## Part 2: Student Guide (Join → Configure → Live Classroom)

### Step 1: Register or Sign In (`/register` or `/login`)

1. Open `/register`, select **Role → Student**, and paste the **Organization ID** provided by your instructor (leave blank only for an empty personal sandbox).
2. Or sign in at `/login` with the student email and password created by your instructor.

### Step 2: Choose a Topic (`/learn` or `/learn/topics`)

1. From **Home** (`/learn`) or **Explore Topics** (`/learn/topics`), search by keyword or filter by difficulty (`All Levels`, `Beginner`, `Intermediate`, `Advanced`).
2. If you have an active lesson in progress, click **Resume Session** under **Continue Learning**.
3. Otherwise, click **Start Topic** (or click the topic title to inspect learning objectives and lesson stages on `/learn/topics/[id]` and click **Configure Tutor & Start Session**).

### Step 3: Configure Your AI Tutor (`/learn/preferences`)

Before launching the classroom (or anytime from **My Learning Setup**):
1. Select your **Teaching Pace** (`Slow`, `Normal`, `Fast`), **Tutor Voice** (`alloy`, `nova`, `sage`, `shimmer`), **Language** (`English`, `Spanish`, `French`, `Hindi`), **Teaching Style**, and **Interaction Mode** (`Voice + Text`, `Voice Only`, `Text Only`).
2. Click **Preview Voice** to test audio output.
3. Click **Save & Launch Live Classroom**.

### Step 4: Learn in the Live Classroom (`/learn/classroom/[sessionId]`)

The classroom keeps three panels visible in one fixed viewport:

- **Interactive Whiteboard (Left / Center):**
  - Displays live SVG diagrams, flowcharts, software workflow panels, tables, equations, step instructions, and worked examples drawn by TRI Tutor in sync with explanations.
  - Toggle between **Current Board** (focused on the latest concept) and **Full History**, or use the **Board Step** dropdown to replay any earlier step.
- **Live Conversation Transcript & Lesson Navigation (Right):**
  - Streams live transcriptions as you and TRI Tutor speak, and highlights your current lesson stage (`HOOK` → `CONCEPT` → `EXAMPLE_1` → `PRACTICE` → `RECAP`).
- **Voice & Bottom Controls Dock:**
  - **Speak / Stop Mic / Send:** Click **Speak** and allow microphone access.
    - In **WebRTC Realtime Voice** mode, TRI Tutor greets you aloud and listens continuously. Ask questions naturally by voice; TRI Tutor grounds every answer in approved course knowledge, updates the whiteboard, and speaks the explanation.
    - In **Fallback STT/TTS** mode, click **Speak**, talk into your mic, then click **Stop Mic / Send**.
  - **Interrupt:** Stops the tutor mid-sentence immediately so you can ask a follow-up.
  - **Text Input:** Type any question or reply and press Send.
  - **Explain Simpler / Repeat:** Ask the tutor to simplify or repeat the current concept.
  - **Practice This:** Opens an interactive **Guided Practice Check** quiz directly inside the board where you can check individual answers and submit for a score.
  - **Pause / Resume**, **Help** (opens `/learn/history`), and **End Lesson** (saves progress and opens `/learn/progress`).

### Step 5: Track Progress & Instructor Answers (`/learn/progress` & `/learn/history`)

- **Progress** (`/learn/progress`): View lesson completion percentages, resume active sessions, and inspect practice assessment scores.
- **History** (`/learn/history`): Re-open past classroom sessions and read verified instructor replies to escalated questions.
