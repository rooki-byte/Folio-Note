"""
Pure-Python, zero-dependency AI API client for FolioNote v2.
Supports local Ollama (default) plus optional OpenAI, Anthropic, Google Gemini,
and Custom OpenAI-Compatible endpoints.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from typing import Any


def _http_json(
    url: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    timeout: int = 120,
) -> dict[str, Any]:
    req_headers = {"Content-Type": "application/json", **(headers or {})}
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {e.code}: {err_body[:300]}") from e
    except urllib.error.URLError as e:
        raise RuntimeError(f"Connection failed: {e.reason}") from e


def list_models(settings: dict[str, Any]) -> list[str]:
    provider = settings.get("ai_provider", "ollama")
    if provider == "ollama":
        base = (settings.get("ollama_url") or "http://localhost:11434").rstrip("/")
        data = _http_json(f"{base}/api/tags", method="GET", timeout=8)
        models = [m.get("name", "") for m in data.get("models", []) if m.get("name")]
        return models
    if provider == "openai":
        return ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "o3-mini"]
    if provider == "anthropic":
        return ["claude-sonnet-4-20250514", "claude-3-5-haiku-latest", "claude-3-7-sonnet-latest"]
    if provider == "gemini":
        return ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"]
    if provider == "custom":
        base = (settings.get("custom_ai_url") or "").rstrip("/")
        key = settings.get("custom_ai_key") or ""
        if base:
            try:
                headers = {"Authorization": f"Bearer {key}"} if key else {}
                data = _http_json(f"{base}/models", method="GET", headers=headers, timeout=8)
                models = [m.get("id", "") for m in data.get("data", []) if m.get("id")]
                if models:
                    return models
            except Exception:
                pass
        custom_model = settings.get("custom_ai_model") or "local-model"
        return [custom_model]
    return []


def chat_completion(
    settings: dict[str, Any],
    model: str,
    messages: list[dict[str, str]],
    system_prompt: str = "",
) -> str:
    provider = settings.get("ai_provider", "ollama")

    if provider == "ollama":
        base = (settings.get("ollama_url") or "http://localhost:11434").rstrip("/")
        full_msgs = []
        if system_prompt.strip():
            full_msgs.append({"role": "system", "content": system_prompt.strip()})
        full_msgs.extend(messages)
        data = _http_json(
            f"{base}/api/chat",
            method="POST",
            payload={"model": model, "messages": full_msgs, "stream": False},
            timeout=180,
        )
        return str((data.get("message") or {}).get("content") or "")

    if provider in ("openai", "custom"):
        if provider == "openai":
            base = "https://api.openai.com/v1"
            key = settings.get("openai_api_key") or ""
        else:
            base = (settings.get("custom_ai_url") or "http://localhost:1234/v1").rstrip("/")
            key = settings.get("custom_ai_key") or ""
        full_msgs = []
        if system_prompt.strip():
            full_msgs.append({"role": "system", "content": system_prompt.strip()})
        full_msgs.extend(messages)
        headers = {"Authorization": f"Bearer {key}"} if key else {}
        data = _http_json(
            f"{base}/chat/completions",
            method="POST",
            payload={"model": model, "messages": full_msgs},
            headers=headers,
            timeout=120,
        )
        choices = data.get("choices") or []
        if choices:
            return str((choices[0].get("message") or {}).get("content") or "")
        return ""

    if provider == "anthropic":
        key = settings.get("anthropic_api_key") or ""
        if not key:
            raise RuntimeError("Anthropic API key is not set in Settings.")
        payload: dict[str, Any] = {
            "model": model,
            "max_tokens": 4096,
            "messages": messages,
        }
        if system_prompt.strip():
            payload["system"] = system_prompt.strip()
        data = _http_json(
            "https://api.anthropic.com/v1/messages",
            method="POST",
            payload=payload,
            headers={
                "x-api-key": key,
                "anthropic-version": "2023-06-01",
            },
            timeout=120,
        )
        blocks = data.get("content") or []
        return "\n".join(str(b.get("text") or "") for b in blocks if b.get("type") == "text")

    if provider == "gemini":
        key = settings.get("gemini_api_key") or ""
        if not key:
            raise RuntimeError("Gemini API key is not set in Settings.")
        contents = [
            {
                "role": "model" if m.get("role") == "assistant" else "user",
                "parts": [{"text": m.get("content", "")}],
            }
            for m in messages
        ]
        payload = {"contents": contents}
        if system_prompt.strip():
            payload["systemInstruction"] = {"parts": [{"text": system_prompt.strip()}]}
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}"
        data = _http_json(url, method="POST", payload=payload, timeout=120)
        cands = data.get("candidates") or []
        if cands:
            parts = ((cands[0].get("content") or {}).get("parts")) or []
            return "\n".join(str(p.get("text") or "") for p in parts)
        return ""

    raise RuntimeError(f"Unsupported AI provider: {provider}")
