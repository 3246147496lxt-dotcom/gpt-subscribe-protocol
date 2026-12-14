import {
  ActionIcon,
  AppShell,
  Badge,
  Burger,
  Center,
  Divider,
  Group,
  Loader,
  Modal,
  NavLink,
  ScrollArea,
  Stack,
  Text,
  Tooltip,
  useComputedColorScheme,
  useMantineColorScheme,
} from "@mantine/core";
import {
  IconActivity,
  IconAdjustments,
  IconBolt,
  IconCode,
  IconHelpCircle,
  IconLockOpen,
  IconMapPin,
  IconMoon,
  IconNetwork,
  IconSun,
  IconUserCircle,
} from "@tabler/icons-react";
import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";

import { getHealth, type HealthSnapshot } from "./api/adminOps";
import type { Order } from "./api/client";
import { recordOrder } from "./api/history";
import { getPaymentLocks } from "./api/ledger";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { QuickPay } from "./pages/QuickPay";

const OrderNew = lazy(() =>
  import("./pages/OrderNew").then((m) => ({ default: m.OrderNew })),
);
const AccountInspectorPanel = lazy(() =>
  import("./components/AccountDetailModal").then((m) => ({ default: m.AccountInspectorPanel })),
);
const LocksPanel = lazy(() =>
  import("./components/LocksPanel").then((m) => ({ default: m.LocksPanel })),
);
const ProxySettings = lazy(() =>
  import("./components/ProxySettings").then((m) => ({ default: m.ProxySettings })),
);
const FixedBillingSettings = lazy(() =>
  import("./components/FixedBillingSettings").then((m) => ({ default: m.FixedBillingSettings })),
);
const RuntimeFlagsPanel = lazy(() =>
  import("./components/RuntimeFlagsPanel").then((m) => ({ default: m.RuntimeFlagsPanel })),
);
const SystemDiagnosticsPanel = lazy(() =>
  import("./components/SystemDiagnosticsModal").then((m) => ({ default: m.SystemDiagnosticsPanel })),
);

type NavTab =
  | "quick"
  | "order"
  | "account"
  | "locks"
  | "proxy"
  | "billing"
  | "flags"
  | "diagnostics";

const VALID_TABS = new Set<string>([
  "quick",
  "order",
  "account",
  "locks",
  "proxy",
  "billing",
  "flags",
  "diagnostics",
]);

type NavItemDef = {
  id: NavTab;
  label: string;
  icon: ReactNode;
};

type NavGroupDef = {
  title: string;
  items: NavItemDef[];
};

const NAV_GROUPS: NavGroupDef[] = [
  {
    title: "协议调试",
    items: [
      { id: "quick", label: "一键充值", icon: <IconBolt size={16} stroke={1.8} /> },
      { id: "order", label: "分步调试", icon: <IconCode size={16} stroke={1.8} /> },
      { id: "account", label: "账号查询", icon: <IconUserCircle size={16} stroke={1.8} /> },
      { id: "locks", label: "防重与对账", icon: <IconLockOpen size={16} stroke={1.8} /> },
    ],
  },
  {
    title: "环境配置",
    items: [
      { id: "proxy", label: "代理网关", icon: <IconNetwork size={16} stroke={1.8} /> },
      { id: "billing", label: "固定账单", icon: <IconMapPin size={16} stroke={1.8} /> },
      { id: "flags", label: "策略开关", icon: <IconAdjustments size={16} stroke={1.8} /> },
      { id: "diagnostics", label: "环境自检", icon: <IconActivity size={16} stroke={1.8} /> },
    ],
  },
];

const TAB_LABEL_MAP: Record<NavTab, string> = NAV_GROUPS.reduce(
  (acc, group) => {
    for (const item of group.items) {
      acc[item.id] = item.label;
    }
    return acc;
  },
  {} as Record<NavTab, string>,
);

function readTabFromUrl(): NavTab {
  try {
    const tab = new URLSearchParams(window.location.search).get("tab") || "";
    return VALID_TABS.has(tab) ? (tab as NavTab) : "quick";
  } catch {
    return "quick";
  }
}

function writeTabToUrl(tab: NavTab) {
  try {
    const url = new URL(window.location.href);
    if (tab === "quick") {
      url.searchParams.delete("tab");
    } else {
      url.searchParams.set("tab", tab);
    }
    const nextHref = `${url.pathname}${url.search}${url.hash}`;
    const currHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextHref !== currHref) {
      window.history.pushState({ tab }, "", nextHref);
    }
  } catch {
    // ignore history API failures in restricted environments
  }
}

const helpItems = [
  {
    title: "首次使用需要先配置什么？",
    body: "先在「环境配置 → 固定账单」填写已核验的美国账单地址，并在「代理网关」配置住宅出口；如果要零风险体验界面流程，可使用 GSS_USE_FAKE=true 启动离线模拟模式。",
  },
  {
    title: "一键充值与分步调试有什么区别？",
    body: "「一键充值」自动串联 建单 → 税费重算 → 支付确认 → 订阅核验 → 可选自动关续费；「分步调试」适合逐阶段观察请求与响应，并支持切换 Stripe Elements 输入框模式与 Team 托管结账。",
  },
  {
    title: "遇到 unknown 或活跃防重锁怎么办？",
    body: "一旦提交扣款确认，系统绝不自动重放扣款。请到「防重与对账」触发只读对账，或在核实未扣款后手动解锁。",
  },
];

function PanelFallback() {
  return (
    <Center py="xl">
      <Loader size="sm" />
    </Center>
  );
}

export function App() {
  const [view, setView] = useState<NavTab>(() => readTabFromUrl());
  const [visitedTabs, setVisitedTabs] = useState<Record<string, boolean>>(() => {
    const initial = readTabFromUrl();
    return { quick: true, [initial]: true };
  });
  const [navOpened, setNavOpened] = useState(false);
  const [helpOpened, setHelpOpened] = useState(false);
  const [heldLocks, setHeldLocks] = useState(0);
  const [lockRevision, setLockRevision] = useState(0);
  const [health, setHealth] = useState<HealthSnapshot | null>(null);

  const scheme = useComputedColorScheme("light");
  const { toggleColorScheme } = useMantineColorScheme();
  const record = useCallback((order: Order) => {
    recordOrder(order);
  }, []);

  useEffect(() => {
    const label = TAB_LABEL_MAP[view] || "一键充值";
    document.title = `${label} · GPT 协议充值调试台`;
  }, [view]);

  useEffect(() => {
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute("content", scheme === "dark" ? "#101922" : "#f3f8fc");
    }
    const schemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (schemeMeta) {
      schemeMeta.setAttribute("content", scheme);
    }
    document.documentElement.style.colorScheme = scheme;
  }, [scheme]);

  useEffect(() => {
    const onPopState = () => {
      const next = readTabFromUrl();
      setView(next);
      setVisitedTabs((prev) => (prev[next] ? prev : { ...prev, [next]: true }));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const refreshHeaderTelemetry = useCallback(async (signal?: AbortSignal) => {
    try {
      const [locksRes, healthRes] = await Promise.all([
        getPaymentLocks({ state: "held", limit: 1 }, signal),
        getHealth(signal),
      ]);
      if (signal?.aborted) return;
      setHeldLocks(locksRes.counts?.held ?? 0);
      setHealth(healthRes);
    } catch {
      // ignore transient telemetry errors in header
    }
  }, []);

  const notifyLocksChanged = useCallback(() => {
    setLockRevision((rev) => rev + 1);
    void refreshHeaderTelemetry();
  }, [refreshHeaderTelemetry]);

  useEffect(() => {
    let activeController: AbortController | null = null;
    const poll = () => {
      if (document.visibilityState !== "visible") return;
      activeController?.abort();
      activeController = new AbortController();
      void refreshHeaderTelemetry(activeController.signal);
    };
    poll();
    const timer = window.setInterval(poll, 25_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        poll();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      activeController?.abort();
    };
  }, [refreshHeaderTelemetry]);

  const navigate = useCallback((next: string) => {
    const target: NavTab = VALID_TABS.has(next) ? (next as NavTab) : "quick";
    setView(target);
    setVisitedTabs((prev) => (prev[target] ? prev : { ...prev, [target]: true }));
    setNavOpened(false);
    writeTabToUrl(target);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  return (
    <AppShell
      className="studio-app"
      header={{ height: 56 }}
      navbar={{ width: 176, breakpoint: "md", collapsed: { mobile: !navOpened } }}
      padding={0}
    >
      <AppShell.Header className="admin-header">
        <div className="admin-header-inner">
          <Group gap="sm" wrap="nowrap">
            <Burger
              opened={navOpened}
              onClick={() => setNavOpened((o) => !o)}
              hiddenFrom="md"
              size="sm"
              aria-label="切换侧边导航"
            />
            <h1 className="studio-identity">
              <button
                type="button"
                className="studio-brand"
                onClick={() => navigate("quick")}
                aria-label="GPT 协议充值调试台首页"
              >
                <span className="brand-mark"><IconBolt size={20} aria-hidden="true" /></span>
                <span>GPT 协议调试台</span>
              </button>
            </h1>
          </Group>

          <Group gap="xs" wrap="nowrap" className="header-tools">
            {health && (
              <Group gap={6} visibleFrom="sm" wrap="nowrap">
                <Badge
                  size="sm"
                  variant="light"
                  color={health.queue.draining ? "orange" : health.fake_adapters ? "yellow" : "green"}
                  style={{ cursor: "pointer" }}
                  onClick={() => navigate("diagnostics")}
                >
                  {health.queue.draining
                    ? "排空中"
                    : health.fake_adapters
                      ? "离线模拟"
                      : "协议就绪"}
                </Badge>
                <Badge
                  size="sm"
                  variant="light"
                  color="blue"
                  style={{ cursor: "pointer" }}
                  onClick={() => navigate("quick")}
                >
                  队列 {health.queue.running}/{health.queue.max_concurrency}
                  {health.queue.queued > 0 ? ` · 排队 ${health.queue.queued}` : ""}
                </Badge>
              </Group>
            )}

            {heldLocks > 0 && (
              <Badge
                size="sm"
                color="red"
                variant="filled"
                style={{ cursor: "pointer" }}
                onClick={() => navigate("locks")}
              >
                活跃锁 {heldLocks}
              </Badge>
            )}

            <Tooltip label="使用说明">
              <ActionIcon
                variant="default"
                className="theme-toggle"
                onClick={() => setHelpOpened(true)}
                aria-label="打开使用说明"
              >
                <IconHelpCircle size={17} />
              </ActionIcon>
            </Tooltip>

            <Tooltip label={scheme === "dark" ? "浅色模式" : "深色模式"}>
              <ActionIcon
                variant="default"
                className="theme-toggle"
                onClick={toggleColorScheme}
                aria-label="切换主题"
              >
                {scheme === "dark" ? <IconSun size={17} /> : <IconMoon size={17} />}
              </ActionIcon>
            </Tooltip>
          </Group>
        </div>
      </AppShell.Header>

      <AppShell.Navbar className="admin-navbar" p={8}>
        <AppShell.Section grow component={ScrollArea} scrollbarSize={4}>
          <div className="admin-nav-groups">
            {NAV_GROUPS.map((group) => (
              <div key={group.title} className="admin-nav-group">
                <div className="admin-nav-group-label">{group.title}</div>
                <Stack gap={2}>
                  {group.items.map((item) => (
                    <NavLink
                      key={item.id}
                      label={item.label}
                      leftSection={item.icon}
                      rightSection={
                        item.id === "locks" && heldLocks > 0 ? (
                          <Badge size="xs" color="red" variant="filled">{heldLocks}</Badge>
                        ) : undefined
                      }
                      active={view === item.id}
                      onClick={() => navigate(item.id)}
                      className="admin-nav-item"
                    />
                  ))}
                </Stack>
              </div>
            ))}
          </div>
        </AppShell.Section>

        <AppShell.Section pt={8}>
          <Divider mb={8} color="var(--studio-line)" />
          <Group justify="space-between" px={8} pb={2} gap={4} wrap="nowrap">
            <Text fz={11} c="dimmed" truncate>纯协议开源版</Text>
            <Text fz={11} c="dimmed">v{health?.version || "0.2.0"}</Text>
          </Group>
        </AppShell.Section>
      </AppShell.Navbar>

      <AppShell.Main className="admin-main">
        <div className="admin-content">
          <ErrorBoundary title="协议调试台发生异常">
            <div style={{ display: view === "quick" ? "block" : "none" }}>
              <ErrorBoundary title="一键充值面板加载失败">
                <QuickPay lockRevision={lockRevision} onLocksChanged={notifyLocksChanged} />
              </ErrorBoundary>
            </div>

            {visitedTabs.order && (
              <div style={{ display: view === "order" ? "block" : "none" }}>
                <ErrorBoundary title="分步调试面板加载失败">
                  <Suspense fallback={<PanelFallback />}>
                    <OrderNew onRecord={record} />
                  </Suspense>
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.account && (
              <div style={{ display: view === "account" ? "block" : "none" }}>
                <ErrorBoundary title="账号订阅查询加载失败">
                  <Suspense fallback={<PanelFallback />}>
                    <AccountInspectorPanel />
                  </Suspense>
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.locks && (
              <div style={{ display: view === "locks" ? "block" : "none" }}>
                <ErrorBoundary title="防重与对账面板加载失败">
                  <Suspense fallback={<PanelFallback />}>
                    <LocksPanel
                      active={view === "locks"}
                      onCountChange={setHeldLocks}
                      onLocksChanged={notifyLocksChanged}
                    />
                  </Suspense>
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.proxy && (
              <div style={{ display: view === "proxy" ? "block" : "none" }}>
                <ErrorBoundary title="代理网关加载失败">
                  <Suspense fallback={<PanelFallback />}>
                    <ProxySettings />
                  </Suspense>
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.billing && (
              <div style={{ display: view === "billing" ? "block" : "none" }}>
                <ErrorBoundary title="固定账单加载失败">
                  <Suspense fallback={<PanelFallback />}>
                    <FixedBillingSettings onNavigate={navigate} />
                  </Suspense>
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.flags && (
              <div style={{ display: view === "flags" ? "block" : "none" }}>
                <ErrorBoundary title="策略开关加载失败">
                  <Suspense fallback={<PanelFallback />}>
                    <RuntimeFlagsPanel />
                  </Suspense>
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.diagnostics && (
              <div style={{ display: view === "diagnostics" ? "block" : "none" }}>
                <ErrorBoundary title="环境自检加载失败">
                  <Suspense fallback={<PanelFallback />}>
                    <SystemDiagnosticsPanel active={view === "diagnostics"} onNavigate={navigate} />
                  </Suspense>
                </ErrorBoundary>
              </div>
            )}
          </ErrorBoundary>
        </div>
      </AppShell.Main>

      <Modal
        opened={helpOpened}
        onClose={() => setHelpOpened(false)}
        title="协议调试台使用说明"
        size="md"
        radius="lg"
        padding="lg"
        centered
      >
        <Stack gap="sm">
          {helpItems.map(({ title, body }) => (
            <div key={title} className="admin-help-item">
              <div className="admin-help-item-title">{title}</div>
              <div className="admin-help-item-body">{body}</div>
            </div>
          ))}
        </Stack>
      </Modal>
    </AppShell>
  );
}
