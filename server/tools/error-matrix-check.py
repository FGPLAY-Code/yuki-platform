import os as _os
import sys as _sys

# 生产安全闸：这些脚本会改动生产数据/路由，必须显式确认后运行。
if _os.environ.get("YUKI_TOOLS_CONFIRM") != "1":
    _sys.exit("拒绝执行：该脚本会修改生产数据或路由。确认后用 YUKI_TOOLS_CONFIRM=1 重新运行。")

import http.client
import json
import subprocess
import time

HOST = "127.0.0.1"
PORT = 18080
env = {}
for line in open("/opt/yuki-platform/.env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        env[key] = value.strip().strip('"').strip("'")

tokens = []
demo_tokens = []
root_id = 0
before_quota = 0


def sql(query):
    result = subprocess.run(
        ["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc", query],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip())
    return result.stdout.strip()


def req(method, path, body=None, jwt=None, key=None, timeout=120, raw=False):
    conn = http.client.HTTPConnection(HOST, PORT, timeout=timeout)
    headers = {"Content-Type": "application/json"}
    if jwt:
        headers["Authorization"] = "Bearer " + jwt
    if key:
        headers["Authorization"] = "Bearer " + key
    if body is None:
        payload = None
    elif raw and isinstance(body, str):
        payload = body.encode()
    else:
        payload = json.dumps(body).encode()
    conn.request(method, path, payload, headers)
    resp = conn.getresponse()
    content = resp.read()
    try:
        data = json.loads(content) if content else None
    except ValueError:
        data = content.decode()[:120]
    result = (resp.status, dict(resp.getheaders()), data)
    conn.close()
    return result


def api(method, path, body=None, jwt=None):
    return req(method, "/api" + path, body, jwt=jwt)


def show(label, status, headers, data):
    code = data.get("error", {}).get("code") if isinstance(data, dict) else None
    message = data.get("error", {}).get("message") if isinstance(data, dict) else str(data)
    extra = ""
    if headers.get("Retry-After"):
        extra = " Retry-After=" + headers["Retry-After"]
    print(f"{label:28s} {status}  {str(code):22s} {message}{extra}")
    return code


status, _, login = api("POST", "/user/login", {"account": "root", "password": env["INIT_ROOT_PASSWORD"]})
assert status == 200, login
jwt = login["accessToken"]
root_id = login["user"]["id"]
_, _, me = api("GET", "/user/self", jwt=jwt)
before_quota = me["quota"]


def new_token(name, jwtoken=None, **kwargs):
    payload = {"name": name, "unlimitedQuota": True}
    payload.update(kwargs)
    status, _, data = api("POST", "/user/token", payload, jwtoken or jwt)
    assert status == 201, data
    (demo_tokens if jwtoken else tokens).append(data["token"]["id"])
    return data["key"]


def set_settings(values):
    return api("PUT", "/admin/settings", values, jwt)


key = new_token("err-matrix")
restricted_key = new_token("err-restricted", unlimitedQuota=False, remainQuota=100000, modelLimits=["glm-5.3"])
tiny_key = new_token("err-tiny", unlimitedQuota=False, remainQuota=1)
demo_jwt = None

chat = {"model": "Qwen3.8-27B", "messages": [{"role": "user", "content": "hi"}], "max_tokens": 8}

try:
    show("no api key", *req("POST", "/v1/chat/completions", chat))
    show("bad api key", *req("POST", "/v1/chat/completions", chat, key="sk-invalid"))
    show("bad json", *req("POST", "/v1/chat/completions", "{", key=key, raw=True))
    show("unknown model", *req("POST", "/v1/chat/completions", {**chat, "model": "no-such-model"}, key=key))
    show("model not allowed", *req("POST", "/v1/chat/completions", chat, key=restricted_key))
    show("quota insufficient", *req("POST", "/v1/chat/completions", {**chat, "max_tokens": 64}, key=tiny_key))

    # 并发 1：流式占位期间第二个请求应 429
    set_settings({"concurrency_user": "1"})
    time.sleep(6)
    stream_body = {**chat, "max_tokens": 512, "stream": True}
    conn = http.client.HTTPConnection(HOST, PORT, timeout=120)
    conn.request(
        "POST",
        "/v1/chat/completions",
        json.dumps(stream_body).encode(),
        {"Content-Type": "application/json", "Authorization": "Bearer " + key},
    )
    stream_resp = conn.getresponse()
    print(f"{'stream #1 started':28s} {stream_resp.status}")
    status, headers, data = req("POST", "/v1/chat/completions", chat, key=key, timeout=30)
    show("concurrent #2", status, headers, data)
    stream_resp.read()
    conn.close()
    time.sleep(0.5)
    show("after stream release", *req("POST", "/v1/chat/completions", chat, key=key))

    # 不限制每分钟请求数：65 次串行请求约 30s，旧版 60/min 限流会在第 61 次左右返回 429。
    # 上游自身可能返回 502/超时，这里只断言平台不再返回 429。
    body = {"model": "openai/gpt-oss-20b", "messages": [{"role": "user", "content": "hi"}], "max_tokens": 1}
    started = time.time()
    codes = []
    for _ in range(65):
        codes.append(req("POST", "/v1/chat/completions", body, key=key)[0])
    elapsed = time.time() - started
    print(f"{'65 sequential requests':28s} 429={codes.count(429)} upstream_errors={sum(1 for c in codes if c == 502)} in {elapsed:.1f}s")
    set_settings({"concurrency_user": "1"})
    time.sleep(6)

    # 维护模式（非管理员账号才会被 503 拦截）
    demo_jwt = None
    status, _, demo_login = api("POST", "/user/login", {"account": "Demo", "password": "123456"})
    if status == 200:
        demo_jwt = demo_login["accessToken"]
        demo_key = new_token("err-demo", demo_jwt, unlimitedQuota=False, remainQuota=100000)
        set_settings({"maintenance_mode": "true"})
        show("maintenance mode", *req("POST", "/v1/chat/completions", chat, key=demo_key))
        set_settings({"maintenance_mode": "false"})
    else:
        print(f"{'maintenance mode':28s} skipped (Demo login failed: {status})")

    show("unknown route", *req("POST", "/v1/nope", {}, key=key))
finally:
    set_settings({"concurrency_user": "1", "maintenance_mode": "false"})
    for token_id in tokens:
        api("DELETE", f"/user/token/{token_id}", jwt=jwt)
    for token_id in demo_tokens:
        api("DELETE", f"/user/token/{token_id}", jwt=demo_jwt)
    if tokens or demo_tokens:
        ids = ",".join(str(t) for t in tokens + demo_tokens)
        sql("DELETE FROM logs WHERE token_id IN (%s)" % ids)
    _, _, after = api("GET", "/user/self", jwt=jwt)
    refund = before_quota - after["quota"]
    if refund > 0:
        sql("UPDATE users SET quota = quota + %d WHERE id = %d" % (refund, root_id))
        print(f"cleanup: refunded {refund} quota, removed test logs/tokens")
    else:
        print("cleanup: removed test logs/tokens, no quota refund needed")