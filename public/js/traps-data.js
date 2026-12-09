// 原始待審查 PR 程式碼（完整逐行對應）
window.SB2026 = window.SB2026 || {};
window.SB2026.PR_CODE_LINES = [
  'package com.example.shop.order;',
  '',
  'import jakarta.persistence.*;',
  'import lombok.Data;',
  'import lombok.extern.slf4j.Slf4j;',
  'import org.springframework.beans.factory.annotation.Autowired;',
  'import org.springframework.http.ResponseEntity;',
  'import org.springframework.transaction.annotation.Transactional;',
  'import org.springframework.web.bind.annotation.*;',
  'import org.springframework.web.client.RestClient;',
  '',
  'import java.io.IOException;',
  'import java.time.LocalDateTime;',
  'import java.util.*;',
  'import java.util.concurrent.CompletableFuture;',
  '',
  '@RestController',
  '@RequestMapping("/api/v1/orders")',
  'public class FlashSaleOrderController {',
  '',
  '    @Autowired',
  '    private FlashSaleOrderService orderService;',
  '',
  '    // 1. 建立搶購訂單並扣款',
  '    @PostMapping("/checkout")',
  '    public ResponseEntity<OrderEntity> checkout(@RequestBody CheckoutRequest request) throws Exception {',
  '        OrderEntity order = orderService.placeOrder(request);',
  '        return ResponseEntity.ok(order);',
  '    }',
  '',
  '    // 2. 查詢使用者的歷史訂單（支援動態排序）',
  '    @GetMapping("/history")',
  '    public List<OrderSummaryDto> getHistory(',
  '            @RequestParam Long userId,',
  '            @RequestParam(defaultValue = "created_at DESC") String sortBy) {',
  '        return orderService.getUserOrderHistory(userId, sortBy);',
  '    }',
  '}',
  '',
  '// =========================================================================',
  '',
  '@Slf4j',
  '@org.springframework.stereotype.Service',
  'class FlashSaleOrderService {',
  '',
  '    @Autowired',
  '    private ProductRepository productRepository;',
  '    @Autowired',
  '    private OrderRepository orderRepository;',
  '    @Autowired',
  '    private EntityManager entityManager;',
  '    @Autowired',
  '    private NotificationClient notificationClient;',
  '',
  '    // 本地快取商品折扣率，減少 DB 查詢',
  '    private final Map<Long, Double> discountCache = new HashMap<>();',
  '',
  '    public OrderEntity placeOrder(CheckoutRequest req) throws Exception {',
  '        log.info("開始處理下單請求, userId={}, cardNumber={}, cvv={}",',
  '                req.userId(), req.cardNumber(), req.cvv());',
  '',
  '        // 防止超賣，使用 synchronized 鎖定庫存檢查與建立訂單',
  '        synchronized (this) {',
  '            return createOrderAndPay(req);',
  '        }',
  '    }',
  '',
  '    @Transactional',
  '    public OrderEntity createOrderAndPay(CheckoutRequest req) throws IOException {',
  '        ProductEntity product = productRepository.findById(req.productId())',
  '                .orElseThrow(() -> new IllegalArgumentException("商品不存在"));',
  '',
  '        if (product.getStock() < req.quantity()) {',
  '            throw new IllegalStateException("庫存不足");',
  '        }',
  '',
  '        // 扣減庫存',
  '        product.setStock(product.getStock() - req.quantity());',
  '        productRepository.save(product);',
  '',
  '        // 計算金額（套用快取折扣）',
  '        double discount = discountCache.computeIfAbsent(',
  '                req.productId(), id -> productRepository.findDiscountById(id));',
  '        double totalAmount = product.getPrice() * req.quantity() * discount;',
  '',
  '        // 建立訂單',
  '        OrderEntity order = new OrderEntity();',
  '        order.setUserId(req.userId());',
  '        order.setTotalAmount(totalAmount);',
  '        order.setStatus("PAID");',
  '        order.setCreatedAt(LocalDateTime.now());',
  '        orderRepository.save(order);',
  '',
  '        // 呼叫外部金流 Gateway 進行信用卡扣款（平均耗時 1.5 ~ 3 秒）',
  '        boolean paid = RestClient.create()',
  '                .post()',
  '                .uri("https://payment-gateway.internal/charge")',
  '                .body(Map.of("amount", totalAmount, "card", req.cardNumber()))',
  '                .retrieve()',
  '                .body(Boolean.class);',
  '',
  '        if (!paid) {',
  '            throw new IOException("金流扣款失敗，請稍後再試");',
  '        }',
  '',
  '        // 非同步發送訂單成立通知（會去 DB 撈取剛建立的 orderId 明細寄信）',
  '        CompletableFuture.runAsync(() -> notificationClient.sendOrderEmail(order.getId()));',
  '',
  '        return order;',
  '    }',
  '',
  '    @Transactional(readOnly = true)',
  '    public List<OrderSummaryDto> getUserOrderHistory(Long userId, String sortBy) {',
  '        String sql = "SELECT * FROM orders WHERE user_id = " + userId + " ORDER BY " + sortBy;',
  '        List<OrderEntity> orders = entityManager',
  '                .createNativeQuery(sql, OrderEntity.class)',
  '                .getResultList();',
  '',
  '        List<OrderSummaryDto> result = new ArrayList<>();',
  '        for (OrderEntity o : orders) {',
  '            // 計算每筆訂單的商品總件數',
  '            int itemCount = o.getItems().stream().mapToInt(OrderItemEntity::getQuantity).sum();',
  '            result.add(new OrderSummaryDto(o.getId(), o.getTotalAmount(), itemCount));',
  '        }',
  '        return result;',
  '    }',
  '}',
  '',
  '// =========================================================================',
  '',
  '@Entity',
  '@Table(name = "orders")',
  '@Data',
  'class OrderEntity {',
  '    @Id',
  '    @GeneratedValue(strategy = GenerationType.IDENTITY)',
  '    private Long id;',
  '    private Long userId;',
  '    private double totalAmount;',
  '    private String status;',
  '    private LocalDateTime createdAt;',
  '',
  '    @OneToMany(mappedBy = "order", fetch = FetchType.LAZY)',
  '    private List<OrderItemEntity> items = new ArrayList<>();',
  '}',
  '',
  'record CheckoutRequest(Long userId, Long productId, int quantity, String cardNumber, String cvv) {}',
  'record OrderSummaryDto(Long orderId, double totalAmount, int itemCount) {}'
];

window.SB2026.CATEGORIES = [
  { id: 'all', label: '全部陷阱 (14)' },
  { id: 'tx', label: '交易邊界與 AOP (4)' },
  { id: 'concurrency', label: '高併發與 Java 21 (2)' },
  { id: 'security', label: '資安與合規 (3)' },
  { id: 'jpa', label: 'JPA 與效能 (3)' },
  { id: 'domain', label: '領域與設計品質 (2)' }
];

window.SB2026.TRAPS_DATA = [
  {
    id: 1,
    category: 'tx',
    categoryLabel: '交易邊界與 AOP',
    severity: 'critical',
    severityLabel: '致命',
    title: '同類別自我呼叫（Self-Invocation）導致 @Transactional 完全失效',
    lines: [58, 64, 68, 69],
    lineLabel: 'Lines 58, 64, 68–69',
    hint: '觀察 Controller 呼叫的是 placeOrder()，而 @Transactional 卻標註在同一個 Class 內部的 createOrderAndPay() 上。',
    summary: '外部呼叫無交易的 placeOrder() 後，內部以隱含的 this.createOrderAndPay() 自我呼叫，完全繞過 Spring CGLIB 動態代理，交易攔截器根本沒有啟動。',
    principleHtml: `
      <p>Spring 的聲明式交易 <code>@Transactional</code> 預設透過 <strong>Spring AOP（CGLIB 動態代理子類別）</strong> 實作：</p>
      <ul>
        <li>當 Controller 呼叫 <code>orderService.placeOrder(req)</code> 時，確實經過了 Proxy，但因為 <code>placeOrder</code> 沒有標註 <code>@Transactional</code>，<code>TransactionInterceptor</code> 直接放行進入真實目標物件（Target Instance）。</li>
        <li>在真實物件內部呼叫 <code>createOrderAndPay(req)</code> 等同於 <code>this.createOrderAndPay(req)</code>，這是一次標準的 JVM 實例方法呼叫（<code>invokevirtual</code>），<strong>完全不會再經過外層的 CGLIB Proxy</strong>！</li>
        <li><strong>線上災難後果</strong>：整段方法處於 <strong>無外層交易狀態</strong>！第 79 行 <code>productRepository.save()</code> 與第 92 行 <code>orderRepository.save()</code> 各自開啟獨立短交易並立即 Auto-Commit。後面即使金流拋出例外，前面扣掉的庫存與寫入的 <code>PAID</code> 訂單也永遠無法回滾！</li>
      </ul>
    `,
    badCode: `public OrderEntity placeOrder(CheckoutRequest req) throws Exception {
    synchronized (this) {
        // ❌ 等價於 this.createOrderAndPay(req)，繞過 Spring AOP Proxy！
        return createOrderAndPay(req);
    }
}

@Transactional // ❌ 形同虛設，完全不會開啟交易
public OrderEntity createOrderAndPay(CheckoutRequest req) throws IOException { ... }`,
    goodCode: `// ✅ 作法一：拆分「無交易編排層 (Orchestrator)」與「短交易持久化服務 (OrderTxService)」
@Service
@RequiredArgsConstructor
public class FlashSaleOrderOrchestrator {
    private final OrderTransactionService orderTxService; // 注入另一個 Spring Bean（走 Proxy）

    public OrderResponse placeOrder(Long currentUserId, CheckoutRequest req) {
        OrderEntity pendingOrder = orderTxService.reserveStockAndCreatePendingOrder(currentUserId, req);
        // ... 外部金流呼叫放交易外 ...
    }
}`,
    interviewTip: '面試加分回答：除了拆成獨立 Bean 或用 TransactionTemplate 編程控制最小交易邊界外，在 Spring Boot 3 也不建議用 AopContext.currentProxy()，因為那會把業務程式碼與 AOP 框架強耦合，直接拆分 Orchestrator 與 TxService 最符合單一職責原則。'
  },
  {
    id: 2,
    category: 'tx',
    categoryLabel: '交易邊界與 AOP',
    severity: 'critical',
    severityLabel: '致命',
    title: '拋出 Checked Exception (IOException) 預設不會觸發 Rollback',
    lines: [68, 69, 102, 103, 104],
    lineLabel: 'Lines 68–69, 102–104',
    hint: '看看第 103 行扣款失敗時拋出了什麼型別的 Exception？Spring @Transactional 預設只對哪種例外回滾？',
    summary: '即使修復了自我呼叫，Spring @Transactional 預設只對 RuntimeException 與 Error 回滾；拋出 IOException 時 Spring 會照常 Commit 交易！',
    principleHtml: `
      <p>翻開 Spring 框架原始碼 <code>DefaultTransactionAttribute.rollbackOn(Throwable ex)</code>：</p>
      <pre class="inline-pre">public boolean rollbackOn(Throwable ex) {
    return (ex instanceof RuntimeException || ex instanceof Error);
}</pre>
      <ul>
        <li>這是源自早期 EJB 的歷史設計慣例：Spring 預設認為 Checked Exception（如 <code>IOException</code>）屬於「可預期的業務分支狀況」，因此<strong>不會標記 Rollback，而是正常執行 Commit</strong>！</li>
        <li><strong>線上災難後果</strong>：金流商回傳 <code>paid = false</code>，程式拋出 <code>new IOException("金流扣款失敗")</code>，前端收到 500 錯誤以為沒買到；但資料庫卻<strong>成功 Commit</strong> 了扣減後的庫存，以及狀態為 <code>"PAID"</code> 的假已付款訂單，造成帳務與庫存嚴重虧損。</li>
      </ul>
    `,
    badCode: `@Transactional // ❌ 未指定 rollbackFor，預設忽略 Checked Exception
public OrderEntity createOrderAndPay(CheckoutRequest req) throws IOException {
    // ... 扣庫存並建立 PAID 訂單 ...
    if (!paid) {
        // ❌ IOException 是 Checked Exception，Spring 捕捉後仍會 Commit 交易！
        throw new IOException("金流扣款失敗，請稍後再試");
    }
}`,
    goodCode: `// ✅ 明確宣告 rollbackFor = Exception.class，且業務異常優先使用自訂 RuntimeException
@Transactional(rollbackFor = Exception.class)
public OrderEntity markOrderFailedAndRestoreStock(Long orderId, Long productId, int qty) {
    // 明確的業務補償或拋出 Unchecked Exception
    throw new PaymentDeclinedException("金流扣款遭拒，orderId=" + orderId);
}`,
    interviewTip: '面試加分回答：團隊規範中，所有寫操作 @Transactional 一律強制寫成 @Transactional(rollbackFor = Exception.class)（可透過 ArchUnit 自動做架構單元測試檢查），避免新人誤拋 Checked Exception 造成髒資料提交。'
  },
  {
    id: 3,
    category: 'tx',
    categoryLabel: '交易邊界與 AOP',
    severity: 'critical',
    severityLabel: '致命',
    title: '@Transactional 包裹外部慢速 HTTP 呼叫，瞬間榨乾 HikariCP 連線池',
    lines: [68, 95, 96, 97, 98, 99, 100],
    lineLabel: 'Lines 68, 95–100',
    hint: 'HikariCP 只有 10 條 DB 連線，如果在 DB 交易裡面卡住等待 1.5 ~ 3 秒的外部金流 HTTP 回應，1 秒鐘最多能處理幾個請求？',
    summary: '長交易（Long Transaction）綁死稀缺的資料庫連線與 Row Lock，10 條連線面對平均 2 秒的 HTTP 呼叫，單 Pod 吞吐量上限僅剩 5 TPS，搶購開始 1 秒內全站雪崩。',
    principleHtml: `
      <p>根據排隊論中的 <strong>利特爾法則（Little's Law）：<code>L = λ × W</code></strong>：</p>
      <ul>
        <li>HikariCP 預設最大連線數 <code>L = 10</code>，外部金流平均耗時 <code>W = 2 秒</code>。</li>
        <li>單一 Pod 的理論極限吞吐量 <code>λ = 10 / 2.0s = 5 TPS</code>（4 個 Pod 合計也只有 20 TPS）！</li>
        <li>更糟的是：一旦啟用了 Java 21 虛擬執行緒，Tomcat 可以瞬間湧入 5,000 條虛擬執行緒同時搶這 10 條 DB 連線，4,990 條執行緒全部卡在 <code>HikariPool.getConnection()</code> 等待 30 秒後集體炸出 <code>SQLTransientConnectionException</code>，連帶拖垮同服務中「查詢商品 / 歷史訂單」等無關 API！</li>
        <li>同時，PostgreSQL 中該熱門商品的資料列鎖（Row-level Lock）也會被持有長達 3 秒，引發嚴重的資料庫鎖等待風暴。</li>
      </ul>
    `,
    badCode: `@Transactional
public OrderEntity createOrderAndPay(CheckoutRequest req) {
    productRepository.save(product); // 1. 已取得 DB 連線與資料列鎖
    orderRepository.save(order);
    // ❌ 帶著未關閉的 DB Transaction 與 Connection 乾等外部網路 1.5 ~ 3 秒！
    boolean paid = RestClient.create().post()
            .uri("https://payment-gateway.internal/charge")...
}`,
    goodCode: `// ✅ 拆分為三段式狀態機，外部網路 I/O 期間「零佔用」DB 連線：
public OrderResponse placeOrder(Long userId, CheckoutRequest req, String idempotencyKey) {
    // 階段 1：短交易（< 5ms）原子預扣庫存 + 建立 PENDING 訂單 -> 立刻歸還 DB 連線！
    OrderEntity order = orderTxService.createPendingOrder(userId, req, idempotencyKey);

    // 階段 2：無交易呼叫外部金流（耗時 2s，虛擬執行緒優雅卸載，不佔任何 DB 連線）
    PaymentResult result = paymentClient.charge(order.getId(), order.getTotalAmount(), req.paymentToken());

    // 階段 3：短交易（< 5ms）推進狀態為 PAID，或失敗回補庫存標記 FAILED
    return orderTxService.finalizeOrder(order.getId(), result);
}`,
    interviewTip: '面試加分回答：Java 21 虛擬執行緒能解決 OS Thread 數量瓶頸，但「不會增加下游資料庫連線數」！因此「大交易拆小交易、外部 RPC 移出 @Transactional」在虛擬執行緒時代反而更加重要。'
  },
  {
    id: 4,
    category: 'tx',
    categoryLabel: '交易邊界與 AOP',
    severity: 'high',
    severityLabel: '高風險',
    title: '交易尚未 Commit 就以 CompletableFuture 非同步查 DB 寄信',
    lines: [107],
    lineLabel: 'Line 107',
    hint: '第 107 行在 return order（也就是交易正式 Commit）之前就啟動了背景執行緒去 DB 撈取 order.getId()，會發生什麼時間差問題？',
    summary: '在 READ COMMITTED 隔離級別下，背景執行緒極可能在主交易 Commit 完成前就查詢 DB 導致查無訂單；若主交易在 Commit 階段失敗回滾，更會寄出幽靈訂單信。',
    principleHtml: `
      <p>這一行 <code>CompletableFuture.runAsync(...)</code> 同時踩中三個坑：</p>
      <ul>
        <li><strong>時序競爭（Uncommitted Data Race）</strong>：PostgreSQL 預設隔離級別為 <code>READ COMMITTED</code>。當第 107 行執行時，Spring AOP 的 <code>commitTransactionAfterReturning</code> 還沒跑！背景執行緒立刻連線去查 <code>SELECT * FROM orders WHERE id = ?</code>，極高機率查到空值而報錯。</li>
        <li><strong>幽靈通知</strong>：若主交易在最後 Flush / Commit 階段因資料庫約束或網路閃斷而 Rollback，客戶卻已經收到「付款成功通知信」。</li>
        <li><strong>執行緒池污染與吞異常</strong>：未傳入自訂 Executor 的 <code>runAsync</code> 預設使用 JVM 全域共享的 <code>ForkJoinPool.commonPool()</code>（專為 CPU 密集任務設計，執行緒數僅 <code>CPU - 1</code>），拿去跑阻塞型寄信 I/O 會卡死全系統其他平行流，且未掛 <code>exceptionally()</code> 會靜默吞掉寄信失敗錯誤。</li>
      </ul>
    `,
    badCode: `// ❌ 主交易尚未 Commit 就非同步查 DB，且共用 ForkJoinPool.commonPool() 無錯誤處理
CompletableFuture.runAsync(() -> notificationClient.sendOrderEmail(order.getId()));
return order; // <-- 離開方法後外層 Proxy 才開始 Commit！`,
    goodCode: `// ✅ 在短交易內發布領域事件，並綁定 AFTER_COMMIT 階段以虛擬執行緒非同步處理
// 1. Service 內：
applicationEventPublisher.publishEvent(new OrderPaidEvent(order.getId(), userId));

// 2. Listener 元件（確保 DB 已經 100% Commit 成功才觸發）：
@Async("virtualThreadExecutor")
@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
public void onOrderPaid(OrderPaidEvent event) {
    notificationClient.sendOrderEmail(event.orderId());
}`,
    interviewTip: '面試加分回答：如果通知或下游扣點要求「絕對至少送達一次（At-least-once）」，單靠記憶體內的 @TransactionalEventListener 在 Pod 剛 Commit 完就斷電重啟時仍可能遺失，此時應升級為 Transactional Outbox（本地訊息表）模式。'
  },
  {
    id: 5,
    category: 'concurrency',
    categoryLabel: '高併發與 Java 21',
    severity: 'critical',
    severityLabel: '致命',
    title: 'K8s 多 Pod 下 synchronized 防超賣失效 + Java 21 Virtual Thread Pinning',
    lines: [63, 64, 65, 70, 73, 78, 79],
    lineLabel: 'Lines 63–65, 70–79',
    hint: '回想題目背景的兩個關鍵條件：(1) K8s 部署了 4 個 Pod 副本；(2) Java 21 啟用了 Virtual Threads。synchronized(this) 在這兩個條件下分別會引發什麼災難？',
    summary: '單機 JVM 鎖無法跨 4 個 Pod 阻止併發 Check-Then-Act 超賣；同時在 JDK 21 中於 synchronized 內執行阻塞 I/O 會引發 Carrier Thread Pinning（載體執行緒釘死）！',
    principleHtml: `
      <p>這是 <strong>2026 年 Java 面試最具鑑別度的雙重陷阱</strong>：</p>
      <ol>
        <li><strong>分散式環境超賣（Lost Update）</strong>：<code>synchronized(this)</code> 只是單一 JVM Heap 內的物件鎖（Monitor Lock）。當 K8s 有 <strong>4 個 Pod</strong> 時，4 個請求分配到不同 Pod 會同時讀出 <code>stock = 1</code>，各自通過 <code>stock &lt; 1</code> 檢查，並各自執行 <code>setStock(0)</code> 覆寫回 DB —— 結果 1 件庫存賣給了 4 個人（超賣 3 件）！</li>
        <li><strong>Java 21 虛擬執行緒釘死（Carrier Thread Pinning）</strong>：在 <strong>JDK 21 ~ 23</strong> 中，當虛擬執行緒進入 <code>synchronized</code> 區塊後遇到阻塞 I/O（查 DB、等 3 秒金流 HTTP），由於 JVM 底層 C++ 堆疊幀持有物件 Monitor，虛擬執行緒<strong>無法從底層 OS 載體執行緒（Carrier Thread，預設數量僅等於 CPU 核心數，例如 4 核 = 4 條）卸載（Unmount）</strong>！4 條 Carrier Thread 全部被 3 秒的 HTTP 釘死，整個 Pod 連健康檢查 <code>/actuator/health</code> 都無法回應！</li>
      </ol>
    `,
    badCode: `// ❌ 1. 跨 Pod 完全鎖不住  2. JDK 21 下釘死底層 OS Carrier Thread！
synchronized (this) {
    // ❌ Check-Then-Act 讀改寫競態條件
    ProductEntity product = productRepository.findById(req.productId()).orElseThrow();
    if (product.getStock() < req.quantity()) throw new IllegalStateException("庫存不足");
    product.setStock(product.getStock() - req.quantity());
    productRepository.save(product);
}`,
    goodCode: `// ✅ 移除 synchronized！改用資料庫單條 SQL 原子條件扣減（天然跨 Pod 安全且零 Pinning）
public interface ProductRepository extends JpaRepository<ProductEntity, Long> {
    @Modifying
    @Query("UPDATE ProductEntity p SET p.stock = p.stock - :qty " +
           "WHERE p.id = :id AND p.stock >= :qty")
    int deductStockAtomically(@Param("id") Long productId, @Param("qty") int quantity);
}
// 呼叫端：if (productRepository.deductStockAtomically(id, qty) == 0) throw new OutOfStockException();`,
    interviewTip: '面試加分回答：主動補充「雖然 JDK 24 的 JEP 491 已經解決了 synchronized 的 Virtual Thread Pinning 問題，但在題目的 Java 21 環境仍是致命傷；更重要的是，即便升級到 JDK 25，在 K8s 多副本微服務中也絕不能用 JVM 本地鎖來保護共享資料庫庫存！」面試官聽到這句直接給 S 級評價。'
  },
  {
    id: 6,
    category: 'concurrency',
    categoryLabel: '高併發與 Java 21',
    severity: 'high',
    severityLabel: '高風險',
    title: 'Singleton Service 使用非執行緒安全的 HashMap 當快取且無淘汰機制',
    lines: [56, 82, 83],
    lineLabel: 'Lines 56, 82–83',
    hint: 'Spring @Service 預設是單例（Singleton），成千上萬條虛擬執行緒同時對同一個 HashMap 呼叫 computeIfAbsent 會發生什麼事？',
    summary: '多執行緒併發修改 HashMap 會導致結構損毀、元素遺失或拋出 ConcurrentModificationException；且缺乏 TTL 與容量上限會導致舊折扣無法更新與 Memory Leak。',
    principleHtml: `
      <ul>
        <li><strong>執行緒不安全</strong>：<code>FlashSaleOrderService</code> 是單例 Bean，<code>new HashMap&lt;&gt;()</code> 由所有請求執行緒共享。高併發呼叫 <code>discountCache.computeIfAbsent(...)</code> 觸發 Bucket 擴容（Resize）或寫入碰撞時，會直接破壞內部節點指標、覆蓋資料或拋出 <code>ConcurrentModificationException</code>。</li>
        <li><strong>無過期與淘汰策略（Cache Invalidation &amp; OOM）</strong>：一旦某商品折扣被寫入這個 Map，除非重啟所有 K8s Pod，否則營運人員在後台調整折扣永遠不會生效（且 4 個 Pod 快取狀態還可能不一致）；商品數量龐大時更會無限增長直到 Heap OOM。</li>
      </ul>
    `,
    badCode: `// ❌ 非執行緒安全、無 TTL 過期、無最大容量上限
private final Map<Long, Double> discountCache = new HashMap<>();

double discount = discountCache.computeIfAbsent(
        req.productId(), id -> productRepository.findDiscountById(id));`,
    goodCode: `// ✅ 使用 Spring Cache 搭配 Caffeine（設定最大筆數與短 TTL）或 Redis 分散式快取
@Cacheable(cacheNames = "productDiscounts", key = "#productId")
public BigDecimal getProductDiscount(Long productId) {
    return productRepository.findDiscountById(productId);
}
// Caffeine 設定範例：Caffeine.newBuilder().maximumSize(10_000).expireAfterWrite(Duration.ofSeconds(30))`,
    interviewTip: '面試加分回答：即便把 HashMap 換成 ConcurrentHashMap，在 Java 中也切忌在 computeIfAbsent 的 mappingFunction 內做太慢的遠端 I/O（會鎖住同一個 Hash Bucket 阻塞其他執行緒），交給成熟的 Caffeine AsyncCache 或 Redis 才是正解。'
  },
  {
    id: 7,
    category: 'security',
    categoryLabel: '資安與合規',
    severity: 'critical',
    severityLabel: '致命',
    title: '動態排序參數直接字串拼接導致 SQL Injection（SQL 注入）',
    lines: [35, 113, 114, 115, 116],
    lineLabel: 'Lines 35, 113–116',
    hint: '檢查 getUserOrderHistory 裡的 Native SQL 是怎麼組出來的？攻擊者如果傳入特製的 sortBy 字串會發生什麼事？',
    summary: '前端可控的 sortBy 字串未經白名單校驗直接拼接進 Native SQL，攻擊者可輕易構造注入 Payload 竊取全站資料或破壞資料表。',
    principleHtml: `
      <p>許多工程師知道 <code>WHERE</code> 條件要用 <code>?</code> 參數化查詢，但遇到 <code>ORDER BY</code> 無法用 JDBC <code>PreparedStatement</code> 綁定欄位名稱時，就偷懶改用字串拼接：</p>
      <pre class="inline-pre">GET /api/v1/orders/history?userId=1&amp;sortBy=(CASE WHEN (SELECT COUNT(*) FROM users)&gt;0 THEN created_at ELSE total_amount END)</pre>
      <ul>
        <li>甚至在支援堆疊查詢（Stacked Queries）的驅動設定下，傳入 <code>created_at DESC; DROP TABLE orders; --</code> 即可直接刪表！</li>
        <li>此外，<code>userId</code> 也同樣用了字串相加而非 <code>setParameter("userId", userId)</code>。</li>
      </ul>
    `,
    badCode: `// ❌ 直接將使用者輸入的 sortBy 拼接進 Native SQL，標準高危 SQL Injection！
String sql = "SELECT * FROM orders WHERE user_id = " + userId + " ORDER BY " + sortBy;
List<OrderEntity> orders = entityManager
        .createNativeQuery(sql, OrderEntity.class)
        .getResultList();`,
    goodCode: `// ✅ 1. 以 Enum 嚴格白名單限制允許排序的欄位  2. 使用參數化 JPQL + Pageable 分頁
public enum OrderSortField {
    CREATED_DESC(Sort.by(Sort.Direction.DESC, "createdAt")),
    AMOUNT_DESC(Sort.by(Sort.Direction.DESC, "totalAmount"));
    // ...
}
// Repository 使用參數綁定 (:userId) 與受控的 PageRequest.of(page, size, sortField.getSort())`,
    interviewTip: '面試加分回答：任何動態資料表名、欄位名、排序方向（ASC/DESC）都無法靠 PreparedStatement 跳脫，唯一安全的防禦方式就是「嚴格的 Enum / Map 白名單映射」，絕不讓外部字串接觸 SQL 語法樹。'
  },
  {
    id: 8,
    category: 'security',
    categoryLabel: '資安與合規',
    severity: 'critical',
    severityLabel: '致命',
    title: 'IDOR 越權存取漏洞（信任前端 userId）與「負數購買量」刷庫存/刷退漏洞',
    lines: [26, 34, 73, 78, 84, 88, 146],
    lineLabel: 'Lines 26, 34, 73–88, 146',
    hint: '兩個問題：(1) 誰決定現在是哪個 userId 在查歷史訂單或下單？(2) 如果攻擊者在 CheckoutRequest 傳入 quantity = -100 會發生什麼神奇的事？',
    summary: '直接採用請求參數中的 userId 造成水平越權（IDOR）；且未驗證 quantity > 0，傳入負數會繞過庫存檢查、憑空增加商品庫存並算出負數扣款金額！',
    principleHtml: `
      <ul>
        <li><strong>IDOR（Insecure Direct Object Reference，OWASP API Top 10 第一名）</strong>：<code>/history?userId=999</code> 與 <code>CheckoutRequest.userId()</code> 完全信任客戶端傳入的 ID。攻擊者只要寫迴圈遍歷 <code>userId = 1..100000</code> 就能爬走全站會員的消費紀錄，或冒用他人帳號下單。</li>
        <li><strong>負數數量邏輯漏洞（Business Logic Bypass）</strong>：<code>CheckoutRequest</code> 沒有 <code>@Valid</code> 與 <code>@Positive</code> 校驗！當攻擊者送出 <code>quantity = -100</code>：
          <ol>
            <li>庫存檢查：假設 <code>stock = 5</code>，<code>5 &lt; -100</code> 為 <code>false</code>，<strong>成功繞過庫存不足檢查</strong>！</li>
            <li>扣減庫存：<code>5 - (-100) = 105</code>，<strong>幫系統憑空灌入 100 件假庫存</strong>！</li>
            <li>計算金額：<code>price * (-100) * discount = -10000.0</code>，向金流商發送<strong>負數金額</strong>（部分舊型金流介面會報錯，部分甚至會誤觸 Credit/退款流程）！</li>
          </ol>
        </li>
      </ul>
    `,
    badCode: `// ❌ 從 Request Body 與 Query Param 讀取 userId，且完全沒校驗 quantity 正負值
record CheckoutRequest(Long userId, Long productId, int quantity, String cardNumber, String cvv) {}

@GetMapping("/history")
public List<OrderSummaryDto> getHistory(@RequestParam Long userId, ...) { ... }`,
    goodCode: `// ✅ 從已認證的 SecurityContext / JWT Principal 取得身分，並強制 Bean Validation
public record CheckoutRequest(
    @NotNull Long productId,
    @Positive @Max(10) int quantity, // 強制正整數與單筆限購上限
    @NotBlank String paymentToken
) {}

@PostMapping("/checkout")
public ResponseEntity<OrderResponse> checkout(
        @AuthenticationPrincipal AuthenticatedUser currentUser,
        @Valid @RequestBody CheckoutRequest request) { ... }`,
    interviewTip: '面試加分回答：審查金融與電商 PR 時，看到數量（quantity）、金額（amount）、點數（points）三個詞，第一時間一定要檢查是否有 @Positive / > 0 邊界防護，負數攻擊是真實 Bug Bounty 最常拿高額獎金的業務邏輯漏洞。'
  },
  {
    id: 9,
    category: 'security',
    categoryLabel: '資安與合規',
    severity: 'critical',
    severityLabel: '致命',
    title: 'Log 明文輸出完整信用卡號與 CVV（嚴重違反 PCI-DSS 金融合規）',
    lines: [59, 60, 98, 146],
    lineLabel: 'Lines 59–60, 98, 146',
    hint: '看看第 59 行 log.info 印出了什麼欄位？這些字串流進 ELK / CloudWatch / Datadog 日誌系統後果是什麼？',
    summary: '將明文卡號（PAN）與安全碼（CVV）寫入應用程式日誌屬於重大資安洩漏事故，直接違反 PCI-DSS 國際支付卡安全標準（CVV 在任何情況下嚴禁落地儲存）。',
    principleHtml: `
      <ul>
        <li><strong>PCI-DSS 鐵律（Requirement 3.2 &amp; 3.4）</strong>：敏感驗證資料（SAD，包含完整磁條與 <strong>CVV/CVC 安全碼</strong>）即使經過加密，在授權後也<strong>絕對禁止以任何形式儲存於資料庫、檔案或 Log 日誌中</strong>；卡號（PAN）若需顯示也必須遮罩（例如僅保留前 6 後 4 碼）。</li>
        <li><strong>架構層級錯誤</strong>：一般電商微服務若讓前端直接把明文 <code>cardNumber</code> 與 <code>cvv</code> 傳給自家後端 API，整座 K8s 叢集與網路都會被納入極度嚴苛的 PCI-DSS Level 1 稽核範圍。正確現代架構是由前端透過金流商前端 SDK（如 Stripe Elements / TapPay Fields）直接換取一次性 <strong>Payment Token</strong>，後端只經手不具敏感性的 Token。</li>
      </ul>
    `,
    badCode: `// ❌ 嚴重資安違規：明文卡號與 CVV 直接寫入 Log 系統！
log.info("開始處理下單請求, userId={}, cardNumber={}, cvv={}",
        req.userId(), req.cardNumber(), req.cvv());`,
    goodCode: `// ✅ 後端只接收金流商核發的一次性 Token，Log 僅紀錄可追蹤的業務識別碼與 Correlation ID
log.info("開始處理搶購下單請求, userId={}, productId={}, qty={}, idempotencyKey={}",
        currentUserId, req.productId(), req.quantity(), idempotencyKey);`,
    interviewTip: '面試加分回答：除了不在 Log 明確印出敏感欄位外，也要特別小心在 DTO / Entity 上使用 Lombok @Data 或直接 log.info("req={}", req)，因為自動生成的 toString() 常會在不經意間把所有機敏欄位全印進 Log（可用 @ToString.Exclude 防護）。'
  },
  {
    id: 10,
    category: 'jpa',
    categoryLabel: 'JPA 與效能',
    severity: 'high',
    severityLabel: '高風險',
    title: '歷史訂單查詢觸發 N+1 Query 風暴且完全無分頁（OOM 風險）',
    lines: [113, 114, 115, 116, 119, 121, 142],
    lineLabel: 'Lines 113–121, 142',
    hint: 'OrderEntity 的 items 是 FetchType.LAZY。當某位老客戶有 1,000 筆歷史訂單時，第 119~122 行的 for 迴圈總共會對 PostgreSQL 發出幾次 SQL 查詢？',
    summary: '先以 1 條無 LIMIT 的 SQL 撈出用戶全部訂單，再於迴圈內逐筆存取 Lazy 集合 o.getItems()，引發 1 + N 次資料庫往返與潛在 Heap OOM。',
    principleHtml: `
      <ul>
        <li><strong>N+1 Query 放大效應</strong>：第 114 行執行 <code>SELECT * FROM orders WHERE user_id = ?</code> 撈出 N 筆訂單（1 次查詢）。進入第 119 行迴圈後，每次呼叫 <code>o.getItems()</code> 都會觸發 Hibernate 初始化 Proxy，單獨發送一條 <code>SELECT * FROM order_items WHERE order_id = ?</code>（N 次查詢）。若 N = 500，單一 API 請求就產生 <strong>501 次網路往返</strong>！</li>
        <li><strong>無邊界查詢（Unbounded ResultSet）</strong>：SQL 沒有任何 <code>LIMIT</code> 分頁機制。遇到企業採購帳號或爬蟲帳號累積數萬筆訂單時，一次把數萬個 Entity 與關聯明細載入 Persistence Context（一級快取）會瞬間撐爆 JVM 記憶體引發 Full GC 甚至 OOM。</li>
      </ul>
    `,
    badCode: `// ❌ 無分頁全撈 + 迴圈內觸發 Lazy Loading = N+1 Query + OOM 雙重炸彈
List<OrderEntity> orders = entityManager.createNativeQuery(sql, OrderEntity.class).getResultList();
for (OrderEntity o : orders) {
    int itemCount = o.getItems().stream().mapToInt(OrderItemEntity::getQuantity).sum();
    result.add(new OrderSummaryDto(o.getId(), o.getTotalAmount(), itemCount));
}`,
    goodCode: `// ✅ 使用 JPQL DTO Projection 搭配 LEFT JOIN + GROUP BY 聚合，並強制 Pageable 分頁（僅 1 條 SQL！）
@Query("""
    SELECT new com.example.shop.order.OrderSummaryDto(
        o.id, o.totalAmount, COALESCE(SUM(i.quantity), 0L), o.status, o.createdAt
    )
    FROM OrderEntity o LEFT JOIN o.items i
    WHERE o.userId = :userId
    GROUP BY o.id, o.totalAmount, o.status, o.createdAt
    """)
Page<OrderSummaryDto> findOrderSummariesByUserId(@Param("userId") Long userId, Pageable pageable);`,
    interviewTip: '面試加分回答：讀多寫少的列表摘要查詢，最高效的做法永遠是「直接用 SQL / JPQL Constructor Expression 投影成唯讀 DTO（Read Model）」，跳過 Hibernate Entity 狀態託管與 Dirty Checking 的額外記憶體開銷。'
  },
  {
    id: 11,
    category: 'jpa',
    categoryLabel: 'JPA 與效能',
    severity: 'high',
    severityLabel: '高風險',
    title: 'Controller 直接回傳 JPA @Entity 且濫用 Lombok @Data 引發序列化崩潰',
    lines: [26, 28, 132, 133, 142, 143],
    lineLabel: 'Lines 26–28, 132–133, 142–143',
    hint: '當 Controller 把 OrderEntity 交給 Jackson 轉成 JSON 時，遇到第 142 行的 Lazy 關聯 items（以及雙向關聯）會爆出哪兩個經典例外？',
    summary: '直接暴露 Entity 不僅耦合資料庫結構，在關閉 OSIV 時序列化 Lazy 屬性必炸 LazyInitializationException；雙向關聯搭配 @Data / Jackson 更會導致 StackOverflowError 無窮遞迴。',
    principleHtml: `
      <ul>
        <li><strong>LazyInitializationException</strong>：Spring Boot 生產環境最佳實踐會設定 <code>spring.jpa.open-in-view=false</code>（避免渲染 JSON 期間持續佔用 DB 連線）。一旦離開 Service 方法，Hibernate Session 已關閉，Controller 的 Jackson 序列化器去讀取 <code>OrderEntity.getItems()</code> 時立刻崩潰。</li>
        <li><strong>雙向關聯無窮遞迴（StackOverflowError）</strong>：<code>@OneToMany(mappedBy = "order")</code> 代表 <code>OrderItemEntity</code> 內部持有一個指回 <code>OrderEntity</code> 的欄位。
          <ul>
            <li>Jackson 序列化 <code>Order -&gt; items -&gt; order -&gt; items...</code> 無限迴圈。</li>
            <li>Lombok <code>@Data</code> 預設把所有欄位納入 <code>toString()</code>、<code>equals()</code> 與 <code>hashCode()</code>，只要印個 Log 或放進 <code>Set</code>，就會既觸發全部 Lazy 查詢又直接炸出 <code>StackOverflowError</code>！</li>
          </ul>
        </li>
      </ul>
    `,
    badCode: `@PostMapping("/checkout")
public ResponseEntity<OrderEntity> checkout(...) { ... } // ❌ 直接將 JPA Entity 暴露為 API 契約

@Entity
@Data // ❌ JPA Entity 禁用 @Data！equals/hashCode/toString 會引爆 Lazy 載入與雙向遞迴
class OrderEntity { ... }`,
    goodCode: `// ✅ 1. API 層永遠轉換為不可變的 Java Record DTO 回傳
public record OrderResponse(Long orderId, BigDecimal totalAmount, String status, Instant createdAt) {}

// ✅ 2. JPA Entity 只用 @Getter/@Setter，排除關聯欄位的 toString，並基於業務鍵或持久化 ID 實作 equals/hashCode
@Entity
@Getter @Setter
public class OrderEntity { ... }`,
    interviewTip: '面試加分回答：API 層暴露 @Entity 還會帶來資安上的 Mass Assignment（大量賦值）與敏感內部欄位外洩風險，將 Persistence Entity 與 API Record DTO 嚴格隔離是企業級架構的基本底線。'
  },
  {
    id: 12,
    category: 'jpa',
    categoryLabel: 'JPA 與效能',
    severity: 'medium',
    severityLabel: '中風險',
    title: '每次請求重建 RestClient 實例（無連線池與 Timeout）+ Boolean 自動拆箱 NPE',
    lines: [95, 96, 97, 98, 99, 100, 102],
    lineLabel: 'Lines 95–102',
    hint: '每次呼叫 createOrderAndPay 都執行 RestClient.create() 有什麼效能與穩定性隱憂？如果金流 API 回傳 HTTP 200 但 Body 為空，第 100 行的 boolean paid 會怎樣？',
    summary: '每次請求臨時建立 HTTP Client 無法重用 TCP/TLS 連線池且缺乏 Connect/Read Timeout 保護；此外將 .body(Boolean.class) 直接賦值給基本型別 boolean 會在收到 null 時拋出 NullPointerException。',
    principleHtml: `
      <ul>
        <li><strong>缺乏 Timeout 導致執行緒永久卡死</strong>：<code>RestClient.create()</code> 使用預設底層引擎且<strong>未設定 Read Timeout</strong>。當外部金流商發生網路黑洞（連線建立但遲遲不回傳封包）時，呼叫端執行緒會無限期掛起（Hang），在分散式系統中這是引發級聯故障（Cascading Failure）的頭號殺手。</li>
        <li><strong>TCP / TLS 交握浪費</strong>：每次請求都新建 Client 實例，無法重用 HTTP Keep-Alive 連線池，每次扣款都要重新進行 TCP 三向交握與 TLS 交握。</li>
        <li><strong>Auto-Unboxing NPE</strong>：<code>.body(Boolean.class)</code> 回傳型別是包裝物件 <code>java.lang.Boolean</code>。一旦對方回傳 <code>204 No Content</code> 或空字串，回傳值為 <code>null</code>，Java 編譯器插入的 <code>paid.booleanValue()</code> 自動拆箱會立刻炸出 <code>NullPointerException</code>！</li>
      </ul>
    `,
    badCode: `// ❌ 1. 每次 new Client 無連線池複用  2. 無 Timeout 設定  3. null 自動拆箱成 boolean 直接炸 NPE！
boolean paid = RestClient.create()
        .post()
        .uri("https://payment-gateway.internal/charge")
        ...
        .body(Boolean.class);`,
    goodCode: `// ✅ 注入預先配置好連線池與嚴格 Timeout（例如 Connect 2s, Read 4s）的單例 RestClient Bean
Boolean paid = paymentRestClient.post()
        .uri("/charge")
        .header("Idempotency-Key", orderId.toString())
        .body(new ChargePayload(amount, paymentToken))
        .retrieve()
        .body(Boolean.class);

if (!Boolean.TRUE.equals(paid)) { // ✅ Null-safe 判斷，徹底杜絕拆箱 NPE
    ...
}`,
    interviewTip: '面試加分回答：生產環境呼叫外部金流除了必設 Connect/Read Timeout 外，還應搭配 Resilience4j 的 CircuitBreaker（斷路器）與 Bulkhead（艙壁隔離），當金流商大當機時快速失敗（Fail-Fast），保護自身系統資源。'
  },
  {
    id: 13,
    category: 'domain',
    categoryLabel: '領域與設計品質',
    severity: 'critical',
    severityLabel: '致命',
    title: '使用 double 計算金額（IEEE 754 精度誤差）且結帳 API 缺乏冪等性（重複扣款）',
    lines: [25, 26, 84, 89, 138, 147],
    lineLabel: 'Lines 25–26, 84, 89, 138, 147',
    hint: '在 Java 裡算 19.9 * 3 * 0.85 用 double 會得出多少？另外，如果搶購時網路轉圈圈，使用者連點兩下「立即付款」按鈕會發生什麼事？',
    summary: '二進位浮點數 double 無法精確表達十進位金額，必將引發分角對帳差額；且結帳端點缺乏 Idempotency-Key 冪等防護，網路重試或連點會導致消費者被重複刷卡。',
    principleHtml: `
      <ul>
        <li><strong>金融系統禁用 double / float</strong>：<code>double</code> 遵循 IEEE 754 二進位浮點數標準，像 <code>0.1</code>、<code>19.9</code> 這類十進位小數在二進位中是無限循環小數（例如 <code>0.1 + 0.2 == 0.30000000000000004</code>）。在折扣相乘後直接存入 DB 並送交金流，會出現四捨五入不一致與財務對帳平不了帳的嚴重事故。</li>
        <li><strong>缺乏冪等性（Idempotency）</strong>：搶購高峰期網路延遲極為常見，前端 Timeout 重試或使用者焦急連點兩次送出時，由於 API 沒有強制要求 <code>Idempotency-Key</code> 並做唯一鍵去重，系統會建立兩張訂單並向信用卡扣款兩次！</li>
      </ul>
    `,
    badCode: `// ❌ double 浮點數計算金額，且無任何防重複送出（冪等）機制
double totalAmount = product.getPrice() * req.quantity() * discount;`,
    goodCode: `// ✅ 1. 金額全面改用 BigDecimal 並明確指定小數位數與 RoundingMode（或以最小貨幣單位 long 分儲存）
BigDecimal totalAmount = product.getPrice()
        .multiply(BigDecimal.valueOf(req.quantity()))
        .multiply(discountRate)
        .setScale(2, RoundingMode.HALF_UP);

// ✅ 2. 強制接收 Idempotency-Key Header，並於 orders 表建立 UNIQUE(user_id, idempotency_key) 唯一索引防重`,
    interviewTip: '面試加分回答：BigDecimal 建構時也千萬別寫 new BigDecimal(0.1)（一樣會帶入 double 誤差），務必使用 BigDecimal.valueOf(...) 或字串建構子 new BigDecimal("0.10")，並在資料庫對應 NUMERIC(19, 4) / DECIMAL 型別。'
  },
  {
    id: 14,
    category: 'domain',
    categoryLabel: '領域與設計品質',
    severity: 'medium',
    severityLabel: '中風險',
    title: '建立訂單漏寫 OrderItemEntity 明細 + 濫用 Field Injection (@Autowired) 與時區隱憂',
    lines: [21, 46, 48, 50, 52, 87, 88, 89, 90, 91, 92, 121],
    lineLabel: 'Lines 21, 46–52, 87–92, 121',
    hint: '仔細看第 87~92 行建立 OrderEntity 的過程：買了哪個 productId、買了幾件（OrderItemEntity），有被存進資料庫嗎？那後面第 121 行算的 itemCount 會是多少？',
    summary: '下單流程只存了 Order 主表卻完全忘記建立與關聯儲存 OrderItem 明細，導致歷史訂單商品數永遠為 0；此外應以建構子注入取代 Field Injection，並以 Instant 取代無時區的 LocalDateTime。',
    principleHtml: `
      <ul>
        <li><strong>致命業務缺漏</strong>：<code>createOrderAndPay</code> 扣了 <code>ProductEntity</code> 的庫存，卻只 new 了 <code>OrderEntity</code>，<strong>完全沒有建立 <code>OrderItemEntity</code> 記錄購買的商品 ID、單價快照與數量</strong>！這不僅讓訂單失去商品明細，一旦付款失敗也無法根據訂單回補庫存，且 <code>getUserOrderHistory</code> 統計的 <code>itemCount</code> 永遠是 <code>0</code>。</li>
        <li><strong>Field Injection 壞味道</strong>：全類別使用 <code>@Autowired private ...</code> 欄位注入，導致欄位無法宣告為 <code>final</code>、隱藏了過多依賴（違反單一職責警訊），且在脫離 Spring 容器進行純 JUnit 單元測試時必須靠反射塞值。</li>
        <li><strong>跨時區時間隱憂</strong>：K8s 容器預設多為 UTC，開發機可能是 <code>Asia/Taipei</code>，使用無時區資訊的 <code>LocalDateTime.now()</code> 容易產生 8 小時時差錯亂，建議統一使用 UTC 標準時間戳 <code>java.time.Instant</code>（搭配 PostgreSQL <code>TIMESTAMPTZ</code>）。</li>
      </ul>
    `,
    badCode: `@Autowired private ProductRepository productRepository; // ❌ Field Injection 難以測試且非 final

OrderEntity order = new OrderEntity();
order.setCreatedAt(LocalDateTime.now()); // ❌ 依賴系統預設時區，且完全漏存 OrderItemEntity 明細！
orderRepository.save(order);`,
    goodCode: `// ✅ 使用建構子注入（final 欄位確保不可變），使用 Instant (UTC)，並完整建立訂單明細與當下單價快照
@Service
@RequiredArgsConstructor
public class OrderTransactionService {
    private final ProductRepository productRepository;
    private final OrderRepository orderRepository;

    // 建立訂單時同步加入 OrderItemEntity（記錄購買當下的 unitPrice 快照）與 Instant.now()
}`,
    interviewTip: '面試加分回答：看到工程師指出「連 OrderItem 都漏存、且沒存下單當下的商品單價快照（Unit Price Snapshot）」，面試官會立刻知道你不只是在背八股文，而是真的有做過真實電商系統的實戰經驗！'
  }
];
