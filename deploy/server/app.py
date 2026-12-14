"""纯协议 + 本地 Web 调试台统一入口（默认监听 127.0.0.1:18120）。"""
from __future__ import annotations

import os
from pathlib import Path

from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from gss_api.main import create_app

app = create_app()

_web_dir = Path(os.environ.get("GSS_WEB_DIR", Path(__file__).resolve().parents[2] / "apps" / "web" / "dist"))
if _web_dir.is_dir() and (_web_dir / "index.html").is_file():
    app.mount("/", StaticFiles(directory=str(_web_dir), html=True), name="web")
else:
    @app.get("/", include_in_schema=False)
    async def root_hint():
        return {
            "service": "gpt-subscribe-protocol",
            "docs": "/docs",
            "health": "/api/health",
            "hint": "Web 前端尚未构建，请运行: cd apps/web && npm install && npm run build",
        }
