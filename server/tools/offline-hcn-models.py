import os as _os
import sys as _sys

# 生产安全闸：这些脚本会改动生产数据/路由，必须显式确认后运行。
if _os.environ.get("YUKI_TOOLS_CONFIRM") != "1":
    _sys.exit("拒绝执行：该脚本会修改生产数据或路由。确认后用 YUKI_TOOLS_CONFIRM=1 重新运行。")

import http.client
import json
import subprocess

HOST = "127.0.0.1"
PORT = 18080
KEEP = ["Qwen3.8-27B", "sensenova-6.8-flash-lite"]
env = {}
for line in open("/opt/yuki-platform/.env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        env[key] = value.strip().strip('"').strip("'")


def req(method, path, body=None, jwt=None, key=None):
    conn = http.client.HTTPConnection(HOST, PORT, timeout=120)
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
    conn.close()
    return resp.status, data


def api(method, path, body=None, jwt=None):
    return req(method, "/api" + path, body, jwt=jwt)


status, login = api("POST", "/user/login", {"account": "root", "password": env["INIT_ROOT_PASSWORD"]})
assert status == 200, login
jwt = login["accessToken"]

status, channels = api("GET", "/admin/channel", jwt=jwt)
assert status == 200, channels
hcn = next(c for c in channels["items"] if "HCN" in c["name"])
print("channel:", hcn["id"], hcn["name"], "models:", len(hcn["models"]))
print("before public models:", len(api("GET", "/pricing")[1]["items"]))

removed = [m for m in hcn["models"] if m not in KEEP]
print("removing:", len(removed), removed)

payload = {
    "name": hcn["name"],
    "type": hcn["type"],
    "baseUrl": hcn["baseUrl"],
    "models": KEEP,
    "modelMapping": hcn.get("modelMapping") or {},
    "groups": hcn.get("groups") or ["default"],
    "weight": hcn["weight"],
    "priority": hcn["priority"],
    "status": hcn["status"],
    "testModel": hcn.get("testModel") or "",
    "autoBan": hcn.get("autoBan", True),
}
status, updated = api("PUT", f"/admin/channel/{hcn['id']}", payload, jwt=jwt)
print("update status:", status, "models now:", updated.get("models") if isinstance(updated, dict) else updated)

# 公开定价 / 用户可用模型 / 被下架模型调用
public = api("GET", "/pricing")[1]["items"]
print("after public models:", len(public), sorted(p["modelName"] for p in public))
pricing = api("GET", "/admin/pricing", jwt=jwt)[1]["items"]
print("admin pricing rows (下架不删除):", len(pricing))
print("kept prices:", [(p["modelName"], p["modelRatio"], p["completionRatio"]) for p in pricing if p["modelName"] in KEEP])

_, me = api("GET", "/user/self", jwt=jwt)
before = me["quota"]
status, tok = api("POST", "/user/token", {"name": "offline-check", "unlimitedQuota": True}, jwt)
key = tok["key"]
try:
    status, models = req("GET", "/v1/models", key=key)
    print("/v1/models:", status, sorted(m["id"] for m in models["data"]))
    for model in ("glm-5.3", "Qwen3.8-27B", "sensenova-6.8-flash-lite"):
        status, body = req(
            "POST",
            "/v1/chat/completions",
            {"model": model, "messages": [{"role": "user", "content": "hi"}], "max_tokens": 1},
            key=key,
        )
        code = body.get("error", {}).get("code") if isinstance(body, dict) else None
        message = body.get("error", {}).get("message") if isinstance(body, dict) else None
        print(f"call {model:26s} {status} {code or ''} {message or ''}")
finally:
    api("DELETE", f"/user/token/{tok['token']['id']}", jwt=jwt)
    subprocess.run(["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc",
                    f"DELETE FROM logs WHERE token_id={tok['token']['id']}"], capture_output=True)
    _, after = api("GET", "/user/self", jwt=jwt)
    refund = before - after["quota"]
    if refund > 0:
        subprocess.run(["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc",
                        f"UPDATE users SET quota=quota+{refund} WHERE id={login['user']['id']}"], capture_output=True)
    print("cleanup: test token/logs removed, refunded", refund)