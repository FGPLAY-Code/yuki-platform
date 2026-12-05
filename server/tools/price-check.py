import json
import math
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
        raw = resp.read()
        return (json.loads(raw) if raw else None)


login = call(API + "/user/login", {"account": "root", "password": env["INIT_ROOT_PASSWORD"]})
jwt = login["accessToken"]

# 清理历史测试 Key
for item in call(API + "/user/token", token=jwt)["items"]:
    if item["name"] in ("price-check", "billing-check", "billing-tiny", "quota-zero"):
        call(API + f"/user/token/{item['id']}", token=jwt, method="DELETE")

pricing = {p["modelName"]: p for p in call(API + "/admin/pricing", token=jwt)["items"]}
created = call(API + "/user/token", {"name": "price-check", "unlimitedQuota": True}, jwt)
key = created["key"]

models = ["glm-5.3-flash", "DeepSeek-V4.1-Flash", "kimi-k3", "step-5"]

print(f"{'model':22s} {'prompt':>6s} {'compl':>5s} {'ratio':>8s} {'compR':>6s} {'expect':>6s} {'actual':>6s} {'USD':>10s} {'listUSD':>10s}")
try:
    prev = call(API + "/user/self", token=jwt)["quota"]
    for name in models:
        body = json.dumps({
            "model": name,
            "messages": [{"role": "user", "content": "Reply with exactly: pong"}],
            "max_tokens": 8,
        }).encode()
        req = urllib.request.Request(ROOT + "/v1/chat/completions", data=body, method="POST")
        req.add_header("Content-Type", "application/json")
        req.add_header("Authorization", "Bearer " + key)
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                payload = json.load(resp)
        except urllib.error.HTTPError as exc:
            print(f"{name:22s} HTTP {exc.code}: {exc.read().decode()[:80]}")
            continue
        usage = payload.get("usage") or {}
        prompt = usage.get("prompt_tokens", 0)
        completion = usage.get("completion_tokens", 0)
        p = pricing[name]
        expect = math.ceil(prompt * p["modelRatio"] + completion * p["modelRatio"] * p["completionRatio"])
        now = call(API + "/user/self", token=jwt)["quota"]
        actual = prev - now
        prev = now
        usd = actual / 500_000
        list_usd = (prompt * p["modelRatio"] * 2 + completion * p["modelRatio"] * p["completionRatio"] * 2) / 1_000_000
        print(f"{name:22s} {prompt:6d} {completion:5d} {p['modelRatio']:8.4f} {p['completionRatio']:6.2f} {expect:6d} {actual:6d} {usd:10.7f} {list_usd:10.7f}")
finally:
    call(API + f"/user/token/{created['token']['id']}", token=jwt, method="DELETE")
    print("test token deleted")