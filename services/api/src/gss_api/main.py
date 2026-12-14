"""FastAPI 协议服务入口（默认只监听 127.0.0.1 回环地址）。"""

from __future__ import annotations

from contextlib import asynccontextmanager
import logging
import os
from urllib.parse import unquote, urlsplit

from fastapi import FastAPI, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from gss_core import install_logging_filter
from gss_core.config import load_settings, missing_upstreams, use_fake_adapters
from gss_core.proxies import GatewayStore, configured_proxy

from .persistence import init_db
from .store import store
from .routers import (
    account,
    events,
    fixed_billing as fixed_billing_router,
    locks,
    orders,
    promo,
    protocol_cards,
    proxies,
    quick_pay,
    runtime_flags as runtime_flags_router,
    saved_cards,
    system as system_router,
)

__version__ = "0.2.0-oss"


def _ensure_info_logging() -> None:
    gss = logging.getLogger("gss")
    gss.setLevel(logging.INFO)
    if not gss.handlers:
        handler = logging.StreamHandler()
        handler.setLevel(logging.INFO)
        handler.setFormatter(logging.Formatter("%(levelname)s %(name)s: %(message)s"))
        gss.addHandler(handler)
    gss.propagate = False


def _env_on(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in {"1", "true", "yes", "on"}


def _check_pinned_proxy_sid() -> bool:
    """Warn when order traffic is not pinned to one proxy SID."""
    sid = os.environ.get("GSS_PROXY_SID", "").strip()
    if not sid:
        logging.getLogger("gss").warning(
            "GSS_PROXY_SID is not set; checkout_proxy_for may generate a random SID"
        )
        if _env_on("GSS_REQUIRE_PINNED_PROXY"):
            raise RuntimeError("GSS_PROXY_SID is required for pinned order traffic")
        return False
    proxy = configured_proxy("checkout") or ""
    username = unquote(urlsplit(proxy).username or "") if proxy else ""
    if proxy and f"sid-{sid}" not in username:
        logging.getLogger("gss").warning(
            "GSS_PROXY_SID does not match the configured checkout proxy SID"
        )
    return True


def create_app() -> FastAPI:
    install_logging_filter()
    _ensure_info_logging()
    install_logging_filter(logging.getLogger("gss"))
    settings = load_settings()
    proxy_sid_pinned = _check_pinned_proxy_sid()
    db = init_db()
    store.attach_db(db)
    from .locks import recover_incomplete_jobs
    from .services import order_flow, reconciler
    recover_incomplete_jobs()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        order_flow.reset_shutdown()
        reconciler.start()
        try:
            yield
        finally:
            await reconciler.stop()
            await order_flow.drain_quick_pay(keep_draining=False)

    app = FastAPI(
        title="gpt-subscribe-protocol API",
        version=__version__,
        description="开源 ChatGPT 订阅纯协议客户端与本地调试工作台 API。",
        lifespan=lifespan,
    )

    @app.exception_handler(RequestValidationError)
    async def _private_order_input(request: Request, exc: RequestValidationError):
        # Malformed financial inputs may contain card or session details; never echo them back.
        path = request.url.path.rstrip("/")
        private_create = (
            path == "/api/orders"
            or path.startswith("/api/orders/")
            or path in {
                "/api/payments/quick-pay",
                "/api/payments/preflight",
                "/api/payments/preflight/batch",
                "/api/account/subscription-detail",
                "/api/account/stripe-portal",
                "/api/account/cancel-auto-renew",
                "/api/promo/eligibility",
            }
        )
        if request.method == "POST" and private_create:
            return JSONResponse(
                status_code=422,
                content={"detail": {"code": "INVALID_ORDER_INPUT", "message": "订单请求字段无效，未提交。"}},
            )
        return await request_validation_exception_handler(request, exc)

    app.include_router(orders.router)
    app.include_router(quick_pay.router)
    app.include_router(locks.router)
    app.include_router(saved_cards.router)
    app.include_router(protocol_cards.router)
    app.include_router(promo.router)
    app.include_router(events.router)
    app.state.gateway_store = GatewayStore()
    app.include_router(account.router)
    app.include_router(proxies.router)
    app.include_router(fixed_billing_router.router)
    app.include_router(runtime_flags_router.router)
    app.include_router(system_router.router)

    @app.get("/api/health", tags=["health"])
    async def health() -> dict:
        return {
            "status": "ok",
            "version": __version__,
            "promo_enabled": settings.enable_promo_mode,
            "fake_adapters": use_fake_adapters(),
            "missing_upstreams": missing_upstreams(settings),
            "proxy_sid_pinned": proxy_sid_pinned,
            "queue": order_flow.queue_stats(),
            "reconciler": reconciler.status(),
        }

    return app


app = create_app()
