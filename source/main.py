"""
FolioNote — 100% Offline, Private Windows Notes, Calendar & Habit Tracker.
Built with pywebview (Edge WebView2) and plain-text local Markdown storage.
"""

from __future__ import annotations

import base64
import ctypes
import http.server
import json
import mimetypes
import os
import shutil
import socketserver
import sys
import threading
import urllib.parse
import webbrowser
from pathlib import Path
from typing import Any

import webview

import ai_client
from storage import LocalStorage, parse_frontmatter


def get_resource_path(relative_path: str) -> Path:
    """Resolve resource path for both dev mode and PyInstaller one-file bundle."""
    base = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    return base / relative_path


class _LoopbackAppServer:
    """100% local loopback-only HTTP server (127.0.0.1) for running multi-file Mini Apps."""

    def __init__(self, storage: LocalStorage) -> None:
        self.storage = storage
        self.port = 0
        self._server: socketserver.ThreadingTCPServer | None = None

    def start(self) -> int:
        storage = self.storage

        class Handler(http.server.SimpleHTTPRequestHandler):
            def __init__(self, *args: Any, **kwargs: Any) -> None:
                super().__init__(*args, directory=str(storage.app_data_dir), **kwargs)

            def log_message(self, format: str, *args: Any) -> None:
                pass

            def guess_type(self, path: str) -> str:
                if str(path).lower().endswith((".sw", ".mjs")):
                    return "application/javascript"
                ctype, _ = mimetypes.guess_type(path)
                return ctype or "application/octet-stream"

            def end_headers(self) -> None:
                self.send_header("Cache-Control", "no-store")
                super().end_headers()

            def _send_json(self, code: int, obj: Any) -> None:
                body = json.dumps(obj).encode("utf-8")
                self.send_response(code)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self) -> None:
                parsed = urllib.parse.urlparse(self.path)
                if parsed.path.startswith("/_folio_api/data/"):
                    app_id = urllib.parse.unquote(parsed.path.split("/_folio_api/data/", 1)[1])
                    self._send_json(200, storage.get_app_data(app_id))
                    return
                if parsed.path.startswith("/_folio_api/ls/"):
                    app_id = urllib.parse.unquote(parsed.path.split("/_folio_api/ls/", 1)[1])
                    self._send_json(200, storage.get_app_ls(app_id))
                    return
                if parsed.path.startswith("/_folio_api/files/"):
                    app_id = urllib.parse.unquote(parsed.path.split("/_folio_api/files/", 1)[1])
                    self._send_json(200, storage.list_app_files(app_id))
                    return
                if parsed.path.lower().endswith("/index.html"):
                    parts = [p for p in parsed.path.split("/") if p]
                    if len(parts) == 2:
                        app_id = urllib.parse.unquote(parts[0])
                        idx_path = storage._app_folder(app_id) / "index.html"
                        if idx_path.exists():
                            html_txt = idx_path.read_text(encoding="utf-8", errors="replace")
                            ls_initial = json.dumps(storage.get_app_ls(app_id)).replace("</script", "<\\/script")
                            sdk = (
                                "<script>"
                                f"(function(){{var _id={json.dumps(app_id)};var _store={ls_initial};"
                                "function _sync(){try{fetch('/_folio_api/ls/'+encodeURIComponent(_id),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(_store),keepalive:true});}catch(e){}}"
                                "var _ls={get length(){return Object.keys(_store).length;},key:function(i){return Object.keys(_store)[i]||null;},getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(_store,k)?_store[k]:null;},setItem:function(k,v){_store[String(k)]=String(v);_sync();},removeItem:function(k){delete _store[String(k)];_sync();},clear:function(){_store={};_sync();}};"
                                "try{Object.defineProperty(window,'localStorage',{value:_ls,configurable:true});}catch(e){}"
                                "})();"
                                f"window.FOLIO_APP_ID={json.dumps(app_id)};"
                                "window.FolioApp={"
                                f"_id:{json.dumps(app_id)},"
                                "getData:async function(){const r=await fetch('/_folio_api/data/'+encodeURIComponent(this._id));return await r.json();},"
                                "setData:async function(d){const r=await fetch('/_folio_api/data/'+encodeURIComponent(this._id),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d||{}),keepalive:true});return await r.json();},"
                                "getItem:async function(k){const d=await this.getData();return d[k];},"
                                "setItem:async function(k,v){const d=await this.getData();d[k]=v;return await this.setData(d);},"
                                "removeItem:async function(k){const d=await this.getData();delete d[k];return await this.setData(d);},"
                                "clear:async function(){return await this.setData({});},"
                                "listFiles:async function(){const r=await fetch('/_folio_api/files/'+encodeURIComponent(this._id));return await r.json();},"
                                "readFile:async function(n){const r=await fetch('/_folio_api/file/'+encodeURIComponent(this._id),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'read',name:n})});return (await r.json()).content;},"
                                "writeFile:async function(n,c){const r=await fetch('/_folio_api/file/'+encodeURIComponent(this._id),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'write',name:n,content:c})});return await r.json();},"
                                "deleteFile:async function(n){const r=await fetch('/_folio_api/file/'+encodeURIComponent(this._id),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'delete',name:n})});return await r.json();}"
                                "};"
                                "</script>"
                            )
                            if "<head" in html_txt.lower():
                                import re as _re
                                html_txt = _re.sub(r"(<head[^>]*>)", lambda m: m.group(1) + sdk, html_txt, count=1, flags=_re.I)
                            else:
                                html_txt = sdk + html_txt
                            body = html_txt.encode("utf-8")
                            self.send_response(200)
                            self.send_header("Content-Type", "text/html; charset=utf-8")
                            self.send_header("Content-Length", str(len(body)))
                            self.end_headers()
                            self.wfile.write(body)
                            return
                super().do_GET()

            def do_POST(self) -> None:
                parsed = urllib.parse.urlparse(self.path)
                length = int(self.headers.get("Content-Length", "0") or 0)
                raw = self.rfile.read(length) if length > 0 else b"{}"
                try:
                    payload = json.loads(raw.decode("utf-8", errors="replace"))
                except Exception:
                    payload = {}

                if parsed.path.startswith("/_folio_api/data/"):
                    app_id = urllib.parse.unquote(parsed.path.split("/_folio_api/data/", 1)[1])
                    self._send_json(200, storage.set_app_data(app_id, payload if isinstance(payload, dict) else {}))
                    return
                if parsed.path.startswith("/_folio_api/ls/"):
                    app_id = urllib.parse.unquote(parsed.path.split("/_folio_api/ls/", 1)[1])
                    self._send_json(200, storage.set_app_ls(app_id, payload if isinstance(payload, dict) else {}))
                    return
                if parsed.path.startswith("/_folio_api/file/"):
                    app_id = urllib.parse.unquote(parsed.path.split("/_folio_api/file/", 1)[1])
                    action = payload.get("action")
                    name = str(payload.get("name") or "")
                    if action == "read":
                        self._send_json(200, {"content": storage.read_app_file(app_id, name)})
                    elif action == "write":
                        files = storage.write_app_file(app_id, name, str(payload.get("content") or ""))
                        self._send_json(200, {"files": files})
                    elif action == "delete":
                        files = storage.delete_app_file(app_id, name)
                        self._send_json(200, {"files": files})
                    else:
                        self._send_json(400, {"error": "unknown action"})
                    return
                self._send_json(404, {"error": "not found"})

        class ReusableTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
            allow_reuse_address = True
            daemon_threads = True

        self._server = ReusableTCPServer(("127.0.0.1", 0), Handler)
        self.port = int(self._server.server_address[1])
        t = threading.Thread(target=self._server.serve_forever, daemon=True)
        t.start()
        return self.port


class DesktopApi:
    def __init__(self) -> None:
        self.storage = LocalStorage()
        self._window: webview.Window | None = None
        self._app_server = _LoopbackAppServer(self.storage)
        self._app_server_port = self._app_server.start()

    def attach_window(self, window: webview.Window) -> None:
        self._window = window

    def get_initial_state(self) -> dict[str, Any]:
        return {
            "notes": self.storage.list_notes(),
            "folders": self.storage.list_folders(),
            "events": self.storage.list_events(),
            "habits": self.storage.list_habits(),
            "settings": self.storage.get_settings(),
            "encrypted_vault": self.storage.get_encrypted_vault(),
            "chats": self.storage.list_chats(),
            "apps": self.storage.list_apps(),
            "files": self.storage.list_files(),
            "file_folders": self.storage.list_file_folders(),
        }

    # ── Notes ───────────────────────────────────────────────────────────────────

    def save_note(self, payload: dict[str, Any]) -> dict[str, Any]:
        note = self.storage.save_note(payload)
        return {
            "note": note,
            "folders": self.storage.list_folders(),
        }

    def delete_note_permanently(self, note_id: str) -> dict[str, Any]:
        ok = self.storage.delete_note_permanently(note_id)
        return {"deleted": ok}

    # ── Folders ─────────────────────────────────────────────────────────────────

    def create_folder(self, name: str) -> list[str]:
        return self.storage.create_folder(name)

    def rename_folder(self, old_name: str, new_name: str) -> dict[str, Any]:
        folders = self.storage.rename_folder(old_name, new_name)
        return {"folders": folders, "notes": self.storage.list_notes()}

    def delete_folder(self, name: str) -> dict[str, Any]:
        folders = self.storage.delete_folder(name)
        return {"folders": folders, "notes": self.storage.list_notes()}

    # ── Calendar ────────────────────────────────────────────────────────────────

    def save_event(self, event: dict[str, Any]) -> list[dict[str, Any]]:
        return self.storage.save_event(event)

    def delete_event(self, event_id: str) -> list[dict[str, Any]]:
        return self.storage.delete_event(event_id)

    # ── Habits ──────────────────────────────────────────────────────────────────

    def save_habit(self, habit: dict[str, Any]) -> list[dict[str, Any]]:
        return self.storage.save_habit(habit)

    def toggle_habit_day(self, habit_id: str, day_iso: str) -> list[dict[str, Any]]:
        return self.storage.toggle_habit_day(habit_id, day_iso)

    def delete_habit(self, habit_id: str) -> list[dict[str, Any]]:
        return self.storage.delete_habit(habit_id)

    # ── Encrypted Vault ─────────────────────────────────────────────────────────

    def save_encrypted_vault(self, payload: dict[str, Any]) -> dict[str, Any]:
        return self.storage.save_encrypted_vault(payload)

    def reset_encrypted_vault(self) -> dict[str, Any]:
        return self.storage.reset_encrypted_vault()

    def save_encrypted_file(self, file_id: str, payload: dict[str, Any]) -> bool:
        return self.storage.save_encrypted_file(file_id, payload)

    def load_encrypted_file(self, file_id: str) -> dict[str, Any] | None:
        return self.storage.load_encrypted_file(file_id)

    def pick_any_file_bytes(self) -> dict[str, Any] | None:
        if not self._window:
            return None
        dialog_type = getattr(webview, "FileDialog", None)
        open_dlg = dialog_type.OPEN if dialog_type else webview.OPEN_DIALOG
        docs_dir = Path.home() / "Documents"
        start_dir = str(docs_dir if docs_dir.exists() else Path.home())
        result = self._window.create_file_dialog(
            open_dlg,
            directory=start_dir,
            allow_multiple=False,
            file_types=("All files (*.*)",),
        )
        if not result:
            return None
        chosen = result[0] if isinstance(result, (list, tuple)) else result
        p = Path(chosen)
        if not p.is_file():
            return None
        raw = p.read_bytes()
        if len(raw) > 25 * 1024 * 1024:
            return {"error": "File exceeds 25 MB limit for encrypted storage."}
        mime, _ = mimetypes.guess_type(str(p))
        return {
            "name": p.name,
            "ext": p.suffix.lower(),
            "mime": mime or "application/octet-stream",
            "b64": base64.b64encode(raw).decode("ascii"),
        }

    def open_external_url(self, url: str) -> bool:
        if url.startswith(("https://", "http://")):
            webbrowser.open(url)
            return True
        return False

    def save_bytes_dialog(self, default_name: str, b64_data: str) -> str | None:
        if not self._window:
            return None
        dialog_type = getattr(webview, "FileDialog", None)
        save_dlg = dialog_type.SAVE if dialog_type else webview.SAVE_DIALOG
        docs_dir = Path.home() / "Documents"
        start_dir = str(docs_dir if docs_dir.exists() else Path.home())
        result = self._window.create_file_dialog(
            save_dlg,
            directory=start_dir,
            save_filename=default_name or "media",
            file_types=("All files (*.*)",),
        )
        if not result:
            return None
        target = result[0] if isinstance(result, (list, tuple)) else result
        if not target:
            return None
        Path(target).write_bytes(base64.b64decode(b64_data))
        return str(target)

    def download_media_uri(self, uri: str, default_name: str = "media") -> str | None:
        if not self._window:
            return None
        parsed = urllib.parse.urlparse(uri)
        src_path = None
        if parsed.scheme == "file":
            raw_path = urllib.request.url2pathname(parsed.path)
            p = Path(raw_path)
            if p.exists() and p.is_file():
                src_path = p
                if not default_name or default_name == "media":
                    default_name = p.name
        dialog_type = getattr(webview, "FileDialog", None)
        save_dlg = dialog_type.SAVE if dialog_type else webview.SAVE_DIALOG
        docs_dir = Path.home() / "Documents"
        start_dir = str(docs_dir if docs_dir.exists() else Path.home())
        result = self._window.create_file_dialog(
            save_dlg,
            directory=start_dir,
            save_filename=default_name,
            file_types=("All files (*.*)",),
        )
        if not result:
            return None
        target = result[0] if isinstance(result, (list, tuple)) else result
        if not target:
            return None
        if src_path:
            shutil.copy2(src_path, Path(target))
            return str(target)
        if uri.startswith(("http://", "https://")):
            with urllib.request.urlopen(uri, timeout=20) as resp:
                Path(target).write_bytes(resp.read())
            return str(target)
        return None

    # ── AI Chat & Mini Apps ─────────────────────────────────────────────────────

    def list_ai_models(self) -> dict[str, Any]:
        try:
            models = ai_client.list_models(self.storage.get_settings())
            return {"ok": True, "models": models}
        except Exception as e:
            return {"ok": False, "models": [], "error": str(e)}

    def send_chat_message(self, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            settings = self.storage.get_settings()
            model = str(payload.get("model") or "")
            messages = payload.get("messages") or []
            sys_prompt = str(payload.get("system_prompt") if payload.get("system_prompt") is not None else settings.get("system_prompt", ""))
            reply = ai_client.chat_completion(settings, model, messages, sys_prompt)
            return {"ok": True, "reply": reply}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def save_chat(self, chat: dict[str, Any]) -> list[dict[str, Any]]:
        return self.storage.save_chat(chat)

    def delete_chat(self, chat_id: str) -> list[dict[str, Any]]:
        return self.storage.delete_chat(chat_id)

    def delete_all_chats(self) -> list[dict[str, Any]]:
        return self.storage.delete_all_chats()

    def save_app(self, app: dict[str, Any]) -> list[dict[str, Any]]:
        return self.storage.save_app(app)

    def delete_app(self, app_id: str) -> list[dict[str, Any]]:
        return self.storage.delete_app(app_id)

    def get_app_data(self, app_id: str) -> dict[str, Any]:
        return self.storage.get_app_data(app_id)

    def set_app_data(self, app_id: str, data: dict[str, Any]) -> dict[str, Any]:
        return self.storage.set_app_data(app_id, data)

    def get_app_run_url(self, app_id: str) -> dict[str, Any]:
        app_dir = self.storage._app_folder(app_id)
        idx = app_dir / "index.html"
        if not idx.exists():
            return {"url": None, "port": self._app_server_port}
        return {
            "url": f"http://127.0.0.1:{self._app_server_port}/{urllib.parse.quote(app_dir.name)}/index.html",
            "port": self._app_server_port,
        }

    def list_app_files(self, app_id: str) -> list[dict[str, Any]]:
        return self.storage.list_app_files(app_id)

    def read_app_file(self, app_id: str, filename: str) -> str:
        return self.storage.read_app_file(app_id, filename)

    def write_app_file(self, app_id: str, filename: str, content: str) -> list[dict[str, Any]]:
        return self.storage.write_app_file(app_id, filename, content)

    def delete_app_file(self, app_id: str, filename: str) -> list[dict[str, Any]]:
        return self.storage.delete_app_file(app_id, filename)

    def upload_app_files(self, app_id: str | None = None) -> dict[str, Any] | None:
        if not self._window:
            return None
        dialog_type = getattr(webview, "FileDialog", None)
        open_dlg = dialog_type.OPEN if dialog_type else webview.OPEN_DIALOG
        docs_dir = Path.home() / "Documents"
        start_dir = str(docs_dir if docs_dir.exists() else Path.home())
        result = self._window.create_file_dialog(
            open_dlg,
            directory=start_dir,
            allow_multiple=True,
            file_types=("All files (*.*)",),
        )
        if not result:
            return None

        paths = [Path(fp) for fp in result if Path(fp).is_file()]
        if not paths:
            return None

        # Pick main HTML file (prefer index.html, otherwise first .html/.htm file)
        html_file = next((p for p in paths if p.name.lower() == "index.html"), None)
        if not html_file:
            html_file = next((p for p in paths if p.suffix.lower() in (".html", ".htm")), None)

        if not app_id:
            title = html_file.stem if html_file else paths[0].stem
            html_txt = html_file.read_text(encoding="utf-8", errors="replace") if html_file else ""
            created_apps = self.storage.save_app(
                {
                    "title": title,
                    "emoji": "🌐",
                    "description": "Uploaded web app",
                    "html": html_txt,
                }
            )
            app_id = created_apps[0]["id"]

        app_dir = self.storage._app_folder(app_id)
        for src in paths:
            shutil.copy2(src, app_dir / src.name)

        # Ensure index.html exists and app.html is synced even if the uploaded file wasn't named index.html
        if html_file:
            html_txt = html_file.read_text(encoding="utf-8", errors="replace")
            (app_dir / "index.html").write_text(html_txt, encoding="utf-8")
            apps = self.storage.list_apps()
            for a in apps:
                if a.get("id") == app_id:
                    a["html"] = html_txt
                    self.storage.save_app(a)
                    break

        return {
            "app_id": app_id,
            "files": self.storage.list_app_files(app_id),
            "apps": self.storage.list_apps(),
        }

    def upload_app_folder(self) -> dict[str, Any] | None:
        if not self._window:
            return None
        dialog_type = getattr(webview, "FileDialog", None)
        folder_dlg = dialog_type.FOLDER if dialog_type else webview.FOLDER_DIALOG
        docs_dir = Path.home() / "Documents"
        start_dir = str(docs_dir if docs_dir.exists() else Path.home())
        result = self._window.create_file_dialog(folder_dlg, directory=start_dir)
        if not result:
            return None
        chosen = result[0] if isinstance(result, (list, tuple)) else result
        if not chosen:
            return None
        src_dir = Path(chosen)
        if not src_dir.is_dir():
            return None
        idx_file = src_dir / "index.html"
        html_txt = idx_file.read_text(encoding="utf-8", errors="replace") if idx_file.exists() else ""
        apps = self.storage.save_app(
            {
                "title": src_dir.name,
                "emoji": "🌐",
                "description": f"Imported from {src_dir.name}",
                "html": html_txt,
            }
        )
        new_app = apps[0]
        dst_dir = self.storage._app_folder(new_app["id"])
        for item in src_dir.rglob("*"):
            if item.is_file():
                rel = item.relative_to(src_dir)
                target = dst_dir / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(item, target)
        return {"app": new_app, "apps": self.storage.list_apps()}

    # ── Windows Native Clipboard ────────────────────────────────────────────────

    def copy_to_clipboard(self, text: str) -> bool:
        if os.name != "nt":
            return False
        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32
        CF_UNICODETEXT = 13
        GMEM_MOVEABLE = 0x0002

        user32.OpenClipboard.argtypes = [ctypes.c_void_p]
        user32.OpenClipboard.restype = ctypes.c_bool
        user32.EmptyClipboard.restype = ctypes.c_bool
        user32.SetClipboardData.argtypes = [ctypes.c_uint, ctypes.c_void_p]
        user32.SetClipboardData.restype = ctypes.c_void_p
        user32.CloseClipboard.restype = ctypes.c_bool
        kernel32.GlobalAlloc.argtypes = [ctypes.c_uint, ctypes.c_size_t]
        kernel32.GlobalAlloc.restype = ctypes.c_void_p
        kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
        kernel32.GlobalLock.restype = ctypes.c_void_p
        kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]

        data = (text or "").encode("utf-16-le") + b"\x00\x00"
        if not user32.OpenClipboard(None):
            return False
        try:
            user32.EmptyClipboard()
            h_mem = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(data))
            if not h_mem:
                return False
            ptr = kernel32.GlobalLock(h_mem)
            if not ptr:
                return False
            try:
                ctypes.memmove(ptr, data, len(data))
            finally:
                kernel32.GlobalUnlock(h_mem)
            user32.SetClipboardData(CF_UNICODETEXT, h_mem)
            return True
        finally:
            user32.CloseClipboard()

    # ── Files Section ───────────────────────────────────────────────────────────

    def create_file_folder(self, folder_name: str) -> list[str]:
        return self.storage.create_file_folder(folder_name)

    def move_file(self, rel_path: str, target_folder: str) -> list[dict[str, Any]]:
        return self.storage.move_file(rel_path, target_folder)

    def set_file_tags(self, rel_path: str, tags: list[str]) -> list[dict[str, Any]]:
        return self.storage.set_file_tags(rel_path, tags)

    def upload_files(self, target_folder: str = "Root") -> dict[str, Any]:
        if not self._window:
            return {"files": self.storage.list_files(), "folders": self.storage.list_file_folders()}
        dialog_type = getattr(webview, "FileDialog", None)
        open_dlg = dialog_type.OPEN if dialog_type else webview.OPEN_DIALOG
        docs_dir = Path.home() / "Documents"
        start_dir = str(docs_dir if docs_dir.exists() else Path.home())
        result = self._window.create_file_dialog(
            open_dlg,
            directory=start_dir,
            allow_multiple=True,
            file_types=("All files (*.*)",),
        )
        dst_dir = (
            self.storage.files_dir
            if not target_folder or target_folder == "Root"
            else self.storage._safe_file_path(target_folder)
        )
        dst_dir.mkdir(parents=True, exist_ok=True)
        if result:
            for fp in result:
                src = Path(fp)
                if src.is_file():
                    dst = dst_dir / src.name
                    if dst.exists():
                        stem, suf = src.stem, src.suffix
                        idx = 1
                        while (dst_dir / f"{stem}_{idx}{suf}").exists():
                            idx += 1
                        dst = dst_dir / f"{stem}_{idx}{suf}"
                    shutil.copy2(src, dst)
        return {"files": self.storage.list_files(), "folders": self.storage.list_file_folders()}

    def rename_file(self, rel_path: str, new_name: str) -> list[dict[str, Any]]:
        return self.storage.rename_file(rel_path, new_name)

    def delete_file(self, rel_path: str) -> list[dict[str, Any]]:
        return self.storage.delete_file(rel_path)

    def read_file_text(self, rel_path: str) -> str:
        return self.storage.read_file_text(rel_path)

    def download_file(self, rel_path: str) -> str | None:
        if not self._window:
            return None
        src = self.storage._safe_file_path(rel_path)
        if not src.exists() or not src.is_file():
            return None
        dialog_type = getattr(webview, "FileDialog", None)
        save_dlg = dialog_type.SAVE if dialog_type else webview.SAVE_DIALOG
        docs_dir = Path.home() / "Documents"
        start_dir = str(docs_dir if docs_dir.exists() else Path.home())
        result = self._window.create_file_dialog(
            save_dlg,
            directory=start_dir,
            save_filename=src.name,
            file_types=("All files (*.*)",),
        )
        if not result:
            return None
        target = result[0] if isinstance(result, (list, tuple)) else result
        if not target:
            return None
        shutil.copy2(src, Path(target))
        return str(target)

    def pick_app_files(self) -> list[dict[str, str]]:
        if not self._window:
            return []
        dialog_type = getattr(webview, "FileDialog", None)
        open_dlg = dialog_type.OPEN if dialog_type else webview.OPEN_DIALOG
        docs_dir = Path.home() / "Documents"
        start_dir = str(docs_dir if docs_dir.exists() else Path.home())
        result = self._window.create_file_dialog(
            open_dlg,
            directory=start_dir,
            allow_multiple=True,
            file_types=("All files (*.*)",),
        )
        if not result:
            return []
        files = []
        for fp in result:
            p = Path(fp)
            try:
                files.append({"name": p.name, "ext": p.suffix.lower(), "content": p.read_text(encoding="utf-8")})
            except Exception:
                continue
        return files

    def pick_media_file(self) -> dict[str, str] | None:
        if not self._window:
            return None
        dialog_type = getattr(webview, "FileDialog", None)
        open_dlg = dialog_type.OPEN if dialog_type else webview.OPEN_DIALOG
        docs_dir = Path.home() / "Documents"
        start_dir = str(docs_dir if docs_dir.exists() else Path.home())
        result = self._window.create_file_dialog(
            open_dlg,
            directory=start_dir,
            allow_multiple=False,
            file_types=(
                "Images (*.png)",
                "JPEG (*.jpg)",
                "Video (*.mp4)",
                "Audio (*.mp3)",
                "WAV Audio (*.wav)",
                "All files (*.*)",
            ),
        )
        if not result:
            return None
        chosen = result[0] if isinstance(result, (list, tuple)) else result
        if not chosen:
            return None
        p = Path(chosen)
        return {"name": p.stem, "uri": p.as_uri()}

    # ── Settings & Native Windows Integration ───────────────────────────────────

    def update_settings(self, updates: dict[str, Any]) -> dict[str, Any]:
        return self.storage.update_settings(updates)

    def open_data_folder(self) -> bool:
        path = str(self.storage.vault_dir)
        if os.name == "nt":
            os.startfile(path)  # type: ignore[attr-defined]
        return True

    def choose_vault_folder(self) -> dict[str, Any] | None:
        if not self._window:
            return None
        dialog_type = getattr(webview, "FileDialog", None)
        folder_dlg = dialog_type.FOLDER if dialog_type else webview.FOLDER_DIALOG
        result = self._window.create_file_dialog(
            folder_dlg,
            directory=str(self.storage.vault_dir),
        )
        if not result:
            return None
        chosen = result[0] if isinstance(result, (list, tuple)) else result
        if not chosen:
            return None
        self.storage.update_settings({"vault_path": chosen, "first_launch_done": True})
        return self.get_initial_state()

    def export_file(self, default_name: str, content: str, file_type: str = "md") -> str | None:
        if not self._window:
            return None
        ext = "html" if file_type == "html" else "md"
        file_types = (
            ("HTML Document (*.html)",)
            if ext == "html"
            else ("Markdown File (*.md)", "Text File (*.txt)")
        )
        docs_dir = Path.home() / "Documents"
        start_dir = str(docs_dir if docs_dir.exists() else Path.home())
        dialog_type = getattr(webview, "FileDialog", None)
        save_dlg = dialog_type.SAVE if dialog_type else webview.SAVE_DIALOG
        result = self._window.create_file_dialog(
            save_dlg,
            directory=start_dir,
            save_filename=f"{default_name}.{ext}",
            file_types=file_types,
        )
        if not result:
            return None
        target = result[0] if isinstance(result, (list, tuple)) else result
        if not target:
            return None
        Path(target).write_text(content, encoding="utf-8")
        return str(target)

    def import_markdown_files(self, folder: str = "General") -> list[dict[str, Any]]:
        if not self._window:
            return []
        docs_dir = Path.home() / "Documents"
        start_dir = str(docs_dir if docs_dir.exists() else Path.home())
        dialog_type = getattr(webview, "FileDialog", None)
        open_dlg = dialog_type.OPEN if dialog_type else webview.OPEN_DIALOG
        result = self._window.create_file_dialog(
            open_dlg,
            directory=start_dir,
            allow_multiple=True,
            file_types=("Markdown (*.md)", "Text (*.txt)", "All files (*.*)"),
        )
        if not result:
            return []
        imported = []
        for file_path in result:
            p = Path(file_path)
            try:
                raw = p.read_text(encoding="utf-8")
                meta, body = parse_frontmatter(raw)
                saved = self.storage.save_note(
                    {
                        "title": meta.get("title") or p.stem,
                        "folder": folder or meta.get("folder") or "General",
                        "labels": meta.get("labels") if isinstance(meta.get("labels"), list) else [],
                        "pinned": bool(meta.get("pinned", False)),
                        "favorite": bool(meta.get("favorite", False)),
                        "content": body,
                    }
                )
                imported.append(saved)
            except Exception:
                continue
        return imported


def main() -> None:
    api = DesktopApi()
    index_html = get_resource_path("assets/index.html")
    icon_path = get_resource_path("assets/app.ico")

    window = webview.create_window(
        title="FolioNote",
        url=index_html.as_uri(),
        js_api=api,
        width=1320,
        height=840,
        min_size=(900, 600),
        background_color="#0d0f14",
        text_select=True,
    )
    api.attach_window(window)

    start_kwargs: dict[str, Any] = {
        "gui": "edgechromium",
        "debug": False,
    }
    if icon_path.exists():
        start_kwargs["icon"] = str(icon_path)

    webview.start(**start_kwargs)


if __name__ == "__main__":
    main()
