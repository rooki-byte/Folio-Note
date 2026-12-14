"""
Offline local storage engine for FolioNote.
Stores notes as plain .md files with YAML frontmatter,
and keeps folders, calendar events, and habits in local JSON files.
Zero network calls, 100% private and offline.
"""

from __future__ import annotations

import json
import os
import re
import uuid
from datetime import datetime, date
from pathlib import Path
from typing import Any


APP_NAME = "FolioNote"


def _now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def _slugify(text: str) -> str:
    slug = re.sub(r"[^\w\s-]", "", (text or "").strip().lower())
    slug = re.sub(r"[-\s]+", "-", slug).strip("-")
    return slug or "untitled"


def _escape_yaml_str(value: str) -> str:
    # Quote strings safely for simple single-line YAML frontmatter
    escaped = value.replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


def _unquote_yaml_str(value: str) -> str:
    v = value.strip()
    if len(v) >= 2 and ((v[0] == '"' and v[-1] == '"') or (v[0] == "'" and v[-1] == "'")):
        inner = v[1:-1]
        if v[0] == '"':
            inner = inner.replace('\\"', '"').replace("\\\\", "\\")
        return inner
    return v


def parse_frontmatter(raw: str) -> tuple[dict[str, Any], str]:
    """Parse YAML frontmatter from a Markdown string."""
    if not raw.startswith("---"):
        return {}, raw

    lines = raw.splitlines(keepends=True)
    if not lines or lines[0].strip() != "---":
        return {}, raw

    end_idx = None
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            end_idx = i
            break

    if end_idx is None:
        return {}, raw

    meta: dict[str, Any] = {}
    current_list_key: str | None = None

    for line in lines[1:end_idx]:
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue

        if stripped.startswith("- ") and current_list_key is not None:
            item = _unquote_yaml_str(stripped[2:].strip())
            if isinstance(meta.get(current_list_key), list):
                meta[current_list_key].append(item)
            continue

        current_list_key = None
        if ":" not in line:
            continue

        key, val = line.split(":", 1)
        key = key.strip()
        val = val.strip()

        if val == "":
            meta[key] = []
            current_list_key = key
        elif val.startswith("[") and val.endswith("]"):
            inner = val[1:-1].strip()
            if not inner:
                meta[key] = []
            else:
                meta[key] = [_unquote_yaml_str(p) for p in inner.split(",") if p.strip()]
        elif val.lower() == "true":
            meta[key] = True
        elif val.lower() == "false":
            meta[key] = False
        else:
            meta[key] = _unquote_yaml_str(val)

    body = "".join(lines[end_idx + 1 :])
    if body.startswith("\r\n"):
        body = body[2:]
    elif body.startswith("\n"):
        body = body[1:]
    return meta, body


def serialize_frontmatter(meta: dict[str, Any], body: str) -> str:
    """Serialize metadata dict and Markdown body into frontmatter + content."""
    lines = ["---"]
    ordered_keys = [
        "id",
        "title",
        "folder",
        "labels",
        "pinned",
        "favorite",
        "trashed",
        "created",
        "updated",
    ]
    for k in ordered_keys:
        if k not in meta:
            continue
        v = meta[k]
        if isinstance(v, bool):
            lines.append(f"{k}: {'true' if v else 'false'}")
        elif isinstance(v, list):
            items = ", ".join(_escape_yaml_str(str(x)) for x in v)
            lines.append(f"{k}: [{items}]")
        else:
            lines.append(f"{k}: {_escape_yaml_str(str(v))}")
    lines.append("---")
    lines.append("")
    return "\n".join(lines) + (body or "")


class LocalStorage:
    def __init__(self, custom_vault: str | None = None) -> None:
        local_app_data = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        self.config_dir = local_app_data / APP_NAME
        self.config_dir.mkdir(parents=True, exist_ok=True)
        self.config_file = self.config_dir / "config.json"

        self.config = self._load_config()
        if custom_vault:
            self.config["vault_path"] = custom_vault
            self._save_config()

        self.vault_dir = Path(self.config["vault_path"])
        self._ensure_vault_structure()

    def _default_vault_path(self) -> Path:
        docs = Path.home() / "Documents"
        if docs.exists():
            return docs / APP_NAME
        return Path.home() / APP_NAME

    def _load_config(self) -> dict[str, Any]:
        default_cfg = {
            "vault_path": str(self._default_vault_path()),
            "first_launch_done": False,
            "theme": "dark",
            "editor_mode": "split",
            "font_size": 15,
            "preview_font_size": 15,
            "tabs_config": [
                {"id": "notes", "enabled": True},
                {"id": "calendar", "enabled": True},
                {"id": "habits", "enabled": True},
                {"id": "encrypted", "enabled": True},
                {"id": "chat", "enabled": True},
                {"id": "apps", "enabled": True},
                {"id": "files", "enabled": True},
            ],
            "ai_provider": "ollama",
            "ollama_url": "http://localhost:11434",
            "system_prompt": (
                "You are a helpful, concise assistant inside FolioNote. "
                "Answer normally in plain text or Markdown. "
                "Only generate HTML/CSS/JS app code when the user explicitly asks to build, create, or code an app, widget, or webpage."
            ),
            "openai_api_key": "",
            "anthropic_api_key": "",
            "gemini_api_key": "",
            "custom_ai_url": "http://localhost:1234/v1",
            "custom_ai_key": "",
            "custom_ai_model": "local-model",
        }
        if self.config_file.exists():
            try:
                data = json.loads(self.config_file.read_text(encoding="utf-8"))
                default_cfg.update(data)
            except Exception:
                pass
        # Ensure any newly added tab IDs exist in tabs_config
        known_ids = [t["id"] for t in default_cfg["tabs_config"] if isinstance(t, dict) and "id" in t]
        for req_id in ("notes", "calendar", "habits", "encrypted", "chat", "apps", "files"):
            if req_id not in known_ids:
                default_cfg["tabs_config"].append({"id": req_id, "enabled": True})
        return default_cfg

    def _save_config(self) -> None:
        self.config_file.write_text(json.dumps(self.config, indent=2), encoding="utf-8")

    def _ensure_vault_structure(self) -> None:
        self.notes_dir = self.vault_dir / "notes"
        self.data_dir = self.vault_dir / "data"
        self.files_dir = self.vault_dir / "files"
        self.app_data_dir = self.data_dir / "apps"
        self.encrypted_files_dir = self.data_dir / "encrypted_files"
        self.notes_dir.mkdir(parents=True, exist_ok=True)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.files_dir.mkdir(parents=True, exist_ok=True)
        self.app_data_dir.mkdir(parents=True, exist_ok=True)
        self.encrypted_files_dir.mkdir(parents=True, exist_ok=True)

        self.folders_file = self.data_dir / "folders.json"
        self.calendar_file = self.data_dir / "calendar.json"
        self.habits_file = self.data_dir / "habits.json"
        self.encrypted_vault_file = self.data_dir / "vault_encrypted.json"
        self.chats_file = self.data_dir / "chats.json"
        self.apps_file = self.data_dir / "apps.json"
        self.files_meta_file = self.data_dir / "files_meta.json"

        first_run = not any(self.notes_dir.glob("*.md")) and not self.folders_file.exists()

        if not self.folders_file.exists():
            self._write_json(self.folders_file, ["General", "Work", "Personal", "Ideas"])
        if not self.calendar_file.exists():
            self._write_json(self.calendar_file, {"events": []})
        if not self.habits_file.exists():
            self._seed_habits()
        if not self.chats_file.exists():
            self._write_json(self.chats_file, {"chats": []})
        if not self.apps_file.exists():
            self._seed_apps()
        if not self.files_meta_file.exists():
            self._write_json(self.files_meta_file, {})

        if first_run:
            self._seed_welcome_notes()

    def _read_json(self, path: Path, default: Any) -> Any:
        if not path.exists():
            return default
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return default

    def _write_json(self, path: Path, data: Any) -> None:
        path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")

    def _seed_habits(self) -> None:
        today = date.today().isoformat()
        sample_habits = {
            "habits": [
                {
                    "id": str(uuid.uuid4())[:8],
                    "name": "Deep Work (60m)",
                    "icon": "⚡",
                    "color": "#10b981",
                    "target_per_week": 5,
                    "created": today,
                    "completions": [],
                },
                {
                    "id": str(uuid.uuid4())[:8],
                    "name": "Read 20 Pages",
                    "icon": "📖",
                    "color": "#10b981",
                    "target_per_week": 7,
                    "created": today,
                    "completions": [],
                },
                {
                    "id": str(uuid.uuid4())[:8],
                    "name": "Exercise / Walk",
                    "icon": "🏃",
                    "color": "#10b981",
                    "target_per_week": 4,
                    "created": today,
                    "completions": [],
                },
            ]
        }
        self._write_json(self.habits_file, sample_habits)

    def _seed_welcome_notes(self) -> None:
        self.save_note(
            {
                "title": "Welcome to FolioNote",
                "folder": "General",
                "labels": ["getting-started", "guide"],
                "pinned": True,
                "favorite": True,
                "content": (
                    "# Welcome to FolioNote\n\n"
                    "Your **100% offline, private** Markdown workspace for notes, planning, and daily habits.\n\n"
                    "## Why FolioNote?\n"
                    "- **Plain-text Markdown**: Every note is saved as a real `.md` file on your PC.\n"
                    "- **Folders & Nested Labels**: Organize with folders and tags like `work/projects`.\n"
                    "- **Split / Preview / Zen Mode**: Write distraction-free or preview live side-by-side.\n"
                    "- **Built-in Calendar & Habit Tracker**: Plan your days and build consistent streaks.\n\n"
                    "## Quick Shortcuts\n"
                    "- `Ctrl + N` — Create a new note\n"
                    "- `Ctrl + K` — Quick Open / Command search\n"
                    "- `Ctrl + E` — Cycle Editor mode (Split / Edit / Preview)\n"
                    "- `Ctrl + \\` — Toggle Zen Mode\n\n"
                    "## Try Interactive Tasks\n"
                    "- [x] Install FolioNote\n"
                    "- [ ] Create your first personal note\n"
                    "- [ ] Add a daily habit in the Habit Tracker\n"
                ),
            }
        )
        self.save_note(
            {
                "title": "Markdown Cheat Sheet",
                "folder": "Ideas",
                "labels": ["reference/markdown"],
                "pinned": False,
                "favorite": False,
                "content": (
                    "# Markdown Cheat Sheet\n\n"
                    "## Formatting\n"
                    "**Bold**, *Italic*, ~~Strikethrough~~, and `inline code`.\n\n"
                    "## Blockquote\n"
                    "> Simplicity is the ultimate sophistication.\n\n"
                    "## Code Block\n"
                    "```python\n"
                    "def greet(name: str) -> str:\n"
                    "    return f'Hello, {name}!'\n"
                    "```\n\n"
                    "## Table\n"
                    "| Feature | Status |\n"
                    "| :--- | :--- |\n"
                    "| Offline Storage | 100% Local |\n"
                    "| Markdown Preview | Live |\n"
                    "| Calendar & Habits | Included |\n"
                ),
            }
        )

    # ── Settings & Vault ────────────────────────────────────────────────────────

    def get_settings(self) -> dict[str, Any]:
        return {
            **self.config,
            "notes_dir": str(self.notes_dir),
            "data_dir": str(self.data_dir),
        }

    def update_settings(self, updates: dict[str, Any]) -> dict[str, Any]:
        for key in (
            "first_launch_done",
            "theme",
            "editor_mode",
            "font_size",
            "preview_font_size",
            "tabs_config",
            "ai_provider",
            "ollama_url",
            "system_prompt",
            "openai_api_key",
            "anthropic_api_key",
            "gemini_api_key",
            "custom_ai_url",
            "custom_ai_key",
            "custom_ai_model",
        ):
            if key in updates:
                self.config[key] = updates[key]
        if "vault_path" in updates and updates["vault_path"]:
            new_vault = Path(updates["vault_path"])
            if new_vault != self.vault_dir:
                self.config["vault_path"] = str(new_vault)
                self.vault_dir = new_vault
                self._ensure_vault_structure()
        self._save_config()
        return self.get_settings()

    # ── Notes ───────────────────────────────────────────────────────────────────

    def _find_note_file(self, note_id: str) -> Path | None:
        for path in self.notes_dir.glob("*.md"):
            try:
                raw = path.read_text(encoding="utf-8")
                meta, _ = parse_frontmatter(raw)
                if meta.get("id") == note_id:
                    return path
            except Exception:
                continue
        return None

    def list_notes(self) -> list[dict[str, Any]]:
        notes: list[dict[str, Any]] = []
        for path in self.notes_dir.glob("*.md"):
            try:
                raw = path.read_text(encoding="utf-8")
                meta, body = parse_frontmatter(raw)
                stat = path.stat()
                note_id = str(meta.get("id") or path.stem)
                title = str(meta.get("title") or path.stem)
                folder = str(meta.get("folder") or "General")
                labels = meta.get("labels") if isinstance(meta.get("labels"), list) else []
                created = str(meta.get("created") or datetime.fromtimestamp(stat.st_ctime).isoformat(timespec="seconds"))
                updated = str(meta.get("updated") or datetime.fromtimestamp(stat.st_mtime).isoformat(timespec="seconds"))

                # Ensure file has an id if it was dropped into notes/ manually
                notes.append(
                    {
                        "id": note_id,
                        "title": title,
                        "folder": folder,
                        "labels": [str(x) for x in labels if str(x).strip()],
                        "pinned": bool(meta.get("pinned", False)),
                        "favorite": bool(meta.get("favorite", False)),
                        "trashed": bool(meta.get("trashed", False)),
                        "created": created,
                        "updated": updated,
                        "content": body,
                        "filename": path.name,
                    }
                )
            except Exception:
                continue

        notes.sort(key=lambda n: (not n["pinned"], n["updated"]), reverse=False)
        # Sort pinned first, then updated descending
        notes.sort(key=lambda n: n["updated"], reverse=True)
        notes.sort(key=lambda n: 0 if n["pinned"] else 1)
        return notes

    def save_note(self, payload: dict[str, Any]) -> dict[str, Any]:
        note_id = str(payload.get("id") or str(uuid.uuid4())[:10])
        existing_path = self._find_note_file(note_id)
        now = _now_iso()

        existing_meta: dict[str, Any] = {}
        if existing_path and existing_path.exists():
            existing_meta, _ = parse_frontmatter(existing_path.read_text(encoding="utf-8"))

        title = str(payload.get("title") if payload.get("title") is not None else existing_meta.get("title", "Untitled Note")).strip() or "Untitled Note"
        folder = str(payload.get("folder") if payload.get("folder") is not None else existing_meta.get("folder", "General")).strip() or "General"
        labels = payload.get("labels") if payload.get("labels") is not None else existing_meta.get("labels", [])
        labels = [str(x).strip() for x in labels if str(x).strip()]
        # Deduplicate preserving order
        seen: set[str] = set()
        clean_labels: list[str] = []
        for lbl in labels:
            if lbl not in seen:
                seen.add(lbl)
                clean_labels.append(lbl)

        pinned = bool(payload.get("pinned", existing_meta.get("pinned", False)))
        favorite = bool(payload.get("favorite", existing_meta.get("favorite", False)))
        trashed = bool(payload.get("trashed", existing_meta.get("trashed", False)))
        created = str(existing_meta.get("created") or payload.get("created") or now)
        updated = now
        content = str(payload.get("content") if payload.get("content") is not None else "")

        meta = {
            "id": note_id,
            "title": title,
            "folder": folder,
            "labels": clean_labels,
            "pinned": pinned,
            "favorite": favorite,
            "trashed": trashed,
            "created": created,
            "updated": updated,
        }

        target_name = f"{_slugify(title)}-{note_id[:6]}.md"
        target_path = self.notes_dir / target_name

        if existing_path and existing_path != target_path and existing_path.exists():
            existing_path.unlink()

        target_path.write_text(serialize_frontmatter(meta, content), encoding="utf-8")

        # Ensure folder exists in folders.json
        folders = self.list_folders()
        if folder and folder not in folders:
            folders.append(folder)
            self._write_json(self.folders_file, folders)

        return {
            **meta,
            "content": content,
            "filename": target_path.name,
        }

    def delete_note_permanently(self, note_id: str) -> bool:
        path = self._find_note_file(note_id)
        if path and path.exists():
            path.unlink()
            return True
        return False

    # ── Folders ─────────────────────────────────────────────────────────────────

    def list_folders(self) -> list[str]:
        stored = self._read_json(self.folders_file, ["General"])
        if not isinstance(stored, list):
            stored = ["General"]
        folders = [str(f).strip() for f in stored if str(f).strip()]
        if "General" not in folders:
            folders.insert(0, "General")
        # Include any folder referenced by existing notes
        for note in self.list_notes():
            f = note["folder"]
            if f and f not in folders:
                folders.append(f)
        return folders

    def create_folder(self, name: str) -> list[str]:
        clean = name.strip()
        folders = self.list_folders()
        if clean and clean not in folders:
            folders.append(clean)
            self._write_json(self.folders_file, folders)
        return folders

    def rename_folder(self, old_name: str, new_name: str) -> list[str]:
        old_clean = old_name.strip()
        new_clean = new_name.strip()
        if not old_clean or not new_clean or old_clean == "General":
            return self.list_folders()

        folders = self.list_folders()
        folders = [new_clean if f == old_clean else f for f in folders]
        # Deduplicate
        folders = list(dict.fromkeys(folders))
        self._write_json(self.folders_file, folders)

        for note in self.list_notes():
            if note["folder"] == old_clean:
                note["folder"] = new_clean
                self.save_note(note)
        return folders

    def delete_folder(self, name: str) -> list[str]:
        clean = name.strip()
        if not clean or clean == "General":
            return self.list_folders()
        folders = [f for f in self.list_folders() if f != clean]
        self._write_json(self.folders_file, folders)
        for note in self.list_notes():
            if note["folder"] == clean:
                note["folder"] = "General"
                self.save_note(note)
        return folders

    # ── Calendar ────────────────────────────────────────────────────────────────

    def list_events(self) -> list[dict[str, Any]]:
        data = self._read_json(self.calendar_file, {"events": []})
        events = data.get("events", [])
        return events if isinstance(events, list) else []

    def save_event(self, event: dict[str, Any]) -> list[dict[str, Any]]:
        events = self.list_events()
        ev_id = str(event.get("id") or str(uuid.uuid4())[:8])
        repeat_type = str(event.get("repeat_type") or "none")
        if repeat_type not in ("none", "weekly", "monthly"):
            repeat_type = "none"
        raw_days = event.get("repeat_days") if isinstance(event.get("repeat_days"), list) else []
        repeat_days = sorted({int(d) for d in raw_days if isinstance(d, (int, float, str)) and str(d).isdigit() and 0 <= int(d) <= 6})
        raw_done_dates = event.get("done_dates") if isinstance(event.get("done_dates"), list) else []
        done_dates = sorted({str(d) for d in raw_done_dates if str(d).strip()})

        clean = {
            "id": ev_id,
            "date": str(event.get("date") or date.today().isoformat()),
            "time": str(event.get("time") or ""),
            "title": str(event.get("title") or "Untitled Event").strip(),
            "color": str(event.get("color") or "#818cf8"),
            "notes": str(event.get("notes") or ""),
            "done": bool(event.get("done", False)),
            "repeat_type": repeat_type,
            "repeat_days": repeat_days,
            "done_dates": done_dates,
        }
        updated = False
        for i, existing in enumerate(events):
            if existing.get("id") == ev_id:
                events[i] = clean
                updated = True
                break
        if not updated:
            events.append(clean)
        events.sort(key=lambda e: (e.get("date", ""), e.get("time", "")))
        self._write_json(self.calendar_file, {"events": events})
        return events

    def delete_event(self, event_id: str) -> list[dict[str, Any]]:
        events = [e for e in self.list_events() if e.get("id") != event_id]
        self._write_json(self.calendar_file, {"events": events})
        return events

    # ── Habit Tracker ───────────────────────────────────────────────────────────

    def list_habits(self) -> list[dict[str, Any]]:
        data = self._read_json(self.habits_file, {"habits": []})
        habits = data.get("habits", [])
        return habits if isinstance(habits, list) else []

    def save_habit(self, habit: dict[str, Any]) -> list[dict[str, Any]]:
        habits = self.list_habits()
        h_id = str(habit.get("id") or str(uuid.uuid4())[:8])
        existing = next((h for h in habits if h.get("id") == h_id), None)

        clean = {
            "id": h_id,
            "name": str(habit.get("name") or "New Habit").strip(),
            "icon": str(habit.get("icon") or "✨").strip() or "✨",
            "color": str(habit.get("color") or "#818cf8"),
            "target_per_week": int(habit.get("target_per_week") or 7),
            "created": str(habit.get("created") or (existing["created"] if existing else date.today().isoformat())),
            "completions": list(dict.fromkeys(habit.get("completions") if habit.get("completions") is not None else (existing["completions"] if existing else []))),
        }

        if existing:
            habits = [clean if h.get("id") == h_id else h for h in habits]
        else:
            habits.append(clean)

        self._write_json(self.habits_file, {"habits": habits})
        return habits

    def toggle_habit_day(self, habit_id: str, day_iso: str) -> list[dict[str, Any]]:
        habits = self.list_habits()
        if day_iso > date.today().isoformat():
            return habits
        for h in habits:
            if h.get("id") == habit_id:
                completions = list(h.get("completions") or [])
                if day_iso in completions:
                    completions.remove(day_iso)
                else:
                    completions.append(day_iso)
                completions.sort()
                h["completions"] = completions
                break
        self._write_json(self.habits_file, {"habits": habits})
        return habits

    def delete_habit(self, habit_id: str) -> list[dict[str, Any]]:
        habits = [h for h in self.list_habits() if h.get("id") != habit_id]
        self._write_json(self.habits_file, {"habits": habits})
        return habits

    # ── Encrypted Vault ─────────────────────────────────────────────────────────

    def get_encrypted_vault(self) -> dict[str, Any]:
        default = {"has_password": False, "verifier": None, "notes": []}
        data = self._read_json(self.encrypted_vault_file, default)
        if not isinstance(data, dict):
            return default
        return {
            "has_password": bool(data.get("verifier")),
            "verifier": data.get("verifier"),
            "notes": data.get("notes") if isinstance(data.get("notes"), list) else [],
        }

    def save_encrypted_vault(self, payload: dict[str, Any]) -> dict[str, Any]:
        clean = {
            "verifier": payload.get("verifier"),
            "notes": payload.get("notes") if isinstance(payload.get("notes"), list) else [],
        }
        self._write_json(self.encrypted_vault_file, clean)
        return self.get_encrypted_vault()

    def reset_encrypted_vault(self) -> dict[str, Any]:
        if self.encrypted_vault_file.exists():
            self.encrypted_vault_file.unlink()
        if self.encrypted_files_dir.exists():
            for f in self.encrypted_files_dir.glob("*.enc"):
                f.unlink()
        return self.get_encrypted_vault()

    def save_encrypted_file(self, file_id: str, payload: dict[str, Any]) -> bool:
        safe_id = re.sub(r"[^a-zA-Z0-9_-]", "_", file_id)
        target = self.encrypted_files_dir / f"{safe_id}.enc"
        self._write_json(target, payload)
        return True

    def load_encrypted_file(self, file_id: str) -> dict[str, Any] | None:
        safe_id = re.sub(r"[^a-zA-Z0-9_-]", "_", file_id)
        target = self.encrypted_files_dir / f"{safe_id}.enc"
        if not target.exists():
            return None
        data = self._read_json(target, None)
        return data if isinstance(data, dict) else None

    # ── Chats ───────────────────────────────────────────────────────────────────

    def list_chats(self) -> list[dict[str, Any]]:
        data = self._read_json(self.chats_file, {"chats": []})
        chats = data.get("chats", [])
        return chats if isinstance(chats, list) else []

    def save_chat(self, chat: dict[str, Any]) -> list[dict[str, Any]]:
        chats = self.list_chats()
        c_id = str(chat.get("id") or f"chat-{str(uuid.uuid4())[:8]}")
        clean = {
            "id": c_id,
            "title": str(chat.get("title") or "New Chat").strip() or "New Chat",
            "model": str(chat.get("model") or ""),
            "provider": str(chat.get("provider") or "ollama"),
            "updated": _now_iso(),
            "messages": chat.get("messages") if isinstance(chat.get("messages"), list) else [],
        }
        chats = [c for c in chats if c.get("id") != c_id]
        chats.insert(0, clean)
        self._write_json(self.chats_file, {"chats": chats})
        return chats

    def delete_chat(self, chat_id: str) -> list[dict[str, Any]]:
        chats = [c for c in self.list_chats() if c.get("id") != chat_id]
        self._write_json(self.chats_file, {"chats": chats})
        return chats

    def delete_all_chats(self) -> list[dict[str, Any]]:
        self._write_json(self.chats_file, {"chats": []})
        return []

    # ── Mini Web Apps ───────────────────────────────────────────────────────────

    def _seed_apps(self) -> None:
        starter_html = (
            "<!DOCTYPE html><html><head><meta charset='UTF-8'><style>"
            "body{font-family:'Segoe UI',sans-serif;background:#0d0f14;color:#eef1f7;display:flex;"
            "flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;}"
            ".timer{font-size:64px;font-weight:700;letter-spacing:2px;margin:16px 0;color:#7c85ff;}"
            "button{background:#6366f1;color:#fff;border:none;padding:10px 20px;border-radius:8px;"
            "font-size:14px;font-weight:600;cursor:pointer;margin:0 6px;}"
            "button.sec{background:#1e2330;border:1px solid #242a38;}"
            "</style></head><body>"
            "<h2>⏱️ Focus Pomodoro</h2><div class='timer' id='t'>25:00</div>"
            "<div><button onclick='toggle()'>Start / Pause</button>"
            "<button class='sec' onclick='reset()'>Reset</button></div>"
            "<script>let s=1500,iv=null;function draw(){let m=String(Math.floor(s/60)).padStart(2,'0'),"
            "sec=String(s%60).padStart(2,'0');document.getElementById('t').textContent=m+':'+sec;}"
            "function toggle(){if(iv){clearInterval(iv);iv=null;}else{iv=setInterval(()=>{if(s>0){s--;draw();}"
            "else{clearInterval(iv);iv=null;}},1000);}}function reset(){clearInterval(iv);iv=null;s=1500;draw();}</script>"
            "</body></html>"
        )
        self._write_json(
            self.apps_file,
            {
                "apps": [
                    {
                        "id": "app-pomodoro",
                        "title": "Pomodoro Timer",
                        "emoji": "⏱️",
                        "description": "Offline 25-minute focus timer",
                        "pinned": True,
                        "html": starter_html,
                        "updated": _now_iso(),
                    }
                ]
            },
        )

    def list_apps(self) -> list[dict[str, Any]]:
        data = self._read_json(self.apps_file, {"apps": []})
        apps = data.get("apps", [])
        if not isinstance(apps, list):
            return []
        apps.sort(key=lambda a: (0 if a.get("pinned") else 1))
        return apps

    def save_app(self, app: dict[str, Any]) -> list[dict[str, Any]]:
        apps = self.list_apps()
        a_id = str(app.get("id") or f"app-{str(uuid.uuid4())[:8]}")
        existing = next((a for a in apps if a.get("id") == a_id), None)
        clean = {
            "id": a_id,
            "title": str(app.get("title") or "Untitled App").strip() or "Untitled App",
            "emoji": str(app.get("emoji") or "🚀").strip() or "🚀",
            "description": str(app.get("description") or "").strip(),
            "pinned": bool(app.get("pinned", existing.get("pinned", False) if existing else False)),
            "html": str(app.get("html") or ""),
            "updated": _now_iso(),
        }
        updated = False
        for i, existing in enumerate(apps):
            if existing.get("id") == a_id:
                apps[i] = clean
                updated = True
                break
        if not updated:
            apps.insert(0, clean)
        self._write_json(self.apps_file, {"apps": apps})
        # Also write index.html into the app's own folder so it can run with local assets
        app_dir = self._app_folder(a_id)
        if clean["html"]:
            (app_dir / "index.html").write_text(clean["html"], encoding="utf-8")
        return apps

    def delete_app(self, app_id: str) -> list[dict[str, Any]]:
        apps = [a for a in self.list_apps() if a.get("id") != app_id]
        self._write_json(self.apps_file, {"apps": apps})
        return apps

    # ── Per-App Persistent Data & Files Folder ──────────────────────────────────

    def _app_folder(self, app_id: str) -> Path:
        safe_id = re.sub(r"[^a-zA-Z0-9_-]", "_", app_id or "default")
        folder = self.app_data_dir / safe_id
        folder.mkdir(parents=True, exist_ok=True)
        return folder

    def get_app_data(self, app_id: str) -> dict[str, Any]:
        data_file = self._app_folder(app_id) / "data.json"
        data = self._read_json(data_file, {})
        return data if isinstance(data, dict) else {}

    def set_app_data(self, app_id: str, data: dict[str, Any]) -> dict[str, Any]:
        data_file = self._app_folder(app_id) / "data.json"
        clean = data if isinstance(data, dict) else {}
        self._write_json(data_file, clean)
        return clean

    def get_app_ls(self, app_id: str) -> dict[str, str]:
        ls_file = self._app_folder(app_id) / "localstorage.json"
        data = self._read_json(ls_file, {})
        if not isinstance(data, dict):
            return {}
        return {str(k): str(v) for k, v in data.items()}

    def set_app_ls(self, app_id: str, data: dict[str, Any]) -> dict[str, str]:
        ls_file = self._app_folder(app_id) / "localstorage.json"
        clean = {str(k): str(v) for k, v in data.items()} if isinstance(data, dict) else {}
        self._write_json(ls_file, clean)
        return clean

    def list_app_files(self, app_id: str) -> list[dict[str, Any]]:
        app_dir = self._app_folder(app_id)
        out: list[dict[str, Any]] = []
        for p in sorted(app_dir.iterdir(), key=lambda x: x.name.lower()):
            if p.is_file():
                out.append({"name": p.name, "ext": p.suffix.lower(), "size": p.stat().st_size})
        return out

    def read_app_file(self, app_id: str, filename: str) -> str:
        app_dir = self._app_folder(app_id)
        target = app_dir / Path(filename).name
        if not target.exists() or not target.is_file():
            return ""
        return target.read_text(encoding="utf-8", errors="replace")

    def write_app_file(self, app_id: str, filename: str, content: str) -> list[dict[str, Any]]:
        app_dir = self._app_folder(app_id)
        safe_name = Path(filename).name.strip()
        if safe_name:
            (app_dir / safe_name).write_text(str(content or ""), encoding="utf-8")
            if safe_name.lower() == "index.html":
                apps = self.list_apps()
                for a in apps:
                    if a.get("id") == app_id:
                        a["html"] = str(content or "")
                        a["updated"] = _now_iso()
                        self._write_json(self.apps_file, {"apps": apps})
                        break
        return self.list_app_files(app_id)

    def delete_app_file(self, app_id: str, filename: str) -> list[dict[str, Any]]:
        app_dir = self._app_folder(app_id)
        target = app_dir / Path(filename).name
        if target.exists() and target.is_file():
            target.unlink()
        return self.list_app_files(app_id)

    # ── Files Section Storage (Folders & Tags) ──────────────────────────────────

    def _safe_file_path(self, rel_path: str) -> Path:
        parts = [p for p in Path(rel_path).parts if p not in ("", ".", "..")]
        return self.files_dir.joinpath(*parts) if parts else self.files_dir

    def _read_files_meta(self) -> dict[str, Any]:
        meta = self._read_json(self.files_meta_file, {})
        return meta if isinstance(meta, dict) else {}

    def list_file_folders(self) -> list[str]:
        folders = ["Root"]
        for p in sorted(self.files_dir.rglob("*")):
            if p.is_dir():
                rel = p.relative_to(self.files_dir).as_posix()
                if rel and rel not in folders:
                    folders.append(rel)
        return folders

    def create_file_folder(self, folder_name: str) -> list[str]:
        clean = re.sub(r'[<>:"|?*]', "", folder_name.strip()).strip("/\\")
        if clean and clean.lower() != "root":
            target = self._safe_file_path(clean)
            target.mkdir(parents=True, exist_ok=True)
        return self.list_file_folders()

    def list_files(self) -> list[dict[str, Any]]:
        meta = self._read_files_meta()
        items: list[dict[str, Any]] = []
        all_files = [p for p in self.files_dir.rglob("*") if p.is_file()]
        all_files.sort(key=lambda x: x.stat().st_mtime, reverse=True)
        for p in all_files:
            st = p.stat()
            rel = p.relative_to(self.files_dir).as_posix()
            parent_rel = p.parent.relative_to(self.files_dir).as_posix()
            folder = "Root" if parent_rel == "." else parent_rel
            f_meta = meta.get(rel) if isinstance(meta.get(rel), dict) else {}
            tags = f_meta.get("tags") if isinstance(f_meta.get("tags"), list) else []
            items.append(
                {
                    "name": p.name,
                    "rel_path": rel,
                    "folder": folder,
                    "ext": p.suffix.lower(),
                    "size": st.st_size,
                    "modified": datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds"),
                    "uri": p.as_uri(),
                    "tags": [str(t) for t in tags if str(t).strip()],
                }
            )
        return items

    def set_file_tags(self, rel_path: str, tags: list[str]) -> list[dict[str, Any]]:
        meta = self._read_files_meta()
        clean_tags = list(dict.fromkeys(str(t).strip() for t in tags if str(t).strip()))
        entry = meta.get(rel_path) if isinstance(meta.get(rel_path), dict) else {}
        entry["tags"] = clean_tags
        meta[rel_path] = entry
        self._write_json(self.files_meta_file, meta)
        return self.list_files()

    def move_file(self, rel_path: str, target_folder: str) -> list[dict[str, Any]]:
        src = self._safe_file_path(rel_path)
        if not src.exists() or not src.is_file():
            return self.list_files()
        dst_dir = self.files_dir if not target_folder or target_folder == "Root" else self._safe_file_path(target_folder)
        dst_dir.mkdir(parents=True, exist_ok=True)
        dst = dst_dir / src.name
        if src != dst and not dst.exists():
            src.rename(dst)
            new_rel = dst.relative_to(self.files_dir).as_posix()
            meta = self._read_files_meta()
            if rel_path in meta:
                meta[new_rel] = meta.pop(rel_path)
                self._write_json(self.files_meta_file, meta)
        return self.list_files()

    def rename_file(self, rel_path: str, new_name: str) -> list[dict[str, Any]]:
        src = self._safe_file_path(rel_path)
        dst_name = Path(new_name).name.strip()
        if src.exists() and dst_name and src.name != dst_name:
            dst = src.parent / dst_name
            if not dst.exists():
                src.rename(dst)
                new_rel = dst.relative_to(self.files_dir).as_posix()
                meta = self._read_files_meta()
                if rel_path in meta:
                    meta[new_rel] = meta.pop(rel_path)
                    self._write_json(self.files_meta_file, meta)
        return self.list_files()

    def delete_file(self, rel_path: str) -> list[dict[str, Any]]:
        target = self._safe_file_path(rel_path)
        if target.exists() and target.is_file():
            target.unlink()
            meta = self._read_files_meta()
            if rel_path in meta:
                meta.pop(rel_path, None)
                self._write_json(self.files_meta_file, meta)
        return self.list_files()

    def read_file_text(self, rel_path: str, max_bytes: int = 500_000) -> str:
        target = self._safe_file_path(rel_path)
        if not target.exists() or not target.is_file():
            return ""
        raw = target.read_bytes()[:max_bytes]
        return raw.decode("utf-8", errors="replace")
