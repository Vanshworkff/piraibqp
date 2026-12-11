"""Thin HTTP clients for NVIDIA NIM (OpenAI-compatible) and Google Gemini.

A request is (system_prompt, parts) where each part is one of
    ("text",  str)
    ("image", bytes, mime)
    ("pdf",   bytes, "application/pdf")
"""
import base64
import time

import requests

from .config import ProviderConfig

MAX_INLINE_PDF_BYTES = 18 * 1024 * 1024


class ProviderError(RuntimeError):
    pass


class TruncatedError(ProviderError):
    """The model hit its output-token limit before finishing."""


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def _post(url, headers, payload, timeout=900, retries=4):
    for attempt in range(retries + 1):
        try:
            r = requests.post(url, headers=headers, json=payload, timeout=timeout)
        except requests.RequestException as exc:
            if attempt == retries:
                raise ProviderError(f"Network error: {exc}") from exc
            time.sleep(3 * 2**attempt)
            continue
        if r.status_code in (429, 500, 502, 503, 504) and attempt < retries:
            try:
                wait = float(r.headers.get("retry-after", ""))
            except ValueError:
                wait = 3 * 2**attempt
            time.sleep(min(wait, 60))
            continue
        if r.status_code >= 400:
            raise ProviderError(f"HTTP {r.status_code} from {url.split('?')[0]}: {r.text[:800]}")
        return r.json()
    raise ProviderError("unreachable")


class NimProvider:
    name = "nim"
    native_pdf = False  # NIM vision models take images, so pages are rendered first

    def __init__(self, cfg: ProviderConfig):
        self.cfg = cfg

    def generate(self, system: str, parts: list) -> str:
        content = []
        for part in parts:
            if part[0] == "text":
                content.append({"type": "text", "text": part[1]})
            elif part[0] == "image":
                url = f"data:{part[2]};base64,{_b64(part[1])}"
                content.append({"type": "image_url", "image_url": {"url": url}})
            else:
                raise ProviderError("NIM provider cannot accept raw PDFs; render pages to images.")
        if self.cfg.system_as_user:
            content.insert(0, {"type": "text", "text": system})
            messages = [{"role": "user", "content": content}]
        else:
            messages = [
                {"role": "system", "content": system},
                {"role": "user", "content": content},
            ]
        payload = {
            "model": self.cfg.model,
            "messages": messages,
            "max_tokens": self.cfg.max_tokens,
            "temperature": 0.2,
            "stream": False,
        }
        data = _post(
            f"{self.cfg.base_url}/chat/completions",
            {"Authorization": f"Bearer {self.cfg.api_key}", "Accept": "application/json"},
            payload,
        )
        try:
            choice = data["choices"][0]
            text = choice["message"].get("content") or ""
        except (KeyError, IndexError) as exc:
            raise ProviderError(f"Unexpected NIM response: {str(data)[:500]}") from exc
        if choice.get("finish_reason") == "length":
            raise TruncatedError("NIM output hit max_tokens")
        return text


class GoogleProvider:
    name = "google"
    native_pdf = True

    def __init__(self, cfg: ProviderConfig):
        self.cfg = cfg

    def generate(self, system: str, parts: list) -> str:
        gparts = []
        for part in parts:
            if part[0] == "text":
                gparts.append({"text": part[1]})
            else:
                if part[0] == "pdf" and len(part[1]) > MAX_INLINE_PDF_BYTES:
                    raise ProviderError(
                        "PDF is larger than the ~20 MB inline limit. Use --chunk-size to send pages as images."
                    )
                gparts.append({"inline_data": {"mime_type": part[2], "data": _b64(part[1])}})
        payload = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": gparts}],
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": self.cfg.max_tokens},
        }
        data = _post(
            f"{self.cfg.base_url}/models/{self.cfg.model}:generateContent",
            {"x-goog-api-key": self.cfg.api_key, "Content-Type": "application/json"},
            payload,
        )
        cands = data.get("candidates") or []
        if not cands:
            raise ProviderError(f"Gemini returned no candidates: {data.get('promptFeedback') or data}")
        cand = cands[0]
        text = "".join(
            p.get("text", "")
            for p in (cand.get("content") or {}).get("parts", [])
            if not p.get("thought")
        )
        if cand.get("finishReason") == "MAX_TOKENS":
            raise TruncatedError("Gemini output hit maxOutputTokens")
        return text


def make_provider(cfg: ProviderConfig):
    return NimProvider(cfg) if cfg.provider == "nim" else GoogleProvider(cfg)
