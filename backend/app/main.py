"""Production entry point for uvicorn and isolated ASGI application factory."""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api import api_router
from app.core.admin_access import AdminAccess
from app.core.config import Settings, get_settings
from app.core.exceptions import InsufficientCreditsError
from app.core.runtime import lifespan
from app.core.sessions import SessionCache


async def invalid_request_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    """Retain field locations without echoing submitted secrets or form data."""
    return JSONResponse(
        status_code=422,
        content={
            "detail": [
                {k: error[k] for k in ("loc", "type", "msg") if k in error}
                for error in exc.errors()
            ]
        },
    )


async def insufficient_credits_handler(
    request: Request, exc: InsufficientCreditsError
) -> JSONResponse:
    return JSONResponse(
        status_code=402,
        content={"detail": exc.detail, "balance": exc.balance, "required": exc.required},
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or get_settings()
    instance = FastAPI(
        title="UNSW Exam Master API",
        version="1.0.0",
        description="Backend API for UNSW Exam Master — multi-user AI exam prep platform",
        lifespan=lifespan,
    )
    instance.state.settings = cfg
    instance.state.sessions = SessionCache()
    instance.state.admin_access = AdminAccess(cfg.admin_secrets_set)
    instance.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origins_list,
        allow_origin_regex=r"http://localhost:\d+" if cfg.app_env == "development" else None,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    instance.add_exception_handler(RequestValidationError, invalid_request_handler)
    instance.add_exception_handler(InsufficientCreditsError, insufficient_credits_handler)
    instance.include_router(api_router())
    return instance


app = create_app()
