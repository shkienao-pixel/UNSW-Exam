"""Authentication routes: register, verify OTP, login, refresh, logout, me."""

from __future__ import annotations

from typing import Any

import httpx
import jwt
from fastapi import APIRouter, Depends, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from supabase import AuthRetryableError, Client, SupabaseAuthClient

from app.core.dependencies import _bearer, get_current_user, get_db
from app.core.exceptions import AppError, AuthError
from app.core.supabase_client import get_auth_client
from app.models.auth import (
    LoginRequest,
    MessageResponse,
    RefreshRequest,
    RegisterRequest,
    RegisterResponse,
    RequestResetRequest,
    ResendOtpRequest,
    ResendOtpResponse,
    ResetPasswordRequest,
    TokenResponse,
    UserOut,
    VerifyOtpRequest,
)
from app.services import registration

router = APIRouter()


def _build_token_response(session: Any) -> TokenResponse:
    return TokenResponse(
        access_token=session.access_token,
        refresh_token=session.refresh_token,
        expires_in=session.expires_in or 3600,
    )


def _friendly_auth_error(exc: Exception, action: str) -> str:
    raw = str(exc).strip()
    s = raw.lower()

    if "invalid login credentials" in s:
        return "Invalid email or password."
    if "email not confirmed" in s or "email not verified" in s:
        return "Email not verified. Please complete email verification first."
    if "already confirmed" in s or "already verified" in s:
        return "This email is already verified. Please log in."
    if "user already registered" in s or "already been registered" in s:
        return "This email is already registered. Please complete email verification or log in."
    if "invite" in s and "invalid" in s:
        return "Invalid invite code."
    if "invite" in s and "expired" in s:
        return "Invite code expired."
    if "invite" in s and ("used" in s or "max uses" in s):
        return "Invite code has already been used."
    if "password" in s and ("least" in s or "short" in s):
        return "Password must be at least 8 characters."
    if "otp" in s or "token" in s:
        return "Invalid or expired verification code."

    return f"{action} failed."


@router.post("/register", response_model=RegisterResponse, status_code=201)
def register(
    body: RegisterRequest,
    supabase: Client = Depends(get_db),
    auth: SupabaseAuthClient = Depends(get_auth_client),
) -> RegisterResponse:
    """Start registration: validate invite (do NOT consume yet) and send OTP.

    Invite is consumed only after /auth/verify-otp succeeds.
    """
    invite = registration.validate_invite(supabase, body.invite_code)

    try:
        response = auth.sign_up({"email": body.email, "password": body.password})
    except Exception as exc:
        msg = str(exc).lower()
        if "user already registered" in msg or "already been registered" in msg:
            # Unverified account already exists — resend OTP so user can complete registration.
            try:
                auth.resend({"type": "signup", "email": body.email})
            except Exception as resend_exc:
                resend_msg = str(resend_exc).lower()
                if "already confirmed" in resend_msg or "already verified" in resend_msg:
                    raise AuthError(
                        "This email is already registered and verified. Please log in."
                    ) from resend_exc
                raise AuthError(_friendly_auth_error(resend_exc, "Resend")) from resend_exc
            return RegisterResponse(status="otp_sent", email=body.email)
        raise AuthError(_friendly_auth_error(exc, "Registration")) from exc

    if response.user and response.user.id:
        registration.bind(supabase, str(response.user.id), body.email, str(invite["id"]))
    # Registration always requires OTP — never return tokens here.
    return RegisterResponse(status="otp_sent", email=body.email)


@router.post("/verify-otp", response_model=TokenResponse)
def verify_otp(
    body: VerifyOtpRequest,
    supabase: Client = Depends(get_db),
    auth: SupabaseAuthClient = Depends(get_auth_client),
) -> TokenResponse:
    """Verify signup OTP, consume invite code, and finalize registration."""
    try:
        resp = auth.verify_otp(
            {
                "email": body.email,
                "token": body.token,
                "type": "signup",
            }
        )
    except Exception as exc:
        raise AuthError(_friendly_auth_error(exc, "OTP verification")) from exc

    if resp.session is None:
        raise AuthError("Invalid or expired verification code.")

    registration.activate(supabase, str(resp.session.user.id))
    return _build_token_response(resp.session)


@router.post("/resend-otp", response_model=ResendOtpResponse)
def resend_signup_otp(
    body: ResendOtpRequest,
    auth: SupabaseAuthClient = Depends(get_auth_client),
) -> ResendOtpResponse:
    """Resend signup verification code to an email."""
    try:
        auth.resend({"type": "signup", "email": body.email})
    except Exception as exc:
        raise AuthError(_friendly_auth_error(exc, "Resend verification code")) from exc
    return ResendOtpResponse(ok=True)


@router.post("/guest-token", response_model=TokenResponse)
def guest_token(
    request: Request, auth: SupabaseAuthClient = Depends(get_auth_client)
) -> TokenResponse:
    """返回游客账号的 JWT，无需传入凭证（凭证仅在服务端保存）。

    前端应调此接口而非把 NEXT_PUBLIC_GUEST_* 暴露在客户端包里。
    """
    cfg = request.app.state.settings
    if not cfg.guest_email or not cfg.guest_password:
        raise AuthError("Guest login is not configured on this server.")
    try:
        resp = auth.sign_in_with_password(
            {"email": cfg.guest_email, "password": cfg.guest_password}
        )
    except Exception as exc:
        raise AuthError("Guest login failed.") from exc
    if resp.session is None:
        raise AuthError("Guest login failed.")
    return _build_token_response(resp.session)


@router.post("/login", response_model=TokenResponse)
def login(
    body: LoginRequest,
    request: Request,
    auth: SupabaseAuthClient = Depends(get_auth_client),
    db: Client = Depends(get_db),
) -> TokenResponse:
    """Authenticate with email + password and return JWT tokens."""
    try:
        resp = auth.sign_in_with_password({"email": body.email, "password": body.password})
    except Exception as exc:
        raise AuthError(_friendly_auth_error(exc, "Login")) from exc

    if resp.session is None:
        raise AuthError("Login failed. Please check email and password.")
    if not registration.is_preview(str(resp.session.user.email or ""), request.app.state.settings):
        registration.activate(db, str(resp.session.user.id), body.invite_code)
    return _build_token_response(resp.session)


@router.post("/refresh", response_model=TokenResponse)
def refresh(
    body: RefreshRequest,
    request: Request,
    auth: SupabaseAuthClient = Depends(get_auth_client),
    db: Client = Depends(get_db),
) -> TokenResponse:
    """Exchange a refresh token for a new access token."""
    try:
        resp = auth.refresh_session(body.refresh_token)
    except (AuthRetryableError, httpx.TransportError, TimeoutError, ConnectionError) as exc:
        raise AppError("Session service temporarily unavailable.", 503) from exc
    except Exception as exc:
        raise AuthError("Token refresh failed.") from exc

    if resp.session is None:
        raise AuthError("Token refresh failed.")
    if not registration.is_preview(str(resp.session.user.email or ""), request.app.state.settings):
        registration.activate(db, str(resp.session.user.id))
    return _build_token_response(resp.session)


@router.post("/request-reset", response_model=MessageResponse)
def request_reset(body: RequestResetRequest, request: Request) -> MessageResponse:
    """Send a password reset email. Always returns success to prevent email enumeration."""
    cfg = request.app.state.settings
    headers = {
        "apikey": cfg.supabase_anon_key,
        "Authorization": f"Bearer {cfg.supabase_anon_key}",
        "Content-Type": "application/json",
    }
    try:
        httpx.post(
            f"{cfg.supabase_url}/auth/v1/recover",
            headers=headers,
            json={"email": body.email},
            params={"redirect_to": cfg.frontend_url.rstrip("/") + "/reset-password"},
            timeout=10,
        )
    except Exception:
        pass  # Silently ignore to prevent email enumeration
    return MessageResponse(message="If this email is registered, a reset link has been sent.")


def _is_recovery_token(token: str) -> bool:
    """Reject non-recovery sessions early. Only Auth can validate the token or change a user."""
    try:
        payload = jwt.decode(token, options={"verify_signature": False})
    except jwt.PyJWTError:
        return False
    methods = payload.get("amr")
    return isinstance(methods, list) and any(
        isinstance(item, dict) and item.get("method") == "recovery" for item in methods
    )


@router.post("/reset-password", response_model=MessageResponse)
def reset_password(body: ResetPasswordRequest, request: Request) -> MessageResponse:
    """Update the current user through the Auth recovery session."""
    invalid = "Reset link is invalid or expired. Please request a new one."
    if not _is_recovery_token(body.access_token):
        raise AuthError(invalid)
    cfg = request.app.state.settings
    try:
        response = httpx.put(
            f"{cfg.supabase_url}/auth/v1/user",
            headers={
                "apikey": cfg.supabase_anon_key,
                "Authorization": f"Bearer {body.access_token}",
            },
            json={"password": body.new_password},
            timeout=10,
        )
    except httpx.HTTPError as exc:
        raise AppError("RESET_UNCONFIRMED", 503) from exc
    if response.status_code in (401, 403):
        raise AuthError(invalid)
    if response.status_code == 429:
        raise AppError("Too many requests", 429)
    if response.status_code in (400, 422):
        raise AppError("PASSWORD_REJECTED", 422)
    if response.status_code != 200:
        raise AppError("RESET_UNCONFIRMED", 503)
    try:
        user_id = response.json().get("id")
    except (ValueError, AttributeError) as exc:
        raise AppError("RESET_UNCONFIRMED", 503) from exc
    if not user_id:
        raise AppError("RESET_UNCONFIRMED", 503)
    request.app.state.sessions.forget_user(str(user_id))
    return MessageResponse(message="Password reset successfully. You can now log in.")


@router.post("/logout", status_code=204, response_class=Response)
def logout(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> Response:
    """End one shared guest session. Keep account-wide sign-out for student accounts."""
    shared = current_user.get("is_guest") is True
    scope = "local" if shared else "global"
    if credentials:
        cfg = request.app.state.settings
        try:
            httpx.post(
                f"{cfg.supabase_url}/auth/v1/logout?scope={scope}",
                headers={
                    "apikey": cfg.supabase_anon_key,
                    "Authorization": f"Bearer {credentials.credentials}",
                },
                timeout=5.0,
            )
        except Exception:
            pass  # best-effort — client-side token clear proceeds regardless
    if shared and credentials:
        request.app.state.sessions.forget_token(credentials.credentials)
    else:
        request.app.state.sessions.forget_user(current_user["id"])
    return Response(status_code=204)


@router.get("/me", response_model=UserOut)
def me(current_user: dict[str, Any] = Depends(get_current_user)) -> UserOut:
    """Return current authenticated user."""
    return UserOut(
        id=current_user["id"],
        email=current_user["email"],
        is_guest=bool(current_user.get("is_guest")),
    )
