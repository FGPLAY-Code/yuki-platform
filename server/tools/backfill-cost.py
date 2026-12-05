import json
import urllib.request

env = {}
with open("/opt/yuki-platform/.env", encoding="utf-8") as handle:
    for line in handle:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key] = value.strip().strip('"').strip("'")

BASE = "http://127.0.0.1:18080/api"


def call(path, data=None, token=None):
    method = "POST" if data is not None else "GET"
    body = json.dumps(data).encode() if data is not None else None
    request = urllib.request.Request(BASE + path, data=body, method=method)
    request.add_header("Content-Type", "application/json")
    if token:
        request.add_header("Authorization", "Bearer " + token)
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


login = call(
    "/user/login",
    {"account": "root", "password": env["INIT_ROOT_PASSWORD"]},
)
token = login["accessToken"]
items = call("/admin/pricing", token=token)["items"]

updated = 0
for item in items:
    if item.get("costModelRatio") is not None:
        continue
    call(
        "/admin/pricing",
        {
            "modelName": item["modelName"],
            "modelRatio": item["modelRatio"],
            "completionRatio": item["completionRatio"],
            "quotaPerCall": item["quotaPerCall"],
            "enabled": item["enabled"],
            "costModelRatio": 0.0,
            "costCompletionRatio": 1.0,
        },
        token,
    )
    updated += 1

print("models updated:", updated)
summary = call("/admin/stats/margin?days=30", token=token)
print(
    "margin:",
    json.dumps(
        {key: summary[key] for key in ("days", "requests", "revenue", "cost", "margin", "marginRate")},
        ensure_ascii=False,
    ),
)
print("models:", len(summary["models"]))