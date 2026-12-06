import http.client
import json
import subprocess

env = {}
for line in open("/opt/yuki-platform/.env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        k, v = line.split("=", 1)
        env[k] = v.strip().strip('"').strip("'")


def req(method, path, body=None, jwt=None, key=None, timeout=120):
    conn = http.client.HTTPConnection("127.0.0.1", 18080, timeout=timeout)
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
        data = raw.decode()[:300]
    conn.close()
    return resp.status, data


def api(method, path, body=None, jwt=None):
    return req(method, "/api" + path, body, jwt=jwt)


def sql(query):
    out = subprocess.run(
        ["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc", query],
        capture_output=True, text=True,
    )
    return out.stdout.strip()


status, login = api("POST", "/user/login", {"account": "root", "password": env["INIT_ROOT_PASSWORD"]})
assert status == 200, login
jwt = login["accessToken"]
user_id = login["user"]["id"]

status, before = api("GET", "/user/plan", jwt=jwt)
print("plan before:", before)
initial_used = before["usedTokens"]

status, tok = api("POST", "/user/token", {"name": "plan-check", "unlimitedQuota": True}, jwt=jwt)
assert status in (200, 201), tok
key = tok["key"]
token_id = tok["token"]["id"]
quota_before = int(sql(f"select quota from users where id={user_id}") )


def chat(max_tokens=16, content="hi"):
    return req("POST", "/v1/chat/completions", {
        "model": "Qwen3.8 27B",
        "messages": [{"role": "user", "content": content}],
        "max_tokens": max_tokens,
    }, key=key)


def last_log():
    row = sql(
        f"select channel_id||'|'||quota||'|'||prompt_tokens||'|'||completion_tokens||'|'||coalesce(content,'') "
        f"from logs where token_id={token_id} order by id desc limit 1"
    )
    parts = row.split("|", 4)
    return {"channel": int(parts[0]), "quota": int(parts[1]), "prompt": int(parts[2]),
            "completion": int(parts[3]), "content": parts[4] if len(parts) > 4 else ""}


try:
    # 1) 免费额度内调用
    status, body = chat()
    usage = (body or {}).get("usage", {})
    print("free call:", status, "usage:", usage)
    log = last_log()
    status, after = api("GET", "/user/plan", jwt=jwt)
    print("plan after:", after)
    print("free call log:", log)
    print("quota delta:", quota_before - int(sql(f"select quota from users where id={user_id}")))

    # 2) 降级顺序：关掉 HCN 的路由 → 应走 CF
    sql("update abilities set enabled=false where model='Qwen3.8 27B' and channel_id=20")
    status, body = chat()
    print("fallback CF:", status, (body or {}).get("usage"))
    print("fallback CF log channel:", last_log()["channel"])

    # 3) 再关掉 CF → 应走 Groq
    sql("update abilities set enabled=false where model='Qwen3.8 27B' and channel_id=21")
    status, body = chat()
    print("fallback Groq:", status, (body or {}).get("usage"))
    print("fallback Groq log channel:", last_log()["channel"])
finally:
    sql("update abilities set enabled=true where model='Qwen3.8 27B' and channel_id in (19,20,21)")

try:
    # 4) 超出免费额度：把今日已用推到只剩 5 token
    sql(f"update plan_daily_usages set tokens_used=299995 where user_id={user_id} and model_name='Qwen3.8 27B'")
    quota_mid = int(sql(f"select quota from users where id={user_id}"))
    status, body = chat(max_tokens=32)
    print("over-limit call:", status, (body or {}).get("usage"))
    log = last_log()
    print("over-limit log:", log)
    print("over-limit quota delta:", quota_mid - int(sql(f"select quota from users where id={user_id}")))
finally:
    # 清理测试痕迹：恢复今日用量、删除测试流水与密钥、退还测试扣费
    sql(f"update plan_daily_usages set tokens_used={initial_used} where user_id={user_id} and model_name='Qwen3.8 27B'")
    sql(f"delete from logs where token_id={token_id}")
    api("DELETE", f"/user/token/{token_id}", jwt=jwt)
    status, after = api("GET", "/user/plan", jwt=jwt)
    print("plan restored:", after)