#!/usr/bin/env python3
"""Read an authorized export locally; send only to your own Supabase endpoint."""
import argparse, csv, getpass, json, sqlite3, urllib.request, urllib.error
from pathlib import Path
from urllib.parse import urlparse

def load(path):
    p=Path(path)
    if p.suffix.lower() in (".sqlite",".sqlite3",".db"):
        with sqlite3.connect(p.resolve().as_uri()+"?mode=ro",uri=True) as db:
            rows=db.execute("SELECT n,body FROM state_chunks ORDER BY n").fetchall()
        return json.loads("".join(body for _,body in rows))
    if p.suffix.lower()==".csv":
        with p.open(encoding="utf-8-sig",newline="") as f:
            rows=list(csv.DictReader(f))
        return json.loads("".join(row["body"] for row in sorted(rows,key=lambda r:int(r["n"]))))
    d=json.loads(p.read_text(encoding="utf-8-sig"))
    if isinstance(d,list):
        return json.loads("".join(r["body"] for r in sorted(d,key=lambda r:int(r["n"]))))
    if isinstance(d.get("results"),list):
        return json.loads("".join(r["body"] for r in sorted(d["results"],key=lambda r:int(r["n"]))))
    return d.get("ledger",d)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("file",help="原 SQLite 或 Data Studio 匯出的 state_chunks CSV/JSON")
    parser.add_argument("endpoint",help="https://PROJECT.supabase.co/functions/v1/hearthstone-backup")
    args=parser.parse_args()
    endpoint=args.endpoint.rstrip("/")
    u=urlparse(endpoint)
    if u.scheme!="https" or not u.hostname or not u.hostname.endswith(".supabase.co") or u.path!="/functions/v1/hearthstone-backup" or u.username or u.password or u.query or u.fragment:
        raise SystemExit("請使用自己的 Supabase HTTPS 專案端點")
    state=load(args.file)
    if not isinstance(state,dict) or state.get("version")!=1 or not isinstance(state.get("accounts"),dict):
        raise SystemExit("不是有效的交易所帳本")
    print("待移轉帳本：",state.get("month"),"帳號數",len(state["accounts"]),"成交數",len(state.get("trades",[])))
    if input("請確認原站已停止交易（輸入 原站已停止交易）：")!="原站已停止交易":
        raise SystemExit("取消匯入")
    key=getpass.getpass("備援管理金鑰（不會顯示）：")
    def post(path,body):
        data=json.dumps(body,ensure_ascii=False).encode()
        req=urllib.request.Request(endpoint+path,data=data,headers={"Content-Type":"application/json","X-Admin-Key":key},method="POST")
        try:
            with urllib.request.urlopen(req,timeout=60) as response:
                result=json.load(response)
            if not result.get("ok"):raise SystemExit("操作未成功")
            return result
        except urllib.error.HTTPError as error:
            print("操作失敗：HTTP",error.code)
            try: print(json.loads(error.read()).get("error",""))
            except Exception: pass
            raise SystemExit(1)
    post("/control/seed",{"mode":"migrated","ledger":state,"confirm":"原站已停止交易"})
    print("匯入成功，備援帳本仍待命。")
    if input("是否立即開放備援交易？（輸入 開放）：")=="開放":
        post("/control/enable",{"enabled":True,"confirm":"原站已停止交易"})
        print("備援交易已開放；不要同時恢復原交易所。")
if __name__=="__main__": main()
