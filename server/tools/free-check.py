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
        data = raw.decode(errors="replace")[:200]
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
initial_used = before["usedTokens"]
print("plan before:", before)

status, tok = api("POST", "/user/token", {"name": "free-check", "unlimitedQuota": True}, jwt=jwt)
assert status in (200, 201), tok
key = tok["key"]
token_id = tok["token"]["id"]
quota_before = int(sql(f"select quota from users where id={user_id}"))

try:
    status, body = req("POST", "/v1/chat/completions", {
        "model": "Qwen3.8 27B",
        "messages": [{"role": "user", "content": "你好"}],
        "max_tokens": 24,
    }, key=key)
    print("non-stream:", status, (body or {}).get("usage"))

    status, body = req("POST", "/v1/chat/completions", {
        "model": "Qwen3.8 27B",
        "messages": [{"role": "user", "content": "你好"}],
        "max_tokens": 24,
        "stream": True,
    }, key=key)
    print("stream:", status, "sse bytes:", len(body) if isinstance(body, str) else "-")

    status, after = api("GET", "/user/plan", jwt=jwt)
    print("plan after:", after)
    print("quota delta:", quota_before - int(sql(f"select quota from users where id={user_id}")))
    rows = sql(
        f"select model_name||' | ch='||channel_id||' | quota='||quota||' | tokens='||(prompt_tokens+completion_tokens)||' | '||coalesce(content,'') "
        f"from logs where token_id={token_id} order by id"
    )
    print("logs:")
    print(rows)
finally:
    sql(f"update plan_daily_usages set tokens_used={initial_used} where user_id={user_id} and model_name='Qwen3.8 27B'")
    sql(f"delete from logs where token_id={token_id}")
    api("DELETE", f"/user/token/{token_id}", jwt=jwt)
    print("plan restored:", api("GET", "/user/plan", jwt=jwt)[1])