#!/usr/bin/env python3
"""Single-order CLI wrapper for inspecting the pure ChatGPT subscription protocol.

Examples:
    # 1) Query current subscription status
    python scripts/protocol_cli.py status --session-file ./session.txt --proxy http://user:pass@host:port

    # 2) Cancel auto-renew via first-class backend endpoint
    python scripts/protocol_cli.py cancel-renew --session-file ./session.txt --proxy http://user:pass@host:port

    # 3) Run Plus/Pro HAR checkout protocol against an existing checkout URL
    GSS_CARD='{"number":"...","exp_month":"12","exp_year":"2030","cvc":"123"}' \
    GSS_BILLING='{"name":"John Doe","email":"you@example.com","line1":"123 Main St","city":"Portland","state":"OR","postal_code":"97211","country":"US"}' \
    python scripts/protocol_cli.py pay-har \
      --session-file ./session.txt \
      --checkout-url https://chatgpt.com/checkout/openai_llc/oaics_... \
      --currency USD --proxy http://user:pass@host:port
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
for rel in ("packages/contracts/src", "packages/core/src"):
    sys.path.insert(0, str(ROOT / rel))

from gss_core.chatgpt import ChatGPTClient  # noqa: E402
from gss_core.plus_har_protocol import PlusHarProtocol  # noqa: E402


def _load_session(args: argparse.Namespace) -> str:
    if args.session:
        return args.session.strip()
    if args.session_file:
        return Path(args.session_file).expanduser().read_text(encoding="utf-8").strip()
    env = os.environ.get("GSS_SESSION", "").strip()
    if env:
        return env
    raise SystemExit("请通过 --session、--session-file 或环境变量 GSS_SESSION 提供 Session")


def _cmd_status(args: argparse.Namespace) -> int:
    client = ChatGPTClient.from_raw_session(_load_session(args), proxy=args.proxy or None)
    try:
        payload = client.subscription_payload()
    finally:
        client.close()
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def _cmd_cancel_renew(args: argparse.Namespace) -> int:
    client = ChatGPTClient.from_raw_session(_load_session(args), proxy=args.proxy or None)
    try:
        res = client.cancel_auto_renew(plan_type=args.plan or "")
    finally:
        client.close()
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


def _cmd_pay_har(args: argparse.Namespace) -> int:
    card = json.loads(os.environ.get("GSS_CARD", "{}") or "{}")
    billing = json.loads(os.environ.get("GSS_BILLING", "{}") or "{}")
    if not card.get("number"):
        raise SystemExit("请通过环境变量 GSS_CARD 提供卡片 JSON")
    if not billing.get("country"):
        raise SystemExit("请通过环境变量 GSS_BILLING 提供账单 JSON")

    engine = PlusHarProtocol(
        session=_load_session(args),
        checkout_url=args.checkout_url,
        publishable_key=args.publishable_key or "",
        card=card,
        billing=billing,
        proxy=args.proxy or None,
        currency=args.currency,
        country=billing.get("country", "US"),
        email=billing.get("email", ""),
        timeout=args.timeout,
    )
    try:
        outcome = engine.pay_from_url()
    finally:
        engine.close()
    print(
        json.dumps(
            {
                "state": outcome.state,
                "intent_status": outcome.intent_status,
                "code": outcome.code,
                "decline_code": outcome.decline_code,
                "message": outcome.message,
                "payment_method_id": outcome.payment_method_id,
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="ChatGPT 订阅纯协议 CLI")
    sub = parser.add_subparsers(dest="cmd", required=True)

    for name, fn in (("status", _cmd_status), ("cancel-renew", _cmd_cancel_renew), ("pay-har", _cmd_pay_har)):
        p = sub.add_parser(name)
        p.add_argument("--session", default="", help="原始 Session JSON / Cookie / accessToken")
        p.add_argument("--session-file", default="", help="包含 Session 的本地文件路径")
        p.add_argument("--proxy", default=os.environ.get("GSS_PROXY", ""), help="出口代理 URL")
        if name == "cancel-renew":
            p.add_argument("--plan", default="", help="可选套餐名（如 plus / pro）")
        if name == "pay-har":
            p.add_argument("--checkout-url", required=True, help="https://chatgpt.com/checkout/...")
            p.add_argument("--publishable-key", default="", help="可选 Stripe pk_live_...")
            p.add_argument("--currency", default="USD", help="结算币种，默认 USD")
            p.add_argument("--timeout", type=float, default=120.0)
        p.set_defaults(func=fn)

    args = parser.parse_args()
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
