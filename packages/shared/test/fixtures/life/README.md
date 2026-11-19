# 生活資訊回應樣本

依各來源官方文件與公開範例的結構整理（2026-11-19）。雲端開發環境連不到這些網域，**不是實際錄到的回應**；
實機驗證連線後，請用真實回應覆蓋同名檔案並重跑 `npm test -w @home/shared`。

| 檔案 | 來源 |
|---|---|
| open-meteo-forecast.json | https://open-meteo.com/en/docs |
| tdx-tra-od.json | TDX v3 Rail/TRA/DailyTrainTimetable/OD |
| tdx-thsr-od.json | TDX v2 Rail/THSR/DailyTimetable/OD |
| tdx-bus-eta.json | TDX v2 Bus/EstimatedTimeOfArrival（$select 後） |
| tdx-token.json | TDX openid-connect token |
| cpc-sixtypeoillistprice.json | 中油 vipmbr.cpc.com.tw/opendata/sixtypeoillistprice |
| cwa-w-c0033-001.json | 氣象署 W-C0033-001（欄位未確認，寬鬆解析） |
