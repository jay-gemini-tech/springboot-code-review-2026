# 2026 Spring Boot 資深後端面試：Code Review 14 大隱藏陷阱全解析

[![Netlify Status](https://img.shields.io/badge/Deployed%20on-Netlify-00C7B7?logo=netlify&logoColor=white)](https://springboot-code-review-2026.netlify.app)
[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/jay-gemini-tech/springboot-code-review-2026)

- 🔗 **線上互動網站**：https://springboot-code-review-2026.netlify.app
- 💻 **GitHub 原始碼**：https://github.com/jay-gemini-tech/springboot-code-review-2026

這是一個專為 **2026 年 Java 21+ / Spring Boot 3.4 資深後端工程師面試** 設計的互動式教學與 Code Review 實戰演練網站。以「K8s 多副本限時搶購下單與付款微服務」為情境，深度剖析一段看似能正常編譯、實則暗藏 **14 個線上致命事故與架構缺陷** 的 PR 程式碼。

## ✨ 網站核心特色

1. **互動式 PR Code Review 演練台**：
   - **挑戰練習模式**：隱藏解答，讓你在 130 行真實 PR 程式碼上親自點擊行號「插旗找碴」，即時統計得分並提供漸進式提示。
   - **解答透視模式**：高光標示全部 14 處陷阱區段，點擊程式碼行即可聯動跳轉至下方底層原理解析卡片。
2. **3 組底層原理互動狀態機模擬器**：
   - **Spring AOP 代理與回滾機制模擬器**：視覺化比較外部呼叫 vs `this.` 自我呼叫繞過 CGLIB Proxy，以及 `IOException`（預設不回滾直接 Commit！）vs `RuntimeException` 的差異。
   - **Java 21 Virtual Threads Pinning & HikariCP 耗盡模擬器**：模擬在 `synchronized` 與 `@Transactional` 內執行 3 秒外部 HTTP 呼叫時，Carrier Thread 被釘死（Pinning）且 10 條 DB 連線瞬間耗盡（TPS 崩跌至 5）的災難現場，並對比短交易拆分架構。
   - **K8s 4-Pod 併發超賣 vs 原子條件扣庫存模擬器**：動態演繹單機 `synchronized(this)` 在多 Pod 環境下如何把最後 1 件庫存賣成 `-3` 件，以及如何透過原子 SQL / Redis Lua 徹底根治。
3. **五大維度・14 大陷阱深度剖析（Before vs. After 對照）**：
   - 涵蓋 **交易邊界與 AOP**、**高併發與 Java 21 虛擬執行緒**、**資安與 PCI-DSS 合規**、**JPA 效能與資源管理**、**領域模型與冪等性設計**。
4. **完整生產級重構實作 & 萬人搶購架構演進藍圖**：
   - 完整展示重構後的 6 個 Spring Boot 3.4 生產級類別與 2026 面試官高頻追問 Q&A（含 JDK 24 JEP 491 演進、金流超時對帳補償、OSIV 關閉最佳實踐等）。

## 📂 專案結構

```text
.
├── .gitignore                 # 已排除 .netlify/ 等敏感或本地狀態檔
├── netlify.toml               # Netlify 部署與資安 Header 設定 (publish = "public")
├── README.md                  # 專案說明文件
└── public/                    # 靜態網站發布根目錄 (Zero-Build ES6+ 架構)
    ├── index.html             # 主頁面與五大教學互動區塊
    ├── css/
    │   └── styles.css         # IDE 深淺雙主題、響應式介面與模擬器動畫樣式
    └── js/
        ├── traps-data.js      # 原始 PR 程式碼與 14 大陷阱深度原理解析資料
        ├── refactored-code.js # 生產級重構多檔案程式碼與面試追問 Q&A
        ├── simulators.js      # 3 組底層執行期互動模擬器邏輯
        └── app.js             # 演練台互動計分、篩選器、複製與主題切換控制
```

## 🚀 本機快速預覽

專案採用零打包依賴（Zero-Build）現代標準前端技術，只需任一靜態伺服器即可啟動：

```bash
# 使用 Python 3 內建 HTTP Server
python -m http.server 8765 --directory public
```

接著開啟瀏覽器前往 `http://localhost:8765` 即可體驗。
