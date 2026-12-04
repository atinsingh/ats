package com.jobocate.candidate.api;

import com.jobocate.candidate.application.FitService;
import com.jobocate.candidate.application.FitService.FitResult;
import com.jobocate.candidate.application.FitService.Ranking;
import com.jobocate.candidate.application.FitService.Requirements;
import com.jobocate.candidate.application.RankingBacktestService;
import com.jobocate.platform.tenant.TenantContext;
import java.util.UUID;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Fit Score for one person, and the firm's vault ranked for an order. The recruiter screen sends
 * the order's skills and minimum years. Recruiter roles. Advisory only.
 */
@RestController
public class FitController {

    private final FitService fit;
    private final RankingBacktestService backtest;

    public FitController(FitService fit, RankingBacktestService backtest) {
        this.fit = fit;
        this.backtest = backtest;
    }

    @PostMapping("/api/v1/candidates/{id}/fit")
    public FitResult fit(@PathVariable("id") UUID id, @RequestBody Requirements body) {
        return fit.fit(TenantContext.requireTenant(), id, body);
    }

    @PostMapping("/api/v1/fit/rank")
    public Ranking rank(@RequestBody Requirements body) {
        return fit.rank(TenantContext.requireTenant(), body);
    }

    /** IATS-221: Fit and Trust for named people, such as a job's applicants. Advisory only. */
    @PostMapping("/api/v1/fit/candidates")
    public java.util.List<FitResult> fitMany(@RequestBody FitService.BatchRequest body) {
        return fit.fitMany(TenantContext.requireTenant(), body);
    }

    /** IATS-213: replay past orders and see where the people the firm placed would have landed. */
    @PostMapping("/api/v1/fit/backtest")
    public RankingBacktestService.Report backtest(@RequestBody RankingBacktestService.Request body) {
        return backtest.run(TenantContext.requireTenant(), body);
    }
}
