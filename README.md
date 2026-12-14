# gpt-subscribe-protocol

> **纯 HTTP 协议实现的 ChatGPT 订阅客户端 + 极简本地 Web 调试台**
>
> 不启动服务端浏览器、不接入第三方打码服务，纯协议跑通 **建单 → 税费重算 → Stripe 支付确认 → 订阅到账核验 → 自动关闭续费** 完整闭环，覆盖 **Plus / Go / Pro Lite / Pro / Pro Max / Team** 全档位。

✈️ **AI 圈省钱 / 薅羊毛 / 协议更新 Telegram 频道**：https://t.me/+g4eFhwpWMukyNGVl

---

## 核心特性

- **完整纯协议闭环**：
  - **Plus / Go / Pro 家族（Custom Checkout）**：基于浏览器 HAR 时序逐请求复刻（Sentinel 签发 → 结账会话 → `elements/sessions` → 设备画像与遥测 → 税费重算 → `confirmation_tokens` → ChatGPT confirm → `payment_intents/{id}/confirm` → 订阅生效核验）。
  - **Team（Hosted Checkout）**：直连 `payment_pages/{cs}/init → payment_methods → confirm → poll`。
  - **双提交模式**：支持纯协议提交，也支持浏览器端 Stripe Elements 输入框模式（卡号直达 Stripe iframe，不经过本地后端）。
  - **一等接口自动关续费**：开通核验后可直接调用 `POST /backend-api/subscriptions/cancel` 关闭下期自动续费。
- **工程级资金安全护栏**：
  - **显式订单状态机**：绝不用布尔值表达支付结果，显式区分 `unknown` / `requires_action` / `paid_pending_delivery` / `delivered`。
  - **防重放资金锁 + 只读对账**：已提交扣款确认的订单绝不自动重放扣款；不确定终态仅执行只读核验。
  - **零凭证落盘**：Session、卡号、CVC 仅在单次请求内存中使用（30 分钟自动销毁），不写日志、不入库。
- **开箱即用的本地 Web 调试台（仅监听 `127.0.0.1`）**：
  - 内置 8 个纯协议调试面板：**一键充值 / 分步调试 / 账号查询 / 防重与对账 / 代理网关 / 固定账单 / 策略开关 / 环境自检**。
  - 内置 **离线模拟模式（`GSS_USE_FAKE=true`）**，零代理、零真实扣款即可完整体验前端 SSE 实时进度与状态机流转。
- **纯协议开源，零业务杂质**：不包含发卡对接、多租户门户或商业运营后台，专注协议本身与工程实现。

---

## 协议链路一览

### 1. Plus / Go / Pro 家族（Custom Checkout）

```text
① Sentinel 令牌签发（Node 桥）      openai-sentinel-token + /sentinel/ping
② GET  /backend-api/payments/checkout/{processor}/{oaics_...}
③ GET  /v1/elements/sessions        Elements 会话初始化（税前）
④ m.stripe.com/6 + r.stripe.com/b   设备画像与 SDK 遥测
⑤ POST /backend-api/payments/checkout/taxes + update_tax_id   税费重算
⑥ GET  /v1/elements/sessions        Elements 会话刷新（税后）
⑦ POST /v1/confirmation_tokens      生成 ctoken_
⑧ POST /backend-api/payments/checkout/confirm
⑨ POST /v1/payment_intents/{id}/confirm
⑩ GET  /backend-api/subscriptions   核验订阅生效
⑪ POST /backend-api/subscriptions/cancel  （可选）自动关闭续费
```

### 2. Team（Hosted Checkout）

```text
① POST ChatGPT 建单                 取 pay.openai.com/c/pay/cs_live_...
② GET  payment_pages/{cs}/init      拉取金额与商户上下文
③ POST /v1/payment_methods          生成 pm_（或由浏览器 Stripe.js 生成）
④ POST payment_pages/{cs}/confirm   提交确认（命中风控挑战直接放弃，不打码）
⑤ GET  payment_pages/{cs}           轮询最终支付状态
```

---

## 快速开始

### 方式一：本地开发运行（推荐先用离线模拟模式体验）

前置依赖：**Python 3.10+**、**Node.js 20+**（用于构建前端以及运行 Sentinel Node 桥）。

```bash
# 1. 安装后端依赖
python3 -m venv .venv
.venv/bin/pip install -e ".[dev]"

# 2. 为 Sentinel Node 桥安装 undici（真实建单时需要）
npm install --prefix packages/core/src/gss_core/sentinel_assets undici@6

# 3. 构建本地 Web 调试台
cd apps/web && npm install && npm run build && cd ../..

# 4. 启动服务（先用 GSS_USE_FAKE=true 离线模拟体验，真实调用改为 false）
export PYTHONPATH="$PWD/packages/contracts/src:$PWD/packages/core/src:$PWD/services/account/src:$PWD/services/checkout/src:$PWD/services/payment/src:$PWD/services/api/src:$PWD/services/orchestrator/src"
GSS_USE_FAKE=true .venv/bin/python -m uvicorn deploy.server.app:app --host 127.0.0.1 --port 18120
```

浏览器访问 **http://127.0.0.1:18120** 即可打开协议调试台（API 文档位于 `http://127.0.0.1:18120/docs`）。

### 方式二：Docker Compose 一键启动

```bash
# 离线模拟模式预览
GSS_USE_FAKE=true docker compose -f deploy/docker/docker-compose.yml up --build

# 真实协议模式
docker compose -f deploy/docker/docker-compose.yml up -d --build
```

默认仅绑定 `127.0.0.1:18120`，避免本地调试台误暴露到公网。

### 方式三：命令行单次调用（不启动 Web）

```bash
# 查询账号当前订阅状态
.venv/bin/python scripts/protocol_cli.py status --session-file ./session.txt --proxy http://user:pass@host:port

# 一等接口关闭自动续费
.venv/bin/python scripts/protocol_cli.py cancel-renew --session-file ./session.txt --proxy http://user:pass@host:port
```

---

## 目录结构

```text
gpt-subscribe-protocol/
├── packages/
│   ├── contracts/          # 显式状态机、模型、错误码、Adapter 契约
│   └── core/               # 核心纯协议实现（ChatGPT / Sentinel 桥 / Plus HAR / Team Hosted / 代理 / 脱敏）
├── services/
│   ├── checkout/           # 结账会话适配器
│   ├── payment/            # 支付适配器
│   ├── account/            # 订阅核验适配器
│   ├── orchestrator/       # 编排流水线
│   └── api/                # 轻量 FastAPI 协议服务（SQLite WAL + 资金锁 + SSE + 只读对账）
├── apps/web/               # React + Vite + Mantine 本地 Web 调试台
├── deploy/                 # 本地服务入口与 Docker Compose
├── scripts/                # 单次 CLI、HAR 脱敏工具、事件提取、发布前泄露扫描
├── docs/                   # 协议架构、HAR 复刻笔记、生命周期与 ADR
└── tests/                  # 单元测试、契约测试与集成测试
```

更多技术细节见：
- [协议架构说明](docs/checkout-protocol-architecture.md)
- [Plus HAR 协议逐请求拆解](docs/plus-har-protocol.md)
- [订单与会话生命周期](docs/order-session-lifecycle.md)
- [固定账单与出口解耦](docs/fixed-us-billing.md)
- [合规与使用边界](docs/compliance.md)

---

## 验证与自检

```bash
# 后端全量测试
.venv/bin/python -m pytest

# 发布前敏感信息扫描（卡号 Luhn / API Key / JWT / 代理口令）
.venv/bin/python scripts/release_check.py

# 前端类型检查与构建
cd apps/web && npx tsc --noEmit -p tsconfig.json && npm run build
```

---

## AI 玩家与羊毛情报圈 ✈️

欢迎加入 **Telegram 频道（AI 圈省钱 / 薅羊毛 / 订阅情报社交圈）**：https://t.me/+g4eFhwpWMukyNGVl

- **一手羊毛 & 低价订阅情报**：ChatGPT / Claude / Cursor / Gemini 低价区汇率、限时活动与省钱玩法第一时间同步
- **一线实战避坑**：外币虚拟卡、住宅代理、固定免税账单与防风控经验交流
- **协议持续更新**：本项目后续协议适配补丁与新开源小工具都会优先在频道发布

---

## 免责声明

1. **仅供学习与协议技术研究**：本项目是对公开网页结账行为的协议层工程研究，与 OpenAI、ChatGPT、Stripe 无任何隶属或授权关系。
2. **风险自担**：调用非公开接口可能违反上游服务条款，存在账号风控、限流或封禁风险；真实模式下会发起实际扣款，请仅对自有合法授权的账号与卡片进行测试。
3. **禁止滥用**：严禁将本项目用于盗刷、未经授权的卡片或账号、欺诈或任何违法用途。使用者自行承担全部合规与法律责任。
