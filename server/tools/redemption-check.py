import os as _os
import sys as _sys

# 生产安全闸：这些脚本会改动生产数据/路由，必须显式确认后运行。
if _os.environ.get("YUKI_TOOLS_CONFIRM") != "1":
    _sys.exit("拒绝执行：该脚本会修改生产数据或路由。确认后用 YUKI_TOOLS_CONFIRM=1 重新运行。")

import json
import subprocess
import urllib.error
import urllib.request

API = "http://127.0.0.1:18080/api"
env = {}
for line in open("/opt/yuki-platform/.env", encoding="utf-8"):
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        env[key] = value.strip().strip('"').strip("'")

created_batches = []
redeemed_quota = 0
root_id = 0


def call(url, data=None, token=None, method=None):
    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(
        url, data=body, method=method or ("POST" if data is not None else "GET")
    )
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read()
            return resp.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as exc:
        raw = exc.read()
        return exc.code, (json.loads(raw) if raw else None)


def sql(query):
    result = subprocess.run(
        ["sudo", "-u", "postgres", "psql", "-d", "yuki_platform", "-tAc", query],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip())
    return result.stdout.strip()


status, login = call(API + "/user/login", {"account": "root", "password": env["INIT_ROOT_PASSWORD"]})
assert status == 200, login
jwt = login["accessToken"]
root_id = login["user"]["id"]
_, me = call(API + "/user/self", token=jwt)
before = me["quota"]
print("balance before:", before)

try:
    # 1) 生成 3 张 $0.01 卡密
    status, batch = call(
        API + "/admin/redemption",
        {"amountUsd": 0.01, "count": 3, "expiresInDays": 7, "note": "e2e-card-test"},
        jwt,
    )
    assert status == 201, batch
    created_batches.append(batch["batchNo"])
    codes = batch["codes"]
    print("batch:", batch["batchNo"], "quota/each:", batch["quota"], "codes:", len(codes))

    # 2) 正常兑换第一张
    status, result = call(API + "/user/redemption", {"code": codes[0]}, jwt)
    print("[redeem ok] status:", status, "quota:", result.get("quota"), "balance:", result.get("balance"))
    assert status == 200 and result["balance"] == before + batch["quota"]
    redeemed_quota += result["quota"]

    # 3) 重复兑换
    status, body = call(API + "/user/redemption", {"code": codes[0]}, jwt)
    print("[reuse] status:", status, "code:", body.get("error", {}).get("code"), "msg:", body.get("error", {}).get("message"))

    # 4) 不存在的卡密
    status, body = call(API + "/user/redemption", {"code": "YUKI-INVALID-CODE-0000"}, jwt)
    print("[invalid] status:", status, "code:", body.get("error", {}).get("code"), "msg:", body.get("error", {}).get("message"))

    # 5) 过期卡密：生成 1 张后把过期时间改到过去
    status, batch2 = call(
        API + "/admin/redemption",
        {"amountUsd": 0.02, "count": 1, "expiresInDays": 1, "note": "e2e-card-expiry"},
        jwt,
    )
    assert status == 201, batch2
    created_batches.append(batch2["batchNo"])
    sql("UPDATE redemptions SET expires_at = now() - interval '1 day' WHERE batch_no = '%s'" % batch2["batchNo"])
    status, body = call(API + "/user/redemption", {"code": batch2["codes"][0]}, jwt)
    print("[expired] status:", status, "msg:", body.get("error", {}).get("message"))
    expired_status = sql("SELECT status FROM redemptions WHERE batch_no = '%s'" % batch2["batchNo"])
    print("[expired] db status after redeem:", expired_status, "OK" if expired_status == "3" else "WRONG (expected 3)")

    # 6) 批次作废，再兑换未使用的卡密
    status, voided = call(
        API + "/admin/redemption/batch/%s/void" % batch["batchNo"], {}, jwt, method="POST"
    )
    print("[void batch] status:", status, "voided:", voided)
    status, body = call(API + "/user/redemption", {"code": codes[1]}, jwt)
    print("[voided redeem] status:", status, "msg:", body.get("error", {}).get("message"))

    # 7) 用户兑换记录 + 充值流水 + 批次统计
    _, mine = call(API + "/user/redemption", token=jwt)
    print("[my redemptions]", [(r["batchNo"], r["quota"], r["status"]) for r in mine["items"]])

    _, logs = call(API + "/user/log?type=1&page=1&pageSize=5", token=jwt)
    print("[recharge log]", [(l["quota"], l["content"]) for l in logs["items"]])

    _, batches = call(API + "/admin/redemption/batches", token=jwt)
    row = next((b for b in batches["items"] if b["batchNo"] == batch["batchNo"]), None)
    print("[batch stat]", row)

    # 8) 余额最终校验
    _, after = call(API + "/user/self", token=jwt)
    print("balance after:", after["quota"], "delta:", after["quota"] - before)
finally:
    # 清理测试卡密与充值记录，并把测试充值扣回，避免污染正式数据。
    for batch_no in created_batches:
        # 精确匹配流水内容，避免用 LIKE 模糊匹配误删其他批次的记录。
        sql("DELETE FROM logs WHERE type = 1 AND content = '兑换码充值 · 批次 %s'" % batch_no)
        sql("DELETE FROM redemptions WHERE batch_no = '%s'" % batch_no)
    if redeemed_quota:
        sql("UPDATE users SET quota = quota - %d WHERE id = %d" % (redeemed_quota, root_id))
    print("cleanup done: batches", created_batches, "reverted quota", redeemed_quota)
    _, final = call(API + "/user/self", token=jwt)
    print("balance final:", final["quota"])