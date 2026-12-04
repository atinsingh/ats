package com.jobocate.application.api;

import com.jobocate.application.application.backgroundcheck.AdverseActionService;
import com.jobocate.application.application.backgroundcheck.AdverseActionService.PreNoticeCommand;
import com.jobocate.application.application.backgroundcheck.BackgroundCheckService;
import com.jobocate.application.application.backgroundcheck.BackgroundCheckService.EffectiveSettings;
import com.jobocate.application.application.backgroundcheck.BackgroundCheckService.OrderCommand;
import com.jobocate.application.application.backgroundcheck.BackgroundCheckService.SettingsCommand;
import com.jobocate.application.domain.backgroundcheck.AdverseStage;
import com.jobocate.application.domain.backgroundcheck.CheckDecision;
import com.jobocate.application.domain.backgroundcheck.CheckKind;
import com.jobocate.application.domain.backgroundcheck.NoticeChannel;
import com.jobocate.application.domain.backgroundcheck.CheckResult;
import com.jobocate.application.domain.backgroundcheck.CheckStatus;
import com.jobocate.application.infrastructure.persistence.BackgroundCheckEventEntity;
import com.jobocate.application.infrastructure.persistence.BackgroundCheckOrderEntity;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Background checks (IATS-230). Recruiters, firm admins and compliance admins only; settings are
 * admin-only. See SecurityConfig. There is deliberately no /internal read endpoint: AI agents and
 * workers never see results.
 */
@RestController
@RequestMapping("/api/v1/background-checks")
public class BackgroundCheckController {

    private final BackgroundCheckService service;
    private final AdverseActionService adverse;

    public BackgroundCheckController(BackgroundCheckService service, AdverseActionService adverse) {
        this.service = service;
        this.adverse = adverse;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CheckResponse order(@RequestBody OrderRequest body) {
        return view(service.order(new OrderCommand(
                body.applicationId(), body.kinds(), body.candidateEmail(), Boolean.TRUE.equals(body.disclosureGiven()))));
    }

    @GetMapping
    public List<CheckResponse> list(
            @RequestParam(name = "applicationId", required = false) UUID applicationId,
            @RequestParam(name = "open", defaultValue = "false") boolean open,
            @RequestParam(name = "limit", defaultValue = "200") int limit) {
        List<BackgroundCheckOrderEntity> rows =
                applicationId != null ? service.forApplication(applicationId) : service.list(open, limit);
        return rows.stream().map(this::view).toList();
    }

    @GetMapping("/{id}")
    public CheckDetail get(@PathVariable("id") UUID id) {
        return new CheckDetail(view(service.get(id)), service.timeline(id).stream().map(TimelineEntry::from).toList());
    }

    @PostMapping("/{id}/cancel")
    public CheckResponse cancel(@PathVariable("id") UUID id) {
        return view(service.cancel(id));
    }

    @PostMapping("/{id}/refresh")
    public CheckResponse refresh(@PathVariable("id") UUID id) {
        return view(service.refresh(id));
    }

    // ---- decisions and adverse action (IATS-232). A person takes every step.

    @PostMapping("/{id}/proceed")
    public CheckResponse proceed(@PathVariable("id") UUID id) {
        return view(adverse.proceed(id));
    }

    @PostMapping("/{id}/adverse-action/pre-notice")
    public CheckResponse preNotice(@PathVariable("id") UUID id, @RequestBody PreNoticeRequest body) {
        return view(adverse.preNotice(id, new PreNoticeCommand(
                body.channel(), body.assessmentNote(), Boolean.TRUE.equals(body.reportAndRightsIncluded()))));
    }

    @PostMapping("/{id}/adverse-action/dispute")
    public CheckResponse dispute(@PathVariable("id") UUID id) {
        return view(adverse.dispute(id));
    }

    @PostMapping("/{id}/adverse-action/dispute-resolved")
    public CheckResponse disputeResolved(@PathVariable("id") UUID id) {
        return view(adverse.disputeResolved(id));
    }

    @PostMapping("/{id}/adverse-action/final")
    public CheckResponse finalNotice(@PathVariable("id") UUID id, @RequestBody FinalNoticeRequest body) {
        return view(adverse.finalNotice(id, body.channel()));
    }

    @GetMapping("/settings")
    public EffectiveSettings settings() {
        return service.settings();
    }

    @PutMapping("/settings")
    public EffectiveSettings saveSettings(@RequestBody SettingsCommand body) {
        return service.saveSettings(body);
    }

    private CheckResponse view(BackgroundCheckOrderEntity o) {
        return new CheckResponse(
                o.getId(),
                o.getApplicationId(),
                o.getJobId(),
                o.getCandidateProfileId(),
                o.getProvider(),
                o.getCheckKinds(),
                o.getStatus(),
                o.getResult(),
                o.getResult() != null && o.getResult() != CheckResult.CLEAR && o.getResult() != CheckResult.NOT_APPLICABLE,
                o.getFailureCode(),
                o.getDisclosureVersion(),
                o.getCreatedByUserId(),
                o.getOrderedAt(),
                o.getResultReceivedAt(),
                o.getClosedAt(),
                o.getLastSyncedAt(),
                service.reportUrl(o).orElse(null),
                new Adverse(
                        o.getDecision(),
                        o.getAdverseStage(),
                        o.getPreNoticeSentAt(),
                        o.getWaitUntil(),
                        o.getDisputeOpenedAt(),
                        o.getFinalNoticeSentAt(),
                        o.getNoticeChannel(),
                        o.getAssessmentNote(),
                        o.getDecidedAt(),
                        o.getDecidedByUserId()));
    }

    public record PreNoticeRequest(NoticeChannel channel, String assessmentNote, Boolean reportAndRightsIncluded) {}

    public record FinalNoticeRequest(NoticeChannel channel) {}

    /** The person's decision and the adverse action steps, if any. */
    public record Adverse(
            CheckDecision decision,
            AdverseStage stage,
            Instant preNoticeSentAt,
            Instant waitUntil,
            Instant disputeOpenedAt,
            Instant finalNoticeSentAt,
            NoticeChannel noticeChannel,
            String assessmentNote,
            Instant decidedAt,
            UUID decidedByUserId) {}

    public record OrderRequest(UUID applicationId, Set<CheckKind> kinds, String candidateEmail, Boolean disclosureGiven) {}

    /**
     * @param needsReview the result asks a person to read the report. Never an instruction to reject.
     */
    public record CheckResponse(
            UUID id,
            UUID applicationId,
            UUID jobId,
            UUID candidateProfileId,
            String provider,
            Set<CheckKind> kinds,
            CheckStatus status,
            CheckResult result,
            boolean needsReview,
            String failureCode,
            String disclosureVersion,
            UUID orderedByUserId,
            Instant orderedAt,
            Instant resultReceivedAt,
            Instant closedAt,
            Instant lastSyncedAt,
            String reportUrl,
            Adverse adverse) {}

    public record TimelineEntry(
            String kind, String fromStatus, String toStatus, UUID actorUserId, Instant at, Map<String, Object> detail) {
        static TimelineEntry from(BackgroundCheckEventEntity e) {
            return new TimelineEntry(
                    e.getKind(), e.getFromStatus(), e.getToStatus(), e.getActorUserId(), e.getOccurredAt(), e.getDetail());
        }
    }

    public record CheckDetail(CheckResponse check, List<TimelineEntry> timeline) {}
}
