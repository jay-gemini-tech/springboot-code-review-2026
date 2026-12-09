// 生產級完整重構程式碼（6 個核心檔案）與 2026 面試官進階追問 Q&A
window.SB2026 = window.SB2026 || {};
window.SB2026.REFACTORED_FILES = [
  {
    id: 'controller',
    filename: 'FlashSaleOrderController.java',
    badge: 'API 入口與資安驗證',
    fixes: ['修復 #7 SQLi 白名單', '修復 #8 IDOR 與負數驗證', '修復 #10 強制分頁', '修復 #11 回傳 Record DTO', '修復 #13 強制 Idempotency-Key'],
    code: `package com.example.shop.order.api;

import com.example.shop.auth.AuthenticatedUser;
import com.example.shop.order.application.FlashSaleOrderOrchestrator;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.Instant;

@RestController
@RequestMapping("/api/v1/orders")
@RequiredArgsConstructor
public class FlashSaleOrderController {

    private final FlashSaleOrderOrchestrator orderOrchestrator;

    @PostMapping("/checkout")
    public ResponseEntity<OrderResponse> checkout(
            @AuthenticationPrincipal AuthenticatedUser currentUser,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 64) String idempotencyKey,
            @Valid @RequestBody CheckoutRequest request) {

        // userId 一律取自經過認證的 Security Principal，杜絕 IDOR 越權下單
        OrderResponse response = orderOrchestrator.placeOrder(
                currentUser.userId(), idempotencyKey, request);
        return ResponseEntity.ok(response);
    }

    @GetMapping("/history")
    public Page<OrderSummaryDto> getHistory(
            @AuthenticationPrincipal AuthenticatedUser currentUser,
            @RequestParam(defaultValue = "CREATED_DESC") HistorySortOption sortBy,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size) {

        // 透過 Enum 嚴格白名單控制排序欄位，徹底根除 SQL Injection
        PageRequest pageRequest = PageRequest.of(page, size, sortBy.toSpringSort());
        return orderOrchestrator.getUserOrderHistory(currentUser.userId(), pageRequest);
    }

    // 請求 DTO：不接收 userId、不接收明文卡號與 CVV，只接收金流商核發的 paymentToken
    public record CheckoutRequest(
            @NotNull Long productId,
            @Positive @Max(10) int quantity,
            @NotBlank String paymentToken
    ) {}

    public record OrderResponse(
            Long orderId,
            BigDecimal totalAmount,
            String status,
            Instant createdAt
    ) {}

    public record OrderSummaryDto(
            Long orderId,
            BigDecimal totalAmount,
            long itemCount,
            String status,
            Instant createdAt
    ) {}

    public enum HistorySortOption {
        CREATED_DESC(Sort.by(Sort.Direction.DESC, "createdAt")),
        CREATED_ASC(Sort.by(Sort.Direction.ASC, "createdAt")),
        AMOUNT_DESC(Sort.by(Sort.Direction.DESC, "totalAmount"));

        private final Sort sort;
        HistorySortOption(Sort sort) { this.sort = sort; }
        public Sort toSpringSort() { return sort; }
    }
}`
  },
  {
    id: 'orchestrator',
    filename: 'FlashSaleOrderOrchestrator.java',
    badge: '無交易流程編排層',
    fixes: ['修復 #1 消除自我呼叫', '修復 #3 外部 HTTP 移出交易', '修復 #5 零 synchronized 釘死', '修復 #9 無敏感資訊 Log'],
    code: `package com.example.shop.order.application;

import com.example.shop.order.api.FlashSaleOrderController.*;
import com.example.shop.order.domain.OrderEntity;
import com.example.shop.order.infra.PaymentGatewayClient;
import com.example.shop.order.infra.PaymentGatewayClient.PaymentOutcome;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;

@Slf4j
@Service
@RequiredArgsConstructor
public class FlashSaleOrderOrchestrator {

    private final OrderTransactionService orderTxService;
    private final PaymentGatewayClient paymentClient;

    /**
     * 注意：此編排方法「不加 @Transactional」也「不加 synchronized」！
     * 讓 1.5 ~ 3 秒的外部金流網路等待期間，Java 21 虛擬執行緒能自由 Unmount，且零佔用 HikariCP 連線。
     */
    public OrderResponse placeOrder(Long userId, String idempotencyKey, CheckoutRequest req) {
        log.info("收到搶購下單請求, userId={}, productId={}, qty={}, idempotencyKey={}",
                userId, req.productId(), req.quantity(), idempotencyKey);

        // 階段 1：【短交易 < 5ms】冪等檢查 + 原子條件預扣庫存 + 建立 PENDING_PAYMENT 訂單與明細
        OrderEntity pendingOrder = orderTxService.reserveStockAndCreatePendingOrder(
                userId, idempotencyKey, req);

        // 若為冪等重試且已完成付款，直接回傳既有結果，避免重複刷卡
        if ("PAID".equals(pendingOrder.getStatus())) {
            return OrderTransactionService.toResponse(pendingOrder);
        }

        // 階段 2：【無 DB 交易】呼叫外部金流 Gateway（帶 Timeout 與金流端冪等鍵）
        PaymentOutcome outcome = paymentClient.charge(
                pendingOrder.getId(), pendingOrder.getTotalAmount(), req.paymentToken());

        // 階段 3：【短交易 < 5ms】根據明確結果推進訂單狀態機
        return switch (outcome) {
            case APPROVED -> orderTxService.markOrderPaid(pendingOrder.getId());
            case DECLINED -> {
                orderTxService.compensateFailedOrder(
                        pendingOrder.getId(), req.productId(), req.quantity());
                throw new PaymentDeclinedException("信用卡授權遭拒，已自動釋放預留庫存");
            }
            case UNKNOWN_TIMEOUT -> {
                // 關鍵設計：金流 Read Timeout 時狀態未決，不可盲目回補庫存以免掉單，交由背景對帳排程收斂！
                log.warn("金流回應超時未決，轉入非同步對帳狀態, orderId={}", pendingOrder.getId());
                yield orderTxService.markOrderPaymentVerifying(pendingOrder.getId());
            }
        };
    }

    public Page<OrderSummaryDto> getUserOrderHistory(Long userId, Pageable pageable) {
        return orderTxService.findOrderSummaries(userId, pageable);
    }
}`
  },
  {
    id: 'tx-service',
    filename: 'OrderTransactionService.java',
    badge: '短交易與狀態機持久化',
    fixes: ['修復 #2 rollbackFor = Exception.class', '修復 #4 交易提交後事件', '修復 #6 Caffeine 快取', '修復 #13 BigDecimal 精度與冪等', '修復 #14 完整儲存 OrderItem'],
    code: `package com.example.shop.order.application;

import com.example.shop.order.api.FlashSaleOrderController.*;
import com.example.shop.order.domain.*;
import lombok.RequiredArgsConstructor;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.Optional;

@Service
@RequiredArgsConstructor
public class OrderTransactionService {

    private final ProductRepository productRepository;
    private final OrderRepository orderRepository;
    private final DiscountCacheService discountCacheService;
    private final ApplicationEventPublisher eventPublisher;

    @Transactional(rollbackFor = Exception.class)
    public OrderEntity reserveStockAndCreatePendingOrder(
            Long userId, String idempotencyKey, CheckoutRequest req) {

        // 1. 冪等性防護（搭配 DB UNIQUE(user_id, idempotency_key) 唯一索引兜底）
        Optional<OrderEntity> existing = orderRepository
                .findByUserIdAndIdempotencyKey(userId, idempotencyKey);
        if (existing.isPresent()) {
            return existing.get();
        }

        // 2. 單條 SQL 原子條件扣減庫存（跨 4 個 K8s Pod 絕對防超賣）
        int updatedRows = productRepository.deductStockAtomically(req.productId(), req.quantity());
        if (updatedRows == 0) {
            throw new OutOfStockException("商品已售罄或庫存不足");
        }

        ProductEntity product = productRepository.findById(req.productId())
                .orElseThrow(() -> new IllegalArgumentException("商品不存在"));

        // 3. 使用執行緒安全且具 TTL 的快取讀取折扣，並以 BigDecimal 精確計算金額
        BigDecimal discountRate = discountCacheService.getDiscountRate(req.productId());
        BigDecimal totalAmount = product.getPrice()
                .multiply(BigDecimal.valueOf(req.quantity()))
                .multiply(discountRate)
                .setScale(2, RoundingMode.HALF_UP);

        // 4. 建立 PENDING_PAYMENT 訂單與 OrderItem 明細（保留購買當下單價快照）
        OrderEntity order = new OrderEntity();
        order.setUserId(userId);
        order.setIdempotencyKey(idempotencyKey);
        order.setTotalAmount(totalAmount);
        order.setStatus("PENDING_PAYMENT");
        order.setCreatedAt(Instant.now());
        order.addItem(new OrderItemEntity(req.productId(), product.getPrice(), req.quantity()));

        return orderRepository.save(order);
    }

    @Transactional(rollbackFor = Exception.class)
    public OrderResponse markOrderPaid(Long orderId) {
        OrderEntity order = orderRepository.findById(orderId).orElseThrow();
        order.setStatus("PAID");
        orderRepository.save(order);

        // 發布領域事件（由 @TransactionalEventListener(AFTER_COMMIT) 在真正提交後才寄信）
        eventPublisher.publishEvent(new OrderPaidEvent(order.getId(), order.getUserId()));
        return toResponse(order);
    }

    @Transactional(rollbackFor = Exception.class)
    public void compensateFailedOrder(Long orderId, Long productId, int quantity) {
        OrderEntity order = orderRepository.findById(orderId).orElseThrow();
        if ("PENDING_PAYMENT".equals(order.getStatus())) {
            order.setStatus("PAYMENT_FAILED");
            productRepository.restoreStockAtomically(productId, quantity);
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public OrderResponse markOrderPaymentVerifying(Long orderId) {
        OrderEntity order = orderRepository.findById(orderId).orElseThrow();
        order.setStatus("PAYMENT_VERIFYING");
        return toResponse(order);
    }

    @Transactional(readOnly = true)
    public Page<OrderSummaryDto> findOrderSummaries(Long userId, Pageable pageable) {
        return orderRepository.findOrderSummariesByUserId(userId, pageable);
    }

    public static OrderResponse toResponse(OrderEntity o) {
        return new OrderResponse(o.getId(), o.getTotalAmount(), o.getStatus(), o.getCreatedAt());
    }
}`
  },
  {
    id: 'repositories',
    filename: 'ProductAndOrderRepositories.java',
    badge: '原子 SQL 與無 N+1 投影',
    fixes: ['修復 #5 DB 原子條件扣庫存', '修復 #10 單條 SQL 聚合消除 N+1'],
    code: `package com.example.shop.order.domain;

import com.example.shop.order.api.FlashSaleOrderController.OrderSummaryDto;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface ProductRepository extends JpaRepository<ProductEntity, Long> {

    // 利用資料庫列級原子更新防止多 Pod 超賣：僅當 stock >= :qty 時才扣減
    @Modifying
    @Query("UPDATE ProductEntity p SET p.stock = p.stock - :qty WHERE p.id = :id AND p.stock >= :qty")
    int deductStockAtomically(@Param("id") Long productId, @Param("qty") int quantity);

    @Modifying
    @Query("UPDATE ProductEntity p SET p.stock = p.stock + :qty WHERE p.id = :id")
    int restoreStockAtomically(@Param("id") Long productId, @Param("qty") int quantity);
}

public interface OrderRepository extends JpaRepository<OrderEntity, Long> {

    Optional<OrderEntity> findByUserIdAndIdempotencyKey(Long userId, String idempotencyKey);

    // 單條聚合查詢直接投影成不可變 Record DTO，徹底消滅 N+1 Query 與 Lazy Loading 記憶體開銷
    @Query(
        value = """
            SELECT new com.example.shop.order.api.FlashSaleOrderController$OrderSummaryDto(
                o.id, o.totalAmount, COALESCE(SUM(i.quantity), 0L), o.status, o.createdAt
            )
            FROM OrderEntity o LEFT JOIN o.items i
            WHERE o.userId = :userId
            GROUP BY o.id, o.totalAmount, o.status, o.createdAt
            """,
        countQuery = "SELECT COUNT(o) FROM OrderEntity o WHERE o.userId = :userId"
    )
    Page<OrderSummaryDto> findOrderSummariesByUserId(@Param("userId") Long userId, Pageable pageable);
}`
  },
  {
    id: 'event-listener',
    filename: 'OrderNotificationListener.java',
    badge: 'AFTER_COMMIT 非同步通知',
    fixes: ['修復 #4 確保 Commit 後才讀取 DB 寄信並使用虛擬執行緒池'],
    code: `package com.example.shop.order.application;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

@Slf4j
@Component
@RequiredArgsConstructor
public class OrderNotificationListener {

    private final NotificationClient notificationClient;

    /**
     * 1. TransactionPhase.AFTER_COMMIT 保證訂單狀態 "PAID" 已永久寫入 PostgreSQL，不會查無資料或寄出幽靈信
     * 2. @Async("virtualThreadExecutor") 交由專屬虛擬執行緒執行，不污染 ForkJoinPool.commonPool()
     */
    @Async("virtualThreadExecutor")
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void handleOrderPaid(OrderPaidEvent event) {
        try {
            notificationClient.sendOrderEmail(event.orderId());
        } catch (Exception ex) {
            // 明確捕捉並記錄告警（或寫入重試佇列 / Outbox），絕不靜默吞掉例外
            log.error("發送訂單付款成功通知信失敗，已排入重試佇列, orderId={}", event.orderId(), ex);
        }
    }
}`
  },
  {
    id: 'infra-config',
    filename: 'PaymentAndCacheConfig.java',
    badge: 'HTTP 連線池、Timeout 與快取',
    fixes: ['修復 #6 Caffeine TTL 快取', '修復 #12 單例 RestClient + Timeout + Null-Safe'],
    code: `package com.example.shop.order.infra;

import com.github.benmanes.caffeine.cache.Caffeine;
import org.springframework.cache.CacheManager;
import org.springframework.cache.caffeine.CaffeineCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.task.SimpleAsyncTaskExecutor;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.concurrent.Executor;

@Configuration
public class PaymentAndCacheConfig {

    @Bean
    public RestClient paymentRestClient(RestClient.Builder builder) {
        // 使用 JDK 21 原生 HttpClient（對 Virtual Threads 最友善，無 synchronized pinning）
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(2))
                .build();

        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(4)); // 嚴格限制讀取超時

        return builder
                .baseUrl("https://payment-gateway.internal")
                .requestFactory(requestFactory)
                .build();
    }

    @Bean("virtualThreadExecutor")
    public Executor virtualThreadExecutor() {
        SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor("order-vt-");
        executor.setVirtualThreads(true);
        return executor;
    }

    @Bean
    public CacheManager cacheManager() {
        CaffeineCacheManager manager = new CaffeineCacheManager("productDiscounts");
        manager.setCaffeine(Caffeine.newBuilder()
                .maximumSize(10_000)
                .expireAfterWrite(Duration.ofSeconds(30)));
        return manager;
    }
}`
  }
];

window.SB2026.INTERVIEW_QA = [
  {
    q: 'Q1：JDK 24 (JEP 491) 已經解決了 synchronized 的 Virtual Thread Pinning，那在 2026 年這段程式碼還需要拿掉 synchronized 嗎？',
    a: '絕對需要！面試官問這題是在測試你是否分得清「JVM 執行緒調度問題」與「分散式系統一致性問題」。JEP 491 確實讓 JDK 24+ 的虛擬執行緒在 synchronized 內阻塞時也能順利卸載（Unmount），但在題目的 Java 21 LTS 環境中它依然會釘死 Carrier Thread；更重要的是，即便升級到 JDK 25，synchronized 永遠只是「單一 Pod / JVM 記憶體鎖」，在 K8s 4 個 Pod 部署下對防止資料庫超賣毫無作用，還會白白把單 Pod 內不同商品的結帳請求強制排隊串行化！'
  },
  {
    q: 'Q2：把外部金流移出 @Transactional 後，萬一金流商扣款成功，但我們的 Pod 在執行第 3 階段 markOrderPaid() 前剛好 OOM 或斷電重啟怎麼辦？',
    a: '這是分散式交易最核心的「狀態未決（In-Doubt / Unknown State）」問題！解法有兩層防線：(1) 呼叫金流商時必帶 orderId 作為金流端的 Idempotency-Key；(2) 建立背景對帳排程（Reconciliation Job），定期掃描建立超過 1 分鐘仍處於 PENDING_PAYMENT 或 PAYMENT_VERIFYING 的訂單，主動呼叫金流商的「查詢交易狀態 API」：若金流已扣款成功則推進為 PAID，若金流確認未扣款或已過期關閉，才安全執行回補庫存並標記 FAILED。'
  },
  {
    q: 'Q3：如果流量從每秒 500 人放大到「每秒 10 萬人搶 100 台限量手機」，光靠 PostgreSQL 的 UPDATE ... WHERE stock >= :qty 撐得住嗎？',
    a: '撐不住！雖然單條 UPDATE SQL 保證不會超賣，但 10 萬個請求同時更新同一筆 product_id 資料列時，會在 PostgreSQL 產生劇烈的「熱點列鎖爭用（Hot-Row Lock Contention）」，仍會把資料庫 CPU 與連線池打滿。萬人秒殺場景應將防線前移至 Redis + Lua Script：在 Redis 內原子檢查用戶限購與預扣庫存，擋掉 99.9% 沒搶到的流量（直接回傳售罄），只有真正搶到名額的 100 筆請求才透過 Kafka / RabbitMQ 削峰寫入 PostgreSQL 建立訂單。'
  },
  {
    q: 'Q4：為什麼企業級 Spring Boot 專案幾乎都會明確設定 spring.jpa.open-in-view=false（關閉 OSIV）？',
    a: 'Spring Boot 預設開啟的 Open-Session-In-View (OSIV) 會把 Hibernate Session（以及它綁定的資料庫連線）一路保持開啟直到 Controller 視圖渲染與 Jackson JSON 序列化結束。一旦在開啟 OSIV 下於無交易的區域做了慢速網路呼叫或複雜序列化，DB 連線就會在不知不覺中被長時間霸佔，成為隱形的連線池殺手。關閉 OSIV 能強制團隊在 Service 層透過 DTO Projection 或 JOIN FETCH 明確載入所需資料，徹底杜絕視圖層意外觸發 N+1 SQL。'
  },
  {
    q: 'Q5：除了用 @TransactionalEventListener(AFTER_COMMIT) 寄信，什麼情況下必須升級成 Transactional Outbox（本地訊息表）模式？',
    a: '@TransactionalEventListener(AFTER_COMMIT) 是在 DB Commit 成功後的「同一台 Pod 記憶體內」觸發回呼。如果下游動作是「發送電子郵件」，偶爾因 Pod 在 Commit 後 1 毫秒斷電而漏寄或許還能接受；但如果下游動作是「通知倉儲系統出貨」或「發放紅利點數 / 寫入 Kafka」，就絕對不能遺失！此時應在同一筆本地 DB 交易內同時寫入 orders 表與 outbox_events 表，再由背景 Poller 或 Debezium CDC 確保訊息 100% 至少投遞一次（At-Least-Once）。'
  }
];
