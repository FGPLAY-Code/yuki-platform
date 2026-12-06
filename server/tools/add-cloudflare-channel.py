import http.client
import json
import subprocess
import sys

ACC = "bc6cfbd431b0e1a2cfe8cad85b65bb38"
BASE = f"https://api.cloudflare.com/client/v4/accounts/{ACC}/ai/v1"
TOKEN = sys.stdin.readline().strip()
if not TOKEN:
    raise SystemExit("missing token on stdin")

env = {}
for line in open("/opt/yuki-platform/.env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        env[key] = value.strip().strip('"').strip("'")


def req(method, path, body=None, jwt=None, key=None):
    conn = http.client.HTTPConnection("127.0.0.1", 18080, timeout=120)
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

mapping = {
    "openai/gpt-oss-20b": "@cf/openai/gpt-oss-20b",
    "openai/gpt-oss-120b": "@cf/openai/gpt-oss-120b",
    "Qwen3.8-27B": "@cf/qwen/qwen3.8-27b",
}

# 已存在同名渠道则更新，避免重复创建
_, channels = api("GET", "/admin/channel", jwt=jwt)
existing = next((c for c in channels["items"] if c["name"] == "Cloudflare Free"), None)
payload = {
    "name": "Cloudflare Free",
    "type": 1,
    "baseUrl": BASE,
    "apiKey": TOKEN,
    "models": list(mapping),
    "modelMapping": mapping,
    "groups": ["default"],
    "weight": 10,
    "priority": 0,
    "testModel": "openai/gpt-oss-20b",
    "autoBan": True,
}
if existing:
    payload["status"] = existing["status"]
    status, cf = api("PUT", f"/admin/channel/{existing['id']}", payload, jwt=jwt)
    print("updated channel:", status, cf.get("id"), cf.get("name"))
else:
    status, cf = api("POST", "/admin/channel", payload, jwt=jwt)
    print("created channel:", status, cf.get("id"), cf.get("name"))
assert status in (200, 201), cf
cf_id = cf["id"]

# HCN 移除故障的 Qwen3.8-27B，只留 sensenova
_, hcn_list = api("GET", "/admin/channel", jwt=jwt)
hcn = next(c for c in hcn_list["items"] if "HCN" in c["name"])
if "Qwen3.8-27B" in hcn["models"]:
    hcn_payload = {
        "name": hcn["name"],
        "type": hcn["type"],
        "baseUrl": hcn["baseUrl"],
        "models": ["sensenova-6.8-flash-lite"],
        "modelMapping": hcn.get("modelMapping") or {},
        "groups": hcn.get("groups") or ["default"],
        "weight": hcn["weight"],
        "priority": hcn["priority"],
        "status": hcn["status"],
        "testModel": hcn.get("testModel") or "",
        "autoBan": hcn.get("autoBan", True),
    }
    status, updated = api("PUT", f"/admin/channel/{hcn['id']}", hcn_payload, jwt=jwt)
    print("HCN updated:", status, updated.get("models"))

# 探活两条渠道
for cid in (cf_id, hcn["id"]):
    status, result = api("POST", f"/admin/channel/{cid}/test", {}, jwt=jwt)
    print("probe", cid, status, result)

# 真实调用：gpt-oss 走 Groq，Qwen 走 Cloudflare
_, me = api("GET", "/user/self", jwt=jwt)
before = me["quota"]
_, tok = api("POST", "/user/token", {"name": "cf-check", "unlimitedQuota": True}, jwt=jwt)
key = tok["key"]
try:
    for model in ("openai/gpt-oss-20b", "openai/gpt-oss-120b", "Qwen3.8-27B"):
        status, body = req(
            "POST",
            "/v1/chat/completions",
            {"model": model, "messages": [{"role": "user", "content": "Say hello in one word."}], "max_tokens": 64},
            key=key,
        )
        usage = body.get("usage") if isinstance(body, dict) else None
        content = body["choices"][0]["message"].get("content") if isinstance(body, dict) and body.get("choices") else None
        print(f"call {model:22s} {status} content={content!r} usage={usage}")
    status, body = req(
        "POST",
        "/v1/chat/completions",
        {"model": "Qwen3.8-27B", "messages": [{"role": "user", "content": "hi"}], "max_tokens": 32, "stream": True},
        key=key,
    )
    print("qwen stream status:", status)
finally:
    api("DELETE", f"/user/token/{tok['token']['id']}", jwt=jwt)

# 查看最近流水落在哪条渠道
out = subprocess.run(
    ["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc",
     "select model_name, channel_id, prompt_tokens, completion_tokens, quota, cost_quota from logs where type=2 order by id desc limit 5"],
    capture_output=True, text=True,
)
print("recent logs:\n" + out.stdout.strip())

# 清理测试流水与额度
subprocess.run(["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc",
                f"DELETE FROM logs WHERE token_id={tok['token']['id']}"], capture_output=True)
_, after = api("GET", "/user/self", jwt=jwt)
refund = before - after["quota"]
if refund > 0:
    subprocess.run(["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc",
                    f"UPDATE users SET quota=quota+{refund} WHERE id={login['user']['id']}"], capture_output=True)
print("cleanup refunded", refund)