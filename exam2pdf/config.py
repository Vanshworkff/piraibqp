"""Provider settings, read from environment variables / a .env file."""
import os
from dataclasses import dataclass

from dotenv import find_dotenv, load_dotenv

PROVIDERS = ("nim", "google")


class ConfigError(RuntimeError):
    pass


@dataclass
class ProviderConfig:
    provider: str
    api_key: str
    model: str
    base_url: str
    max_tokens: int
    system_as_user: bool = False


def default_provider() -> str:
    load_dotenv(find_dotenv(usecwd=True))
    return os.getenv("DEFAULT_PROVIDER", "nim").strip().lower() or "nim"


def load_config(provider: str) -> ProviderConfig:
    load_dotenv(find_dotenv(usecwd=True))
    if provider == "nim":
        prefix = "NVIDIA"
        base = os.getenv("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1")
        max_tokens = int(os.getenv("NVIDIA_MAX_TOKENS", "16384"))
    elif provider == "google":
        prefix = "GOOGLE"
        base = "https://generativelanguage.googleapis.com/v1beta"
        max_tokens = int(os.getenv("GOOGLE_MAX_TOKENS", "32768"))
    else:
        raise ConfigError(f"Unknown provider '{provider}'. Choose from: {', '.join(PROVIDERS)}")

    key = os.getenv(f"{prefix}_API_KEY", "").strip()
    model = os.getenv(f"{prefix}_MODEL", "").strip()
    if not key:
        raise ConfigError(f"{prefix}_API_KEY is not set (add it to your .env file).")
    if not model:
        raise ConfigError(f"{prefix}_MODEL is not set (add the model code to your .env file).")
    return ProviderConfig(
        provider=provider,
        api_key=key,
        model=model,
        base_url=base.rstrip("/"),
        max_tokens=max_tokens,
        system_as_user=os.getenv("NVIDIA_SYSTEM_AS_USER", "0") == "1" and provider == "nim",
    )
