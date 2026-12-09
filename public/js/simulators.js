// 三組底層執行期互動模擬器資料與渲染控制
const SIMULATORS = {
  aop: {
    title: 'Spring AOP 動態代理自我呼叫 & Checked Exception 回滾模擬',
    badLabel: '❌ 原始 PR（this 自我呼叫 + IOException）',
    goodLabel: '✅ 重構後（獨立 TxBean + 明確狀態機補償）',
    scenarios: {
      bad: {
        steps: [
          {
            activeNode: 0,
            nodeStates: ['active-ok', '', '', '', ''],
            metrics: [
              { label: '外層 Spring 交易狀態', value: 'NONE (未開啟)', pct: 10, color: '#f43f5e' },
              { label: '已扣減資料庫庫存', value: '尚未執行', pct: 0, color: '#64748b' },
              { label: '資料一致性風險', value: '待命', pct: 15, color: '#f59e0b' }
            ],
            log: '[Step 1] Controller 呼叫 orderServiceProxy.placeOrder(req)。因為 placeOrder() 沒標註 @Transactional，CGLIB Proxy 不開啟交易，直接委派給目標實例。'
          },
          {
            activeNode: 1,
            nodeStates: ['', 'bypassed', 'active-danger', '', ''],
            metrics: [
              { label: '外層 Spring 交易狀態', value: 'BYPASSED (代理被繞過!)', pct: 100, color: '#f43f5e' },
              { label: '已扣減資料庫庫存', value: '準備執行', pct: 25, color: '#f59e0b' },
              { label: '資料一致性風險', value: '高危：無交易保護', pct: 85, color: '#f43f5e' }
            ],
            log: '[Step 2] placeOrder 內部執行 createOrderAndPay(req) -> 等同於 this.createOrderAndPay()！繞過了外層 CGLIB Proxy 的 TransactionInterceptor，@Transactional 完全失效！'
          },
          {
            activeNode: 3,
            nodeStates: ['', 'bypassed', '', 'active-danger', ''],
            metrics: [
              { label: '外層 Spring 交易狀態', value: 'AUTO-COMMIT (各自獨立提交)', pct: 100, color: '#f43f5e' },
              { label: '已扣減資料庫庫存', value: '-1 (已永久 Commit!)', pct: 100, color: '#f43f5e' },
              { label: '訂單表寫入狀態', value: 'status = "PAID" (已 Commit!)', pct: 100, color: '#f43f5e' }
            ],
            log: '[Step 3] productRepository.save() 與 orderRepository.save() 各自開啟微交易並立刻 Auto-Commit！此時還沒刷卡，DB 裡訂單已經變成 PAID 且庫存已扣！'
          },
          {
            activeNode: 4,
            nodeStates: ['', 'bypassed', '', '', 'active-danger'],
            metrics: [
              { label: '外部金流扣款結果', value: 'paid = false (刷卡失敗)', pct: 100, color: '#f43f5e' },
              { label: 'IOException 回滾行為', value: 'NO ROLLBACK (預設不回滾!)', pct: 100, color: '#f43f5e' },
              { label: '最終帳務狀態', value: '🚨 沒收到錢卻出單扣庫存！', pct: 100, color: '#f43f5e' }
            ],
            log: '[Step 4] 金流回傳 false，拋出 Checked Exception (IOException)。雙重致命傷：(1) 本來就沒外層交易；(2) 就算有交易，Spring 預設遇到 IOException 也會照常 Commit！發生嚴重帳務虧損！'
          }
        ],
        nodes: [
          { title: '1. FlashSaleOrderController', sub: '呼叫 orderService.placeOrder(req)', tag: 'Entry' },
          { title: '2. Spring CGLIB TransactionInterceptor', sub: '攔截 @Transactional 開啟/回滾交易', tag: '遭 this. 繞過!' },
          { title: '3. FlashSaleOrderService.createOrderAndPay', sub: '內部自我呼叫 (Self-Invocation)', tag: '無外層交易' },
          { title: '4. Repository.save(product & PAID order)', sub: 'SimpleJpaRepository 預設獨立交易', tag: 'Auto-Commit!' },
          { title: '5. 金流失敗 throw new IOException()', sub: 'Checked Exception 預設不觸發 Rollback', tag: '🚨 髒資料定型' }
        ]
      },
      good: {
        steps: [
          {
            activeNode: 0,
            nodeStates: ['active-ok', '', '', '', ''],
            metrics: [
              { label: '目前交易邊界', value: 'Orchestrator (無長交易)', pct: 10, color: '#10b981' },
              { label: 'HikariCP 連線佔用', value: '0 / 10 (極低)', pct: 0, color: '#10b981' },
              { label: '資料一致性狀態', value: '安全受控', pct: 100, color: '#10b981' }
            ],
            log: '[Step 1] Controller 呼叫無交易的 FlashSaleOrderOrchestrator.placeOrder()，準備以「三段式短交易狀態機」編排流程。'
          },
          {
            activeNode: 1,
            nodeStates: ['', 'active-ok', 'active-ok', '', ''],
            metrics: [
              { label: '短交易 #1 耗時', value: '3.8 ms (透過 CGLIB Proxy)', pct: 18, color: '#10b981' },
              { label: '訂單初始狀態', value: 'PENDING_PAYMENT (預留庫存)', pct: 50, color: '#0ea5e9' },
              { label: 'HikariCP 連線狀態', value: 'Commit 後立即歸還連線池', pct: 10, color: '#10b981' }
            ],
            log: '[Step 2] 跨 Bean 呼叫 orderTxService.reserveStockAndCreatePendingOrder()，成功觸發 CGLIB Proxy！4ms 內完成原子預扣庫存與建立 PENDING_PAYMENT 訂單，隨即釋放 DB 連線。'
          },
          {
            activeNode: 3,
            nodeStates: ['', '', '', 'active-ok', ''],
            metrics: [
              { label: '外部金流 HTTP 呼叫期間 DB 連線', value: '0 條佔用！', pct: 0, color: '#10b981' },
              { label: '金流回應結果', value: 'DECLINED (餘額不足遭拒)', pct: 60, color: '#f59e0b' },
              { label: '準備執行動作', value: '觸發短交易 #2 補償回補', pct: 80, color: '#10b981' }
            ],
            log: '[Step 3] 在 DB 交易外部呼叫金流（耗時 2 秒期間完全不佔用任何 DB 連線）。金流回傳授權遭拒（DECLINED）。'
          },
          {
            activeNode: 4,
            nodeStates: ['', '', '', '', 'active-ok'],
            metrics: [
              { label: '短交易 #2 補償結果', value: '庫存 +1 已原子回補', pct: 100, color: '#10b981' },
              { label: '訂單最終狀態', value: 'PAYMENT_FAILED', pct: 100, color: '#10b981' },
              { label: '最終帳務與庫存一致性', value: '✅ 100% 精準一致', pct: 100, color: '#10b981' }
            ],
            log: '[Step 4] 呼叫 orderTxService.compensateFailedOrder()（標註 rollbackFor = Exception.class），3ms 內將訂單標記為 PAYMENT_FAILED 並把預扣庫存加回，系統零髒資料！'
          }
        ],
        nodes: [
          { title: '1. FlashSaleOrderOrchestrator (無 @Transactional)', sub: '負責編排短交易與外部網路呼叫', tag: 'Clean Entry' },
          { title: '2. OrderTransactionService Proxy (短交易 #1)', sub: '跨 Bean 呼叫，100% 經過 Spring AOP 代理', tag: 'Proxy Active' },
          { title: '3. 原子預扣庫存 + 建立 PENDING_PAYMENT', sub: '耗時 < 5ms，結束立即歸還 HikariCP 連線', tag: 'Fast Commit' },
          { title: '4. PaymentGatewayClient.charge() (無 DB 交易)', sub: '帶 4s Read Timeout 與 Idempotency-Key', tag: 'Zero DB Hold' },
          { title: '5. 短交易 #2 更新 PAID 或 compensate 回補庫存', sub: '@Transactional(rollbackFor = Exception.class)', tag: '✅ 帳務一致' }
        ]
      }
    }
  },

  vt: {
    title: 'Java 21 Virtual Threads Pinning 與 HikariCP 連線池雪崩模擬（500 併發搶購）',
    badLabel: '❌ 原始 PR（synchronized + 交易內 2.5s HTTP）',
    goodLabel: '✅ 重構後（無 synchronized + 交易外非阻塞卸載）',
    scenarios: {
      bad: {
        steps: [
          {
            activeNode: 0,
            nodeStates: ['active-ok', '', '', ''],
            metrics: [
              { label: '湧入虛擬執行緒 (Virtual Threads)', value: '500 條同時到達', pct: 75, color: '#0ea5e9' },
              { label: 'OS 載體執行緒釘死數 (Pinned Carriers)', value: '1 / 4 核開始釘死', pct: 25, color: '#f59e0b' },
              { label: 'HikariCP 活躍連線數 (上限 10)', value: '1 / 10', pct: 10, color: '#f59e0b' },
              { label: '單 Pod 實測吞吐量 (Throughput)', value: '準備崩跌...', pct: 15, color: '#f43f5e' }
            ],
            log: '[0.05s] 搶購開始！Tomcat 為 500 個併發請求瞬間建立 500 條輕量級 Virtual Threads。第 1 條進入 synchronized(this)...'
          },
          {
            activeNode: 1,
            nodeStates: ['', 'active-danger', '', ''],
            metrics: [
              { label: '湧入虛擬執行緒 (Virtual Threads)', value: '499 條卡在 Monitor 鎖外排隊', pct: 100, color: '#f43f5e' },
              { label: 'OS 載體執行緒釘死數 (Pinned Carriers)', value: 'PINNED! (無法 Unmount)', pct: 100, color: '#f43f5e' },
              { label: '單次鎖持有時間', value: '2,500 ms (等外部金流)', pct: 100, color: '#f43f5e' },
              { label: '單 Pod 實測吞吐量 (Throughput)', value: '🚨 0.4 TPS (完全串行化!)', pct: 3, color: '#f43f5e' }
            ],
            log: '[1.20s] 致命傷 1：在 JDK 21 中，Virtual Thread 在 synchronized 內呼叫阻塞 HTTP (2.5s) 會引發 Carrier Thread Pinning，底層 OS Thread 被死死釘住無法切換去服務其他請求！且 synchronized(this) 把單 Pod 所有結帳變成單執行緒排隊（1 / 2.5s = 0.4 TPS）！'
          },
          {
            activeNode: 2,
            nodeStates: ['', '', 'active-danger', ''],
            metrics: [
              { label: '若拿掉 synchronized 但保留大 @Transactional', value: '10 條連線瞬間佔滿', pct: 100, color: '#f43f5e' },
              { label: 'HikariCP 活躍連線數 (上限 10)', value: '10 / 10 (100% 耗盡!)', pct: 100, color: '#f43f5e' },
              { label: 'HikariCP 等待佇列 (Pending Threads)', value: '490 條等待 Timeout', pct: 100, color: '#f43f5e' },
              { label: '單 Pod 實測吞吐量 (Throughput)', value: '🚨 極限僅 4 ~ 5 TPS', pct: 5, color: '#f43f5e' }
            ],
            log: '[3.00s] 致命傷 2：就算只拿掉 synchronized，只要 2.5s 的金流 HTTP 還在 @Transactional 裡，10 條 HikariCP 連線在 10ms 內就被前 10 個請求借光並霸佔 2.5 秒（10 / 2.5s = 4 TPS）！'
          },
          {
            activeNode: 3,
            nodeStates: ['', '', '', 'active-danger'],
            metrics: [
              { label: '連線池等待超時 (30s connectionTimeout)', value: 'SQLTransientConnectionException', pct: 100, color: '#f43f5e' },
              { label: '連帶受害 API（查歷史訂單/商品頁）', value: '全面 500 Error 雪崩', pct: 100, color: '#f43f5e' },
              { label: 'HikariCP 活躍連線數', value: '10 / 10 卡死', pct: 100, color: '#f43f5e' },
              { label: '系統可用性 (Availability)', value: '0% (Pod 假死)', pct: 2, color: '#f43f5e' }
            ],
            log: '[30.0s] 全站雪崩！後續 490 個請求與全站其他唯讀查詢 API 皆因借不到 DB 連線集體拋出 HikariPool-1 - Connection is not available！'
          }
        ],
        nodes: [
          { title: '1. 500 併發請求進入 Virtual Threads', sub: 'spring.threads.virtual.enabled=true', tag: '500 VTs' },
          { title: '2. synchronized (this) 區塊內阻塞 I/O', sub: 'JDK 21 C++ Monitor Frame 阻止 Continuation yield', tag: '🚨 Carrier Pinned!' },
          { title: '3. @Transactional 持有 DB 連線等 2.5s 金流', sub: 'Little’s Law: 10 connections / 2.5s = 4 TPS', tag: '🚨 Pool 10/10 耗盡' },
          { title: '4. 級聯故障 (Cascading Failure)', sub: '全服務所有需要 DB 的 API 全部 Timeout 崩潰', tag: '503 Outage' }
        ]
      },
      good: {
        steps: [
          {
            activeNode: 0,
            nodeStates: ['active-ok', '', '', ''],
            metrics: [
              { label: '湧入虛擬執行緒 (Virtual Threads)', value: '500 條同時處理', pct: 75, color: '#10b981' },
              { label: 'OS 載體執行緒釘死數 (Pinned Carriers)', value: '0 / 4 (零釘死!)', pct: 0, color: '#10b981' },
              { label: 'HikariCP 活躍連線數 (上限 10)', value: '2 / 10 (充裕)', pct: 20, color: '#10b981' },
              { label: '單 Pod 實測吞吐量 (Throughput)', value: '高速運轉中', pct: 90, color: '#10b981' }
            ],
            log: '[0.01s] 500 條 Virtual Threads 進入無鎖的 Orchestrator。前幾條執行短交易 #1 預扣庫存，每筆僅佔用 DB 連線 3.5ms 即歸還！'
          },
          {
            activeNode: 1,
            nodeStates: ['', 'active-ok', '', ''],
            metrics: [
              { label: '短交易 #1 連線週轉率', value: '10 條連線每秒可處理 ~2,800 筆短交易', pct: 95, color: '#10b981' },
              { label: 'OS 載體執行緒釘死數 (Pinned Carriers)', value: '0 / 4 (自由調度)', pct: 0, color: '#10b981' },
              { label: 'HikariCP 活躍連線數 (上限 10)', value: '2 / 10', pct: 20, color: '#10b981' },
              { label: 'DB 鎖持有時間', value: '< 4 ms', pct: 8, color: '#10b981' }
            ],
            log: '[0.05s] 因為資料庫連線只借 3.5ms 就還回池中，10 條連線在 1 秒內就能輕鬆輪轉服務上千筆訂單建立！'
          },
          {
            activeNode: 2,
            nodeStates: ['', '', 'active-ok', ''],
            metrics: [
              { label: '等待金流 HTTP 中之 Virtual Threads', value: '500 條全部 Unmount 掛起於 Heap', pct: 80, color: '#0ea5e9' },
              { label: 'OS 載體執行緒釘死數 (Pinned Carriers)', value: '0 / 4 (CPU 閒置率 85%)', pct: 0, color: '#10b981' },
              { label: 'HTTP 等待期間佔用之 DB 連線', value: '0 / 10 (完全零佔用!)', pct: 0, color: '#10b981' },
              { label: '其他查詢 API 回應延遲', value: '4 ms (絲滑不受影響)', pct: 10, color: '#10b981' }
            ],
            log: '[0.10s ~ 2.50s] 500 條 Virtual Threads 透過 JDK HttpClient 發出金流請求後，全部優雅 Unmount（卸載）！4 條底層 OS Carrier Threads 完全空出來處理全站其他 API 請求，且期間佔用 0 條 DB 連線！'
          },
          {
            activeNode: 3,
            nodeStates: ['', '', '', 'active-ok'],
            metrics: [
              { label: '金流回應喚醒 (Mount & Finalize)', value: '500 筆全數於 ~2.52s 完成', pct: 100, color: '#10b981' },
              { label: 'OS 載體執行緒釘死數', value: '0 / 4', pct: 0, color: '#10b981' },
              { label: 'HikariCP 峰值連線數', value: '3 / 10 (極度健康)', pct: 30, color: '#10b981' },
              { label: '單 Pod 實測吞吐量提升', value: '✅ 從 4 TPS 暴增至 1,500+ TPS', pct: 100, color: '#10b981' }
            ],
            log: '[2.52s] 金流陸續回傳結果，JVM 自動將對應 Virtual Thread 重新 Mount 回 Carrier Thread，花 3ms 執行短交易 #2 更新為 PAID。完整發揮 Java 21 虛擬執行緒的真正威力！'
          }
        ],
        nodes: [
          { title: '1. 移除 synchronized，進入無鎖 Orchestrator', sub: '不阻擋虛擬執行緒平行度', tag: 'Lock-Free' },
          { title: '2. 短交易 #1 (< 4ms) 完成後立刻釋放 DB 連線', sub: '10 條 HikariCP 連線高速輪轉複用', tag: 'Pool Healthy' },
          { title: '3. 交易外呼叫 JDK HttpClient (優雅 Unmount)', sub: '2.5s 網路等待期間：0 Carrier Pinned、0 DB Connection', tag: '✅ Unmounted' },
          { title: '4. I/O 完成自動重新 Mount 執行短交易 #2', sub: '吞吐量提升超過 300 倍，其他 API 零受影響', tag: '✅ 1,500+ TPS' }
        ]
      }
    }
  },

  race: {
    title: 'K8s 4-Pod 分散式併發搶購「最後 1 件庫存」超賣模擬',
    badLabel: '❌ 原始 PR（synchronized(this) + 讀改寫 save）',
    goodLabel: '✅ 重構後（單條 SQL 原子條件扣減 stock >= :qty）',
    scenarios: {
      bad: {
        steps: [
          {
            activeNode: 0,
            nodeStates: ['active-ok', '', '', ''],
            metrics: [
              { label: 'PostgreSQL 當前實際庫存 (stock)', value: '1 件 (最後一件!)', pct: 25, color: '#0ea5e9' },
              { label: '同時抵達 K8s Service 的搶購請求', value: '4 筆 (分配至 Pod 1~4)', pct: 100, color: '#f59e0b' },
              { label: '已成立訂單數', value: '0 筆', pct: 0, color: '#64748b' }
            ],
            log: '[T+0ms] 限量商品只剩最後 1 件！4 位買家在同一毫秒按下結帳，K8s LoadBalancer 將 4 個請求分別轉發給 Pod-1、Pod-2、Pod-3、Pod-4。'
          },
          {
            activeNode: 1,
            nodeStates: ['', 'active-danger', '', ''],
            metrics: [
              { label: '4 個 Pod 的 synchronized(this) 攔截數', value: '0 筆被擋！(各自鎖各自的 JVM)', pct: 100, color: '#f43f5e' },
              { label: '4 個 Pod 同時執行 SELECT stock 讀到值', value: '全部讀到 stock = 1', pct: 100, color: '#f43f5e' },
              { label: 'if (product.getStock() < 1) 檢查結果', value: '4 個 Pod 全部通過檢查！', pct: 100, color: '#f43f5e' }
            ],
            log: '[T+2ms] synchronized(this) 只能鎖住同一個 Pod 記憶體內的物件！4 個獨立 Pod 同時進入區塊，同時對 DB 執行 findById()，全部讀到 stock = 1！'
          },
          {
            activeNode: 2,
            nodeStates: ['', '', 'active-danger', ''],
            metrics: [
              { label: '4 個 Pod 各自在記憶體計算 1 - 1', value: '全部執行 UPDATE stock = 0', pct: 100, color: '#f43f5e' },
              { label: '實際建立並刷卡成功的訂單數', value: '🚨 4 張已付款訂單！', pct: 100, color: '#f43f5e' },
              { label: '真實物理庫存缺口', value: '🚨 -3 件（嚴重超賣 3 件！）', pct: 100, color: '#f43f5e' }
            ],
            log: '[T+6ms] Lost Update（遺失更新）發生！4 個 Pod 都把 stock 設成 0 寫回 DB（DB 表面看起來是 0，但實際上已經收了 4 個人的錢、開出 4 張 PAID 訂單），營運團隊必須賠款道歉！'
          }
        ],
        nodes: [
          { title: '1. K8s Ingress 負載均衡分流至 4 個 Pod', sub: 'User A->Pod1, User B->Pod2, User C->Pod3, User D->Pod4', tag: '4 Replicas' },
          { title: '2. 各 Pod 檢查本地 synchronized(this) 並 findById', sub: 'JVM 本地鎖跨 Pod 完全無效，4 台同時讀出 stock = 1', tag: '🚨 全部讀到 1' },
          { title: '3. Check-Then-Act 覆寫 productRepository.save()', sub: '4 台皆把 stock=0 寫回 DB，並各自刷卡建立 PAID 訂單', tag: '🚨 超賣 3 件!' }
        ]
      },
      good: {
        steps: [
          {
            activeNode: 0,
            nodeStates: ['active-ok', '', ''],
            metrics: [
              { label: 'PostgreSQL 當前實際庫存 (stock)', value: '1 件 (最後一件!)', pct: 25, color: '#0ea5e9' },
              { label: '同時抵達 K8s Service 的搶購請求', value: '4 筆 (分配至 Pod 1~4)', pct: 100, color: '#0ea5e9' },
              { label: 'JVM 本地鎖使用量', value: '0 (完全無鎖)', pct: 0, color: '#10b981' }
            ],
            log: '[T+0ms] 同樣 4 個請求同時抵達 Pod 1~4，不依賴任何 JVM 本地 synchronized，直接發送原子條件更新 SQL。'
          },
          {
            activeNode: 1,
            nodeStates: ['', 'active-ok', ''],
            metrics: [
              { label: 'Pod-1 執行 UPDATE ... WHERE stock >= 1', value: 'updatedRows = 1 (搶購成功!)', pct: 100, color: '#10b981' },
              { label: 'PostgreSQL 最新實際庫存 (stock)', value: '0 件', pct: 0, color: '#10b981' },
              { label: 'Pod-2, Pod-3, Pod-4 取得的 updatedRows', value: 'updatedRows = 0 (條件不符)', pct: 100, color: '#10b981' }
            ],
            log: '[T+3ms] PostgreSQL 在執行 UPDATE 語句時會自動對該 product 資料列加微秒級排他鎖（Row Lock）並重新評估 WHERE 條件：Pod-1 將 stock 從 1 扣為 0（回傳 1）；緊接著 Pod 2~4 重新評估 stock >= 1 為 false，直接回傳 updatedRows = 0！'
          },
          {
            activeNode: 2,
            nodeStates: ['', '', 'active-ok'],
            metrics: [
              { label: '成功進入金流扣款的訂單數', value: '✅ 精準 1 張 (Pod-1)', pct: 100, color: '#10b981' },
              { label: '被立即攔截回傳「已售罄」的請求', value: '✅ 3 筆 (未誤刷任何信用卡)', pct: 100, color: '#10b981' },
              { label: '超賣數量', value: '0 件 (100% 執行緒與跨節點安全)', pct: 100, color: '#10b981' }
            ],
            log: '[T+4ms] Pod 2~4 看到 updatedRows == 0 立刻拋出 OutOfStockException 回傳「商品已售罄」，根本不會走到後面刷卡步驟；唯有搶贏的 Pod-1 繼續完成付款。跨 N 個 Pod 永遠零超賣！'
          }
        ],
        nodes: [
          { title: '1. K8s 4 個 Pod 同時接收搶購請求', sub: '無 synchronized，高併發直通短交易', tag: '4 Replicas' },
          { title: '2. UPDATE products SET stock = stock - 1 WHERE id=:id AND stock >= 1', sub: '由資料庫引擎保證單一陳述式（Atomic Statement）列級串行評估', tag: 'DB Atomic Lock' },
          { title: '3. 依 updatedRows (1 vs 0) 決定放行或快速失敗', sub: 'Pod-1 (1 row) 建立訂單；Pod 2~4 (0 rows) 秒回售罄不刷卡', tag: '✅ 零超賣!' }
        ]
      }
    }
  }
};

window.SB2026 = window.SB2026 || {};
window.SB2026.initSimulators = function initSimulators() {
  const stage = document.getElementById('simulatorStage');
  const tabBtns = document.querySelectorAll('.sim-tab');

  let currentSimKey = 'aop';
  let currentScenario = 'bad';
  let currentStepIdx = 0;

  function renderStage() {
    const sim = SIMULATORS[currentSimKey];
    const scenarioData = sim.scenarios[currentScenario];
    const step = scenarioData.steps[currentStepIdx];
    const totalSteps = scenarioData.steps.length;

    const nodesHtml = scenarioData.nodes
      .map((node, idx) => {
        const stClass = step.nodeStates[idx] || '';
        return `
          <div class="sim-node ${stClass}">
            <div>
              <div class="sim-node-title">${node.title}</div>
              <div class="sim-node-sub">${node.sub}</div>
            </div>
            <span class="sim-status-tag">${node.tag}</span>
          </div>
        `;
      })
      .join('');

    const metricsHtml = step.metrics
      .map(
        (m) => `
          <div class="metric-row">
            <div class="metric-head">
              <span>${m.label}</span>
              <strong style="color: ${m.color}">${m.value}</strong>
            </div>
            <div class="meter-bar">
              <div class="meter-fill" style="width: ${m.pct}%; background-color: ${m.color}"></div>
            </div>
          </div>
        `
      )
      .join('');

    stage.innerHTML = `
      <div class="sim-top-bar">
        <div class="sim-scenario-toggle" role="group" aria-label="切換錯誤或修復架構">
          <button type="button" class="sim-mode-pill ${currentScenario === 'bad' ? 'active-bad' : ''}" data-scen="bad">
            ${sim.badLabel}
          </button>
          <button type="button" class="sim-mode-pill ${currentScenario === 'good' ? 'active-good' : ''}" data-scen="good">
            ${sim.goodLabel}
          </button>
        </div>

        <div class="sim-controls">
          <button type="button" class="btn btn-sm btn-ghost" id="simPrevBtn" ${currentStepIdx === 0 ? 'disabled' : ''}>
            ◀ 上一步
          </button>
          <button type="button" class="btn btn-sm btn-primary" id="simNextBtn">
            ${currentStepIdx < totalSteps - 1 ? `下一步 (${currentStepIdx + 1}/${totalSteps}) ▶` : '🔄 重新推演 (已完成)'}
          </button>
        </div>
      </div>

      <div class="sim-grid">
        <div class="sim-pipeline">
          ${nodesHtml}
        </div>
        <div class="sim-metrics-panel">
          ${metricsHtml}
          <div class="sim-log-box">${step.log}</div>
        </div>
      </div>
    `;

    stage.querySelectorAll('.sim-mode-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentScenario = btn.dataset.scen;
        currentStepIdx = 0;
        renderStage();
      });
    });

    const prevBtn = document.getElementById('simPrevBtn');
    const nextBtn = document.getElementById('simNextBtn');

    prevBtn.addEventListener('click', () => {
      if (currentStepIdx > 0) {
        currentStepIdx--;
        renderStage();
      }
    });

    nextBtn.addEventListener('click', () => {
      if (currentStepIdx < totalSteps - 1) {
        currentStepIdx++;
      } else {
        currentStepIdx = 0;
      }
      renderStage();
    });
  }

  tabBtns.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabBtns.forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      currentSimKey = tab.dataset.sim;
      currentScenario = 'bad';
      currentStepIdx = 0;
      renderStage();
    });
  });

  renderStage();
}
