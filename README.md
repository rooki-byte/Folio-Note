# FolioNote

**FolioNote** is a lightweight, 100% offline, privacy-first Windows desktop workspace inspired by **Notable**. It combines plain-text Markdown note-taking, an AES-256-GCM encrypted vault, a calendar with recurring events, a habit tracker, a local files vault, an AI chat workspace (Ollama + optional APIs), and a sandboxed mini-app runner in a single standalone `.exe`.

**vibe coded with Antigravity**

![App Screenshot](screenshots/01.png)

---

## Features

### 1. Notable-Style Markdown Notes (`Ctrl+1`)
- **Plain-Text Local Storage:** Every note is stored as a real `.md` file with YAML frontmatter in your chosen vault folder (`notes/`).
- **3-Pane Workspace:** Library filters (**All Notes**, **Pinned**, **Favorites**, **Trash**), custom **Folders** (with direct `.md`/`.txt` import), and flat or nested **Labels** (`#work/q4`).
- **Editor Modes:** **Split**, **Edit**, **Preview**, and **Zen Mode** (`Ctrl+\`).
- **Rich GFM Markdown:** Headings, tables, blockquotes, interactive task checkboxes (`- [ ]` / `- [x]`), `==highlight==`, code blocks with **Copy** buttons, embedded media (`![alt](url)` for images, audio, and video), `<c>...</c>` centering, and clickable `[[file:...]]` mentions.
- **Native Windows Integration:** Quick Open (`Ctrl+K`), import `.md`/`.txt` files, export to `.md` or `.html`, and reliable native Windows clipboard support.

### 2. Encrypted Vault (`Ctrl+4`)
![App Screenshot](screenshots/08.png)

- **AES-256-GCM + PBKDF2-SHA256:** Password-protected private notes stored encrypted on disk in `data/vault_encrypted.json`.
- **Encrypted Media & Files:** Upload images, videos, audio, and files directly inside encrypted notes — encrypted into `data/encrypted_files/*.enc` and decrypted in memory only while unlocked.
- **Markdown Toolbar:** Full formatting toolbar including encrypted media embedding.
- **Safe Reset:** 15-second countdown + final confirmation in Settings before deleting encrypted data.

### 3. Calendar (`Ctrl+2`)
![App Screenshot](screenshots/02.png)

- Monthly grid showing events and daily note activity.
- **Recurring Events:** One-time, **Weekly** (pick specific weekdays), or **Monthly** events with per-date completion tracking.
- **Upcoming Events Panel:** Nearest upcoming occurrences listed chronologically; click any item to jump to its date.
- **Daily Notes:** Create a dated Markdown note directly for any selected day.

### 4. Habit Tracker (`Ctrl+3`)
![App Screenshot](screenshots/03.png)

- Rolling 7-day matrix with **Today** anchored on the right and future dates locked.
- Active streaks (`🔥`), today's completion percentage, custom icons, and weekly targets.

### 5. AI Chat (`Ctrl+5`)
![App Screenshot](screenshots/07.png)

- **Local Ollama (Default):** Connects to `http://localhost:11434` to list local models and chat privately.
- **Optional External/Custom APIs:** Configurable in Settings for OpenAI, Anthropic Claude, Google Gemini, or any OpenAI-compatible endpoint.
- **Context & Actions:** Attach an individual note or an entire folder as context, copy replies, save answers to Notes or Encrypted Vault, or test/save generated HTML/JS/CSS code as a Mini App.

### 6. Mini Apps Studio & Runner (`Ctrl+6`)
![App Screenshot](screenshots/04.png)

- Run local HTML/CSS/JS web apps and HTML5 games (supports multi-file uploads, `.json`, images, `.sw`, and entire app folders).
- **Independent Persistent Storage:** Every app gets its own folder (`data/apps/<app_id>/`) with automatic `localStorage` persistence (`localstorage.json`) plus `window.FolioApp` APIs (`getData`, `setData`, `listFiles`, `readFile`, `writeFile`, `deleteFile`).
- Pin favorite apps, edit code, and run in a dark-themed desktop runner.

### 7. Files Vault (`Ctrl+7`)
![App Screenshot](screenshots/06.png)

- Store any file locally inside `files/`, organized with **Folders** and **Tags**.
- Rename, download, delete, and preview **PDF**, **Images**, **Video**, **Audio**, **Markdown**, and **Text/Code** files.

### 8. Customization & First-Launch Setup
- Choose your local data folder on first launch (or anytime in Settings).
- **6 Color Themes** (Obsidian Indigo, Midnight Emerald, Carbon Rose, Warm Slate Amber, Nordic Frost, Clean Light) with a theme-reactive logo.
- Enable/disable and reorder tab sections via Settings or drag-and-drop on the left navigation bar.

---

## Keyboard Shortcuts
- `Ctrl + N` — New Note
- `Ctrl + K` — Quick Open
- `Ctrl + E` — Cycle Split / Edit / Preview
- `Ctrl + \` — Toggle Zen Mode
- `Ctrl + 1` .. `Ctrl + 7` — Switch between Notes, Calendar, Habits, Encrypted Vault, Chat, Mini Apps, and Files

---

## Local Data Layout
```text
<Vault Folder>/
├── notes/                  # Plain-text .md notes with YAML frontmatter
├── files/                  # Files Vault (with subfolders)
└── data/
    ├── folders.json
    ├── calendar.json
    ├── habits.json
    ├── chats.json
    ├── apps.json
    ├── files_meta.json
    ├── vault_encrypted.json
    ├── encrypted_files/    # AES-256-GCM encrypted media (.enc)
    └── apps/<app_id>/      # Per-app files, data.json & localstorage.json
```

---

## Building from Source
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install pywebview pyinstaller
.\.venv\Scripts\python.exe build_icon.py
.\.venv\Scripts\pyinstaller.exe --noconfirm --onefile --windowed --name FolioNote --icon assets\app.ico --add-data "assets;assets" main.py
```
The standalone executable is output to `dist\FolioNote.exe`.
