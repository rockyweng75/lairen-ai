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
| invoice.xml | 財政部 invoice.etax.nat.gov.tw/invoice.xml（RSS，description 結構未確認） |
| dgpa-nds-active.html／dgpa-nds-none.html | 人事總處 typh/daily/nds.html（表格結構未確認） |
| datagov-14718.json／dgpa-calendar-115.csv | data.gov.tw API v2 資料集 14718 與當年度 CSV（日期為示意） |
| fda-recall-62.json | 食藥署 data.fda.gov.tw opendata export 62 |
| open-meteo-air.json | https://open-meteo.com/en/docs/air-quality-api |
| tra-ods-list.html | 臺鐵資料開放平台 railway_schedule/JSON/list（2026-11-20 實際回應，只留兩列） |
| tra-ods-day.json | 臺鐵每日時刻表 20261120.json（實際回應，只留臺北→新竹各車種各一班、反向一班，停靠站只留 0980／1000／1020／1210；9999 為測試用的貨車） |
