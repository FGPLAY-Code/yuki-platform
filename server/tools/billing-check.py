import json
import urllib.error
import urllib.request

env = {}
for line in open("/opt/yuki-platform/.env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        env[key] = value.strip().strip('"').strip("'")

API = "http://127.0.0.1:18080/api"
ROOT = "http://127.0.0.1:18080"


def call(url, data=None, token=None, method=None):
    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(
        url, data=body, method=method or ("POST" if data is not None else "GET")
    )
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    with urllib.request.urlopen(req, timeout=120) as resp:
        payload = resp.read()
        return (json.loads(payload) if payload else None), dict(resp.headers)


def call_raw(url, data, key):
    body = json.dumps(data).encode()
    req = urllib.request.Request(url, data=body, method="POST")
    req.add_header("Content-Type", "application/json")
    req.add_header("Authorization", "Bearer " + key)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            return resp.status, dict(resp.headers), resp.read().decode()
    except urllib.error.HTTPError as exc:
        return exc.code, dict(exc.headers), exc.read().decode()


login, _ = call(API + "/user/login", {"account": "root", "password": env["INIT_ROOT_PASSWORD"]})
jwt = login["accessToken"]

# 清理上一次失败运行可能遗留的测试 Key。
existing, _ = call(API + "/user/token", token=jwt)
for item in existing["items"]:
    if item["name"] in ("billing-check", "billing-tiny"):
        call(API + f"/user/token/{item['id']}", token=jwt, method="DELETE")

before, _ = call(API + "/user/self", token=jwt)
print("before: quota=%d used=%d requests=%d" % (before["quota"], before["usedQuota"], before["requestCount"]))

created, _ = call(
    API + "/user/token",
    {"name": "billing-check", "unlimitedQuota": False, "remainQuota": 100000},
    jwt,
)
key, tid = created["key"], created["token"]["id"]
print("token created: remain=%d unlimited=%s" % (created["token"]["remainQuota"], created["token"]["unlimitedQuota"]))

try:
    # 1) 非流式
    status, headers, raw = call_raw(
        ROOT + "/v1/chat/completions",
        {
            "model": "openai/gpt-oss-20b",
            "messages": [{"role": "user", "content": "Reply with exactly: pong"}],
            "max_tokens": 8,
        },
        key,
    )
    body = json.loads(raw)
    print("\n[non-stream] status=%d usage=%s remaining=%s" % (
        status, body.get("usage"), headers.get("X-Yuki-Quota-Remaining")))

    # 2) 流式
    status, headers, raw = call_raw(
        ROOT + "/v1/chat/completions",
        {
            "model": "openai/gpt-oss-20b",
            "messages": [{"role": "user", "content": "Reply with exactly: pong"}],
            "max_tokens": 8,
            "stream": True,
        },
        key,
    )
    usage = None
    done = False
    for line in raw.splitlines():
        if line.startswith("data: "):
            payload = line[6:].strip()
            if payload == "[DONE]":
                done = True
                continue
            try:
                chunk = json.loads(payload)
            except ValueError:
                continue
            if chunk.get("usage"):
                usage = chunk["usage"]
    print("[stream] status=%d done=%s usage=%s remaining(pre-settle)=%s" % (
        status, done, usage, headers.get("X-Yuki-Quota-Remaining")))

    # 3) 余额不足（token 限额 1）
    tiny, _ = call(
        API + "/user/token",
        {"name": "billing-tiny", "unlimitedQuota": False, "remainQuota": 1},
        jwt,
    )
    try:
        status, _, raw = call_raw(
            ROOT + "/v1/chat/completions",
            {
                "model": "openai/gpt-oss-20b",
                "messages": [{"role": "user", "content": "hello"}],
                "max_tokens": 8,
            },
            tiny["key"],
        )
        print("[insufficient] status=%d body=%s" % (status, raw[:160]))
    finally:
        call(API + f"/user/token/{tiny['token']['id']}", token=jwt, method="DELETE")
finally:
    call(API + f"/user/token/{tid}", token=jwt, method="DELETE")

after, _ = call(API + "/user/self", token=jwt)
print("\nafter: quota=%d used=%d requests=%d" % (after["quota"], after["usedQuota"], after["requestCount"]))
print("delta: quota=%d used=%d requests=%d" % (
    after["quota"] - before["quota"], after["usedQuota"] - before["usedQuota"],
    after["requestCount"] - before["requestCount"]))
print("tokens cleaned")