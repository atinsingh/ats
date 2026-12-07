package com.jobocate.application.api;

import com.jobocate.application.application.VmsOrderService;
import com.jobocate.application.application.VmsOrderService.Order;
import com.jobocate.application.application.VmsOrderService.UpsertCommand;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** VMS requisitions for the signed-in firm (IATS-247). Tenant comes only from the identity. */
@RestController
@RequestMapping("/api/v1/vms-orders")
public class VmsOrderController {

    private final VmsOrderService orders;

    public VmsOrderController(VmsOrderService orders) {
        this.orders = orders;
    }

    public record UpsertRequest(
            String vms,
            String program,
            String externalId,
            UUID jobId,
            String title,
            BigDecimal billRateMax,
            Integer positions,
            Integer submittalLimit,
            Instant dueAt) {}

    /** Adds a requisition, or updates it when the same VMS, program and requisition id exist. */
    @PostMapping
    public Order upsert(@RequestBody UpsertRequest b) {
        return orders.upsert(new UpsertCommand(b.vms(), b.program(), b.externalId(), b.jobId(), b.title(),
                b.billRateMax(), b.positions(), b.submittalLimit(), b.dueAt()));
    }

    @GetMapping
    public List<Order> list(
            @RequestParam(value = "includeClosed", defaultValue = "false") boolean includeClosed,
            @RequestParam(value = "limit", defaultValue = "200") int limit) {
        return orders.list(includeClosed, limit);
    }

    @GetMapping("/{id}")
    public Order get(@PathVariable("id") UUID id) {
        return orders.get(id);
    }

    @PostMapping("/{id}/close")
    public Order close(@PathVariable("id") UUID id) {
        return orders.close(id);
    }
}
