from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    supabase_url: str = ""
    supabase_anon_key: str = ""            # publishable key; user JWT is forwarded so RLS always applies
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.0-flash"
    cors_origins: str = "http://localhost:5173"
    ai_rate_limit_per_hour: int = 20
    solver_seconds: float = 8.0

settings = Settings()
