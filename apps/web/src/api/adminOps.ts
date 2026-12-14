import { requestJson } from "./http";
import type { ReconcilerStatus } from "./ledger";
import type { QueueStats } from "./quickPay";

export type HealthSnapshot = {
  status: string;
  version: string;
  promo_enabled: boolean;
  fake_adapters: boolean;
  missing_upstreams: string[];
  proxy_sid_pinned: boolean;
  queue: QueueStats;
  reconciler: ReconcilerStatus;
};

export type CancelAutoRenewResult = {
  canceled: boolean;
  already_canceled?: boolean;
  message?: string;
  plan?: string;
};

export async function getHealth(signal?: AbortSignal): Promise<HealthSnapshot> {
  return requestJson<HealthSnapshot>("/api/health", {
    cache: "no-store",
    signal,
    timeoutMs: 12_000,
  });
}

export async function cancelAccountAutoRenew(input: {
  session: string;
  plan?: string;
  accountId?: string;
}): Promise<CancelAutoRenewResult> {
  return requestJson<CancelAutoRenewResult>("/api/account/cancel-auto-renew", {
    method: "POST",
    body: {
      session: input.session,
      plan: input.plan ?? "",
      accountId: input.accountId ?? "",
    },
    timeoutMs: 45_000,
    includeErrorCode: true,
    fallbackError: "关闭自动续费失败",
  });
}
