import os as _os
import sys as _sys

# 生产安全闸：这些脚本会改动生产数据/路由，必须显式确认后运行。
if _os.environ.get("YUKI_TOOLS_CONFIRM") != "1":
    _sys.exit("拒绝执行：该脚本会修改生产数据或路由。确认后用 YUKI_TOOLS_CONFIRM=1 重新运行。")

import http.client
import json
import subprocess

env = {}
for line in open("/opt/yuki-platform/.env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        env[key] = value.strip().strip('"').strip("'")


def sql(query):
    result = subprocess.run(
        ["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc", query],
        capture_output=True, text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip())
    return result.stdout.strip()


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

# 1) 价格行改名 + 预建 HCN 名称的价格（暂不挂渠道，HCN 修复后再上架）
sql("UPDATE model_pricings SET model_name='Qwen3.8 27B Cloud' WHERE model_name='qwen/qwen3.8-27b'")
sql("UPDATE model_pricings SET model_name='Qwen3.8 27B US' WHERE model_name='Qwen3.8-27B'")
sql("""INSERT INTO model_pricings
       (model_name, model_ratio, completion_ratio, quota_per_call, enabled,
        cost_model_ratio, cost_completion_ratio, updated_at)
       VALUES ('Qwen3.8 27B', 0.1736, 4, 0, true, 0, 1, now())
       ON CONFLICT (model_name) DO NOTHING""")
print("pricing rows:", sql("select model_name,model_ratio,completion_ratio from model_pricings where model_name like 'Qwen3.8 27B%' order by model_name"))

# 2) 更新 Groq / Cloudflare 渠道的模型列表与映射
status, channels = api("GET", "/admin/channel", jwt=jwt)
assert status == 200, channels
groq = next(c for c in channels["items"] if "Groq" in c["name"])
cf = next(c for c in channels["items"] if "Cloudflare" in c["name"])


def channel_payload(ch, models, mapping):
    return {
        "name": ch["name"],
        "type": ch["type"],
        "baseUrl": ch["baseUrl"],
        "models": models,
        "modelMapping": mapping,
        "groups": ch.get("groups") or ["default"],
        "weight": ch["weight"],
        "priority": ch["priority"],
        "status": ch["status"],
        "testModel": ch.get("testModel") or "",
        "autoBan": ch.get("autoBan", True),
    }


status, updated = api("PUT", f"/admin/channel/{groq['id']}", channel_payload(
    groq,
    ["Qwen3.8 27B Cloud", "openai/gpt-oss-20b", "openai/gpt-oss-120b"],
    {"Qwen3.8 27B Cloud": "qwen/qwen3.8-27b"},
), jwt=jwt)
print("groq channel:", status, updated.get("models"), updated.get("modelMapping"))

status, updated = api("PUT", f"/admin/channel/{cf['id']}", channel_payload(
    cf,
    ["openai/gpt-oss-20b", "openai/gpt-oss-120b", "Qwen3.8 27B US"],
    {
        "openai/gpt-oss-20b": "@cf/openai/gpt-oss-20b",
        "openai/gpt-oss-120b": "@cf/openai/gpt-oss-120b",
        "Qwen3.8 27B US": "@cf/qwen/qwen3.8-27b",
    },
), jwt=jwt)
print("cf channel:", status, updated.get("models"), updated.get("modelMapping"))

# 3) 探活
for cid in (groq["id"], cf["id"]):
    status, result = api("POST", f"/admin/channel/{cid}/test", {}, jwt=jwt)
    print("probe", cid, status, result)

# 4) 公开目录与真实调用
status, public = api("GET", "/pricing")
print("public models:", sorted(i["modelName"] for i in public["items"]))

_, me = api("GET", "/user/self", jwt=jwt)
before = me["quota"]
_, tok = api("POST", "/user/token", {"name": "rename-check", "unlimitedQuota": True}, jwt)
key = tok["key"]
try:
    for model in ("Qwen3.8 27B Cloud", "Qwen3.8 27B US", "openai/gpt-oss-20b", "Qwen3.8 27B"):
        status, body = req("POST", "/v1/chat/completions",
                           {"model": model, "messages": [{"role": "user", "content": "hi"}], "max_tokens": 16}, key=key)
        usage = body.get("usage") if isinstance(body, dict) else None
        err = body.get("error", {}).get("message") if isinstance(body, dict) else None
        print(f"call {model:22s} {status} usage={usage} err={err}")
    out = subprocess.run(["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc",
                          f"select model_name,channel_id from logs where token_id={tok['token']['id']} order by id"],
                         capture_output=True, text=True)
    print("routing:", out.stdout.strip().replace("\n", "; "))
finally:
    api("DELETE", f"/user/token/{tok['token']['id']}", jwt=jwt)
    subprocess.run(["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc",
                    f"DELETE FROM logs WHERE token_id={tok['token']['id']}"], capture_output=True)
    _, after = api("GET", "/user/self", jwt=jwt)
    refund = before - after["quota"]
    if refund > 0:
        subprocess.run(["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc",
                        f"UPDATE users SET quota=quota+{refund} WHERE id={login['user']['id']}"], capture_output=True)
    print("cleanup refunded", refund)