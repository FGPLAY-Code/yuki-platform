import os as _os
import sys as _sys

# 生产安全闸：这些脚本会改动生产数据/路由，必须显式确认后运行。
if _os.environ.get("YUKI_TOOLS_CONFIRM") != "1":
    _sys.exit("拒绝执行：该脚本会修改生产数据或路由。确认后用 YUKI_TOOLS_CONFIRM=1 重新运行。")

import http.client
import json
import subprocess
import time

env = {}
for line in open("/opt/yuki-platform/.env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        env[key] = value.strip().strip('"').strip("'")


def req(method, path, body=None, jwt=None, key=None):
    conn = http.client.HTTPConnection("127.0.0.1", 18080, timeout=150)
    headers = {"Content-Type": "application/json"}
    if jwt:
        headers["Authorization"] = "Bearer " + jwt
    if key:
        headers["Authorization"] = "Bearer " + key
    payload = json.dumps(body).encode() if body is not None else None
    conn.request(method, path, payload, headers)
    resp = conn.getresponse()
    raw = resp.read()
    try:
        data = json.loads(raw) if raw else None
    except ValueError:
        data = raw.decode()[:200]
    result = (resp.status, data)
    conn.close()
    return result


def api(method, path, body=None, jwt=None):
    return req(method, "/api" + path, body, jwt=jwt)


status, login = api("POST", "/user/login", {"account": "root", "password": env["INIT_ROOT_PASSWORD"]})
assert status == 200, login
jwt = login["accessToken"]

status, public = api("GET", "/pricing")
print("public:", [(i["modelName"], i.get("serviceStatus")) for i in public["items"]])

status, admin_rows = api("GET", "/admin/pricing", jwt=jwt)
rows = {r["modelName"]: r for r in admin_rows["items"]}


def update_row(name, **overrides):
    row = rows[name]
    payload = {
        "modelRatio": row["modelRatio"],
        "completionRatio": row["completionRatio"],
        "quotaPerCall": row["quotaPerCall"],
        "enabled": row["enabled"],
        "status": row["status"],
        "costModelRatio": row["costModelRatio"],
        "costCompletionRatio": row["costCompletionRatio"],
    }
    payload.update(overrides)
    return api("POST", "/admin/pricing", {"modelName": name, **payload}, jwt)


# 1) 暂停一个正常模型 → 广场维护中、调用 503
target = "sensenova-6.8-flash-lite"
print("suspend:", update_row(target, status=2))
status, public = api("GET", "/pricing")
entry = next(i for i in public["items"] if i["modelName"] == target)
print("public after suspend:", entry["modelName"], entry.get("serviceStatus"))

status, me = api("GET", "/user/self", jwt=jwt)
before = me["quota"]
status, tok = api("POST", "/user/token", {"name": "state-check", "unlimitedQuota": True}, jwt=jwt)
key = tok["key"]
try:
    status, body = req("POST", "/v1/chat/completions",
                       {"model": target, "messages": [{"role": "user", "content": "hi"}], "max_tokens": 8}, key=key)
    err = body.get("error", {}) if isinstance(body, dict) else {}
    print("call suspended:", status, err.get("code"), err.get("message"))

    # 2) 手动探测 → 应恢复上架
    status, probe = api("POST", "/admin/model/probe", {"modelName": target}, jwt=jwt)
    print("probe suspended:", status, probe)
    status, public = api("GET", "/pricing")
    entry = next(i for i in public["items"] if i["modelName"] == target)
    print("public after probe:", entry.get("serviceStatus"))

    status, body = req("POST", "/v1/chat/completions",
                       {"model": target, "messages": [{"role": "user", "content": "hi"}], "max_tokens": 8}, key=key)
    print("call after probe:", status, (body.get("usage") if isinstance(body, dict) else None))
finally:
    status, me = api("GET", "/user/self", jwt=jwt)
    refund = before - me["quota"]
    if refund > 0:
        subprocess.run(["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc",
                        f"UPDATE users SET quota=quota+{refund} WHERE id={login['user']['id']}"], capture_output=True)
    subprocess.run(["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc",
                    f"DELETE FROM logs WHERE token_id={tok['token']['id']}"], capture_output=True)
    api("DELETE", f"/user/token/{tok['token']['id']}", jwt=jwt)

# 3) 已下架模型不参与探测
status, probe = api("POST", "/admin/model/probe", {"modelName": "Qwen3.8 27B"}, jwt=jwt)
print("probe delisted:", status, probe)

# 4) 无渠道模型不能手动上架
status, body = update_row("Qwen3.8 27B", status=1)
print("activate without channel:", status, body.get("error", {}).get("message") if isinstance(body, dict) else body)

# 5) 无渠道模型探测 → 自动暂停
status, created = api("POST", "/admin/pricing", {
    "modelName": "__probe_test", "modelRatio": 0.01, "completionRatio": 2,
    "quotaPerCall": 0, "enabled": False, "costModelRatio": 0, "costCompletionRatio": 1,
}, jwt)
print("create probe-test:", status)
try:
    status, probe = api("POST", "/admin/model/probe", {"modelName": "__probe_test"}, jwt=jwt)
    print("probe no-channel:", status, probe)
finally:
    # 无论探测是否异常，都删掉临时模型，避免留在计价表里。
    api("DELETE", "/admin/pricing?model=__probe_test", jwt=jwt)

# 6) 手动下架 → 广场消失；恢复上架（finally 保证异常时也会恢复）
try:
    status, body = update_row(target, status=3)
    print("delist:", status)
    status, public = api("GET", "/pricing")
    print("public after delist:", sorted(i["modelName"] for i in public["items"]))
    status, probe = api("POST", "/admin/model/probe", {"modelName": target}, jwt=jwt)
    print("probe while delisted:", probe)
finally:
    status, body = update_row(target, status=1)
    print("restore active:", status, body.get("status") if isinstance(body, dict) else body)
status, public = api("GET", "/pricing")
entry = next(i for i in public["items"] if i["modelName"] == target)
print("final public:", entry["modelName"], entry.get("serviceStatus"))