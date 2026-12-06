# 运维 / 验证脚本

这些脚本是**针对本仓库线上单机部署**写的，默认假设：

- 服务在 `127.0.0.1:18080`，后台读取 `/opt/yuki-platform/.env`
- 数据库 `yuki_platform`（通过 `sudo -u postgres psql` 访问）
- 渠道 ID（如 19/20/21）和部分定价数值是当前这台机器的真实值

在别的环境直接跑会连错服务或改错数据。移植时先把下面这些改成参数/环境变量：

| 常量 | 位置 | 建议 |
|---|---|---|
| `/opt/yuki-platform/.env` | 各脚本顶部 `open(...)` | 换成 `os.environ.get("YUKI_ENV_FILE", ...)` |
| `127.0.0.1:18080` | `HTTPConnection(...)` | 加 `YUKI_BASE_URL` 环境变量 |
| `yuki_platform` 库名 | `psql -d ...` | 加 `YUKI_DB` 环境变量 |
| 渠道 ID 19/20/21 | `plan-check.py`、`tide-check.py` | 先查询渠道再取 ID |
| Cloudflare Account ID | `add-cloudflare-channel.py` | 从环境变量读取 |

另外：会修改生产数据/路由的脚本（`error-matrix-check.py`、`model-state-check.py`、
`plan-check.py`、`offline-hcn-models.py`、`rename-qwen-models.py`、`redemption-check.py`）
都要求显式确认：

```bash
YUKI_TOOLS_CONFIRM=1 python3 plan-check.py
```

脚本里的 `DELETE FROM logs` / `UPDATE users SET quota=...` 是测试清理逻辑，
不会写入 `audit_logs`；正式环境请避免手工执行，或先备份相关行。