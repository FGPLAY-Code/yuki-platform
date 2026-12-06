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
quota_before = int(sql(f"select quota from users where id={user_id}"))

status, tok = api("POST", "/user/token", {"name": "tide-check", "unlimitedQuota": True}, jwt=jwt)
assert status in (200, 201), tok
key = tok["key"]
token_id = tok["token"]["id"]

chat_body = {
    "model": "Qwen3.8 27B",
    "messages": [{"role": "user", "content": "你好"}],
    "max_tokens": 16,
}

try:
    status, models = req("GET", "/tide/v1/models", key=key)
    print("tide models:", status, [m["id"] for m in (models or {}).get("data", [])])

    status, body = req("POST", "/tide/v1/chat/completions", chat_body, key=key)
    print("tide chat:", status, (body or {}).get("usage"))
    tide_log = sql(f"select quota||'|'||channel_id from logs where token_id={token_id} order by id desc limit 1")
    print("tide log quota|channel:", tide_log)
    status, after_tide = api("GET", "/user/plan", jwt=jwt)
    print("plan after tide:", after_tide)

    quota_mid = int(sql(f"select quota from users where id={user_id}"))
    status, body = req("POST", "/v1/chat/completions", chat_body, key=key)
    print("v1 chat:", status, (body or {}).get("usage"))
    v1_charged = quota_mid - int(sql(f"select quota from users where id={user_id}"))
    status, after_v1 = api("GET", "/user/plan", jwt=jwt)
    print("v1 charged quota:", v1_charged, "| plan after v1:", after_v1)

    status, body = req("POST", "/tide/v1/chat/completions",
                       {**chat_body, "model": "openai/gpt-oss-120b"}, key=key)
    err = (body or {}).get("error", {})
    print("tide other model:", status, err.get("code"), err.get("message"))
finally:
    sql(f"update plan_daily_usages set tokens_used={initial_used} where user_id={user_id} and model_name='Qwen3.8 27B'")
    sql(f"delete from logs where token_id={token_id}")
    api("DELETE", f"/user/token/{token_id}", jwt=jwt)
    charged = quota_before - int(sql(f"select quota from users where id={user_id}"))
    if charged > 0:
        sql(f"update users set quota=quota+{charged}, used_quota=greatest(used_quota-{charged},0) where id={user_id}")
    print("refunded:", charged)
    print("plan restored:", api("GET", "/user/plan", jwt=jwt)[1])
    print("quota now:", sql(f"select quota from users where id={user_id}"))