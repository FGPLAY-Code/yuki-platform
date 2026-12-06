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

plan_before = api("GET", "/user/plan", jwt=jwt)[1]["usedTokens"]
quota_before = int(sql(f"select quota from users where id={user_id}"))

chat = {"model": "Qwen3.8 27B", "messages": [{"role": "user", "content": "hi"}], "max_tokens": 8}


def call(path, key, body=None):
    return req("POST", path, body or chat, key=key)


def code(body):
    return ((body or {}).get("error") or {}).get("code") if isinstance(body, dict) else None


ids = []
try:
    status, tok = api("POST", "/user/token", {"name": "key-sync", "unlimitedQuota": True}, jwt=jwt)
    key = tok["key"]
    ids.append(tok["token"]["id"])
    s1, b1 = call("/v1/chat/completions", key)
    s2, b2 = call("/tide/v1/chat/completions", key)
    print("same key  /v1:", s1, code(b1), "| /tide/v1:", s2, code(b2))

    status, tok2 = api("POST", "/user/token", {
        "name": "key-sync-limited",
        "unlimitedQuota": True,
        "modelLimits": ["openai/gpt-oss-120b"],
    }, jwt=jwt)
    limited_key = tok2["key"]
    ids.append(tok2["token"]["id"])
    s3, b3 = call("/tide/v1/chat/completions", limited_key)
    s4, b4 = call("/v1/chat/completions", limited_key)
    print("limited key /tide/v1:", s3, code(b3), "| /v1:", s4, code(b4))

    api("DELETE", f"/user/token/{ids[0]}", jwt=jwt)
    s5, b5 = call("/v1/chat/completions", key)
    s6, b6 = call("/tide/v1/chat/completions", key)
    print("revoked key /v1:", s5, code(b5), "| /tide/v1:", s6, code(b6))
finally:
    for tid in ids:
        api("DELETE", f"/user/token/{tid}", jwt=jwt)
    sql(f"update plan_daily_usages set tokens_used={plan_before} where user_id={user_id} and model_name='Qwen3.8 27B'")
    sql(f"delete from logs where token_id in ({','.join(str(i) for i in ids)})")
    charged = quota_before - int(sql(f"select quota from users where id={user_id}"))
    if charged > 0:
        sql(f"update users set quota=quota+{charged}, used_quota=greatest(used_quota-{charged},0) where id={user_id}")
    print("refunded:", charged, "| plan restored:", api("GET", "/user/plan", jwt=jwt)[1]["usedTokens"])