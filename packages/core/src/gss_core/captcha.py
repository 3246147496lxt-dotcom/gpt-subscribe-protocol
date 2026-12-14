"""Read-only detection for Stripe's intent_confirmation_challenge.

Pure-protocol mode never invokes third-party CAPTCHA solving services:
when Stripe requests ``intent_confirmation_challenge``, the attempt ends
cleanly with ``challenge_required``.
"""
from __future__ import annotations

from typing import Any, Dict, Optional

_CHALLENGE_TYPE = "intent_confirmation_challenge"


def challenge_from_intent(intent: Dict[str, Any]) -> Optional[Dict[str, str]]:
    """Extract site_key / rqdata / verification_url from a PaymentIntent next_action."""
    if not isinstance(intent, dict):
        return None
    next_action = intent.get("next_action")
    next_action = next_action if isinstance(next_action, dict) else {}
    sdk = next_action.get("use_stripe_sdk")
    sdk = sdk if isinstance(sdk, dict) else {}
    if str(sdk.get("type") or "") != _CHALLENGE_TYPE:
        return None
    stripe_js = sdk.get("stripe_js")
    stripe_js = stripe_js if isinstance(stripe_js, dict) else {}
    site_key = str(stripe_js.get("site_key") or "")
    if not site_key:
        return None
    return {
        "site_key": site_key,
        "rqdata": str(stripe_js.get("rqdata") or ""),
        "verification_url": str(stripe_js.get("verification_url") or ""),
    }
