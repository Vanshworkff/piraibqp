"""Fetch pages through Cloudflare, using a local FlareSolverr service for clearance.

FlareSolverr is an optional, local-only helper. It solves the challenge in a real
browser and returns the `cf_clearance` cookie plus the browser's User-Agent. We
replay those over `curl_cffi`, which uses Chrome's TLS fingerprint, so ordinary
HTTP downloads work afterwards. Nothing is sent anywhere except the site being
fetched.

The tool works without this service for hosts that do not challenge, and for
local folders. If a challenge is hit and the service is not running, a clear
setup message is raised instead of silently failing.

Setup:
    docker run -d --name flaresolverr -p 127.0.0.1:8191:8191 \
        ghcr.io/flaresolverr/flaresolverr:latest

Optional environment:
    QPBANK_SOLVER_URL       default http://127.0.0.1:8191
    QPBANK_SOLVER_TIMEOUT   milliseconds passed to FlareSolverr (default 90000)
    QPBANK_SOLVER=none      disable solving; unprotected hosts still work
"""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any

DEFAULT_SOLVER_URL = "http://127.0.0.1:8191"
DEFAULT_UA = "qpbank/0.2 (personal tool)"
CHALLENGE_MARKERS = (
    "Just a moment",
    "challenge-platform",
    "cf_chl_opt",
    "Attention Required",
)


class FetchError(RuntimeError):
    """A page or file could not be fetched."""


class SolverUnavailable(FetchError):
    """A challenge was hit but FlareSolverr is not reachable."""


class ChallengeNotSolved(FetchError):
    """FlareSolverr answered but did not produce a clear page."""


@dataclass
class Solution:
    url: str
    status: int
    html: str
    cookies: dict[str, str]
    user_agent: str | None
    message: str = ""


@dataclass
class Page:
    url: str
    status: int
    html: str


@dataclass
class HttpResult:
    status: int
    headers: dict[str, str]
    body: bytes
    text: str


def _solver_url() -> str:
    return os.getenv("QPBANK_SOLVER_URL", DEFAULT_SOLVER_URL).rstrip("/")


def _solver_disabled() -> bool:
    value = os.getenv("QPBANK_SOLVER", "").strip().lower()
    return value in {"none", "off", "0", "false", "no"}


def _max_timeout_ms() -> int:
    try:
        return max(1000, int(os.getenv("QPBANK_SOLVER_TIMEOUT", "90000")))
    except ValueError:
        return 90000


def _setup_hint() -> str:
    return (
        "Cloudflare challenge encountered but no solver is running.\n"
        "Start FlareSolverr once (Docker required):\n"
        "  docker run -d --name flaresolverr -p 127.0.0.1:8191:8191 \\\n"
        "    ghcr.io/flaresolverr/flaresolverr:latest\n"
        "Then retry. Set QPBANK_SOLVER=none to disable challenge solving."
    )


def health() -> bool:
    """True if a FlareSolverr API answers locally."""
    if _solver_disabled():
        return False
    try:
        with urllib.request.urlopen(f"{_solver_url()}/health", timeout=4) as r:
            return r.status == 200
    except Exception:
        return False


def _post(payload: dict[str, Any]) -> dict[str, Any]:
    if _solver_disabled():
        raise SolverUnavailable(_setup_hint())
    timeout_s = _max_timeout_ms() / 1000 + 20
    request = urllib.request.Request(
        f"{_solver_url()}/v1",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout_s) as r:
            data = json.loads(r.read().decode("utf-8", "replace"))
    except (urllib.error.URLError, OSError, ValueError) as exc:
        raise SolverUnavailable(_setup_hint()) from exc
    if not isinstance(data, dict):
        raise ChallengeNotSolved(f"Unexpected FlareSolverr response: {data!r}")
    if data.get("status") != "ok":
        message = data.get("message") or data.get("status") or "unknown error"
        raise ChallengeNotSolved(f"FlareSolverr: {message}")
    return data


def solve(url: str) -> Solution:
    """Ask FlareSolverr to load `url` and return cookies, UA and rendered HTML."""
    data = _post(
        {
            "cmd": "request.get",
            "url": url,
            "maxTimeout": _max_timeout_ms(),
        }
    )
    solution = data.get("solution") or {}
    cookies: dict[str, str] = {}
    for item in solution.get("cookies") or []:
        if not isinstance(item, dict):
            continue
        name = item.get("name")
        value = item.get("value")
        if name and value is not None:
            cookies[str(name)] = str(value)
    try:
        status = int(solution.get("status") or 0)
    except (TypeError, ValueError):
        status = 0
    return Solution(
        url=solution.get("url") or url,
        status=status,
        html=solution.get("response") or "",
        cookies=cookies,
        user_agent=solution.get("userAgent"),
        message=data.get("message") or "",
    )


def _curl_cffi():
    try:
        from curl_cffi import requests as curl_requests  # type: ignore

        return curl_requests
    except Exception:
        return None


def _headers(user_agent: str | None) -> dict[str, str]:
    return {
        "User-Agent": user_agent or DEFAULT_UA,
        "Accept-Language": "en-US,en;q=0.9",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,"
        "application/pdf;q=0.8,*/*;q=0.7",
    }


def _decode(body: bytes, content_type: str) -> str:
    charset = "utf-8"
    for part in content_type.split(";")[1:]:
        key, _, value = part.strip().partition("=")
        if key.lower() == "charset":
            charset = value.strip("\"'") or charset
            break
    try:
        return body.decode(charset, "replace")
    except LookupError:
        return body.decode("utf-8", "replace")


def _urllib_get(url: str, cookies: dict[str, str], user_agent: str | None) -> HttpResult:
    """Fallback when curl_cffi is not installed."""
    request = urllib.request.Request(url, headers=_headers(user_agent))
    if cookies:
        request.add_header(
            "Cookie", "; ".join(f"{name}={value}" for name, value in cookies.items())
        )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            body = response.read()
            headers = {str(k).lower(): str(v) for k, v in response.headers.items()}
            status = response.status
    except urllib.error.HTTPError as error:
        body = error.read()
        headers = {str(k).lower(): str(v) for k, v in (error.headers or {}).items()}
        status = error.code
    content_type = headers.get("content-type", "")
    return HttpResult(status, headers, body, _decode(body, content_type))


def _is_challenge(result: HttpResult) -> bool:
    head = result.text[:20000]
    if result.status in (200, 403, 503) and any(marker in head for marker in CHALLENGE_MARKERS):
        return True
    if result.status not in (403, 503):
        return False
    if result.headers.get("cf-mitigated", "").lower() == "challenge":
        return True
    return "cloudflare" in result.headers.get("server", "").lower()


def _origin(url: str) -> str:
    parts = urllib.parse.urlsplit(url)
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, "/", "", ""))


def _host(url: str) -> str:
    return urllib.parse.urlsplit(url).netloc.lower()


class Fetcher:
    """Requests a host directly, solving its challenge once when needed.

    The clearance is cached per host for the lifetime of the object, so a
    listing + several PDF downloads only solve the challenge once. Pass the same
    Fetcher to `list_subject` and `fetch_docs` to share it.
    """

    def __init__(self, use_solver: bool | None = None) -> None:
        self._use_solver = (not _solver_disabled()) if use_solver is None else use_solver
        self._clearance: dict[str, tuple[dict[str, str], str | None]] = {}
        self._last_solution: Solution | None = None
        self._curl = _curl_cffi()
        self._session = None
        self._session_ua: str | None = None

    def __enter__(self) -> "Fetcher":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def close(self) -> None:
        if self._session is not None:
            try:
                self._session.close()
            finally:
                self._session = None

    @property
    def cookies(self) -> dict[str, str]:
        if self._last_solution is None:
            return {}
        return dict(self._last_solution.cookies)

    @property
    def user_agent(self) -> str | None:
        return self._last_solution.user_agent if self._last_solution else None

    def _clearance_for(self, url: str) -> tuple[dict[str, str], str | None]:
        return self._clearance.get(_host(url), ({}, None))

    def _session_for(self, user_agent: str | None):
        """One curl_cffi session per Fetcher: reuses TLS sessions like a browser."""
        if self._curl is None:
            return None
        if self._session is None:
            self._session = self._curl.Session(impersonate="chrome")
            self._session.headers.update(_headers(user_agent))
            self._session_ua = user_agent
        elif user_agent and user_agent != self._session_ua:
            self._session.headers.update(_headers(user_agent))
            self._session_ua = user_agent
        return self._session

    def _request(self, url: str, cookies: dict[str, str],
                 user_agent: str | None) -> HttpResult:
        session = self._session_for(user_agent)
        if session is None:
            return _urllib_get(url, cookies, user_agent)
        if cookies:
            session.cookies.update(cookies)
        response = session.get(url, timeout=60, allow_redirects=True)
        headers = {str(k).lower(): str(v) for k, v in response.headers.items()}
        return HttpResult(response.status_code, headers, response.content, response.text)

    def _request_retry(self, url: str, cookies: dict[str, str], user_agent: str | None,
                       attempts: int = 2) -> HttpResult:
        last: Exception | None = None
        for attempt in range(attempts):
            try:
                return self._request(url, cookies, user_agent)
            except Exception as exc:   # transient TLS resets are common on challenged hosts
                last = exc
                if attempt + 1 < attempts:
                    time.sleep(0.4)
        assert last is not None
        raise last

    def _adopt(self, solution: Solution, host: str) -> None:
        self._clearance[host] = (solution.cookies, solution.user_agent)
        self._last_solution = solution
        if self._session is not None:
            if solution.cookies:
                self._session.cookies.update(solution.cookies)
            if solution.user_agent:
                self._session.headers.update(_headers(solution.user_agent))
                self._session_ua = solution.user_agent

    def solve(self, url: str) -> Solution:
        if not self._use_solver:
            raise SolverUnavailable(_setup_hint())
        solution = solve(_origin(url))
        if not solution.cookies:
            raise ChallengeNotSolved(
                f"FlareSolverr returned no cookies for {url}; check its logs."
            )
        self._adopt(solution, _host(url))
        return solution

    def get(self, url: str) -> Page:
        """GET a page, solving a Cloudflare challenge if one is returned."""
        host = _host(url)
        cookies, user_agent = self._clearance_for(url)
        try:
            result = self._request_retry(url, cookies, user_agent)
        except Exception as exc:
            if host in self._clearance:
                raise FetchError(f"Failed to fetch {url}: {exc}") from exc
            solution = self.solve(url)
            return Page(solution.url, solution.status, solution.html)

        if not _is_challenge(result):
            return Page(url, result.status, result.text)

        solution = self.solve(url)
        cookies, user_agent = self._clearance[host]
        result = self._request_retry(url, cookies, user_agent)
        if not _is_challenge(result):
            return Page(url, result.status, result.text)

        # Some sites need a JS-rendered page; use the solver's final DOM.
        solution = solve(url)
        self._adopt(solution, host)
        if _is_challenge(
            HttpResult(solution.status, {}, solution.html.encode("utf-8", "replace"), solution.html)
        ):
            raise ChallengeNotSolved(f"Cloudflare challenge was not solved for {url}")
        return Page(solution.url, solution.status, solution.html)

    def download(self, url: str) -> bytes:
        """Download a file, solving a Cloudflare challenge if needed."""
        host = _host(url)
        cookies, user_agent = self._clearance_for(url)
        try:
            result = self._request_retry(url, cookies, user_agent)
        except Exception as exc:
            if host in self._clearance:
                raise FetchError(f"Failed to download {url}: {exc}") from exc
            self.solve(url)
            cookies, user_agent = self._clearance[host]
            result = self._request_retry(url, cookies, user_agent)

        if result.status == 200 and result.body.startswith(b"%PDF"):
            return result.body

        if _is_challenge(result) or result.status == 403:
            self.solve(url)
            cookies, user_agent = self._clearance[host]
            result = self._request_retry(url, cookies, user_agent)
            if result.status == 200 and result.body.startswith(b"%PDF"):
                return result.body

        content_type = result.headers.get("content-type", "unknown")
        hint = ""
        if self._curl is None:
            hint = " Install curl_cffi (pip install -e '.[fetch]') to replay the clearance."
        raise FetchError(
            f"{url}: expected a PDF, got HTTP {result.status} ({content_type}).{hint}"
        )
