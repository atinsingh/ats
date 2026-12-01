package com.jobocate.application.application.backgroundcheck;

import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.domain.backgroundcheck.AdverseStage;
import com.jobocate.application.domain.backgroundcheck.CheckDecision;
import com.jobocate.application.domain.backgroundcheck.CheckStatus;
import com.jobocate.application.domain.backgroundcheck.NoticeChannel;
import com.jobocate.application.infrastructure.events.AuditRecorder;
import com.jobocate.application.infrastructure.persistence.BackgroundCheckOrderEntity;
import com.jobocate.platform.security.UserContext;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Clock;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Adverse action on a completed background check (IATS-232). The order of steps follows the US
 * FCRA (pre-adverse notice with a copy of the report and a summary of rights, a waiting period,
 * then the final notice) and fair-chance practice in Canada and US cities (an individualized
 * assessment written by a person). It is the strictest common path, so one workflow serves both.
 *
 * <p>Every step needs a signed-in person. A partner result never starts it, and nothing here moves
 * the application: after the final notice the recruiter still moves the application themselves.
 * Notices are sent by the firm; we record that they were sent, how and when.
 */
@Service
public class AdverseActionService {

    static final int MAX_NOTE = 4000;

    private final BackgroundCheckService checks;
    private final AuditRecorder audit;
    private final Clock clock;

    @Autowired
    public AdverseActionService(BackgroundCheckService checks, AuditRecorder audit) {
        this(checks, audit, Clock.systemUTC());
    }

    AdverseActionService(BackgroundCheckService checks, AuditRecorder audit, Clock clock) {
        this.checks = checks;
        this.audit = audit;
        this.clock = clock;
    }

    public record PreNoticeCommand(NoticeChannel channel, String assessmentNote, boolean reportAndRightsIncluded) {}

    /** A person decides the result does not affect the offer. Withdraws any adverse action not yet final. */
    @Transactional
    public BackgroundCheckOrderEntity proceed(UUID id) {
        Ctx c = context(id);
        BackgroundCheckOrderEntity o = c.order();
        requireComplete(o);
        if (o.getAdverseStage() == AdverseStage.FINAL_NOTICE_SENT) {
            throw state("The final notice was already sent");
        }
        if (o.getDecision() == CheckDecision.PROCEED) return o;
        AdverseStage from = o.getAdverseStage();
        if (from == AdverseStage.PRE_NOTICE_SENT || from == AdverseStage.DISPUTED) {
            o.setAdverseStage(AdverseStage.WITHDRAWN);
        }
        decide(o, CheckDecision.PROCEED, c.actor());
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("result", o.getResult() == null ? null : o.getResult().name());
        if (from != null) meta.put("withdrew_stage", from.name());
        checks.timeline(o, "DECIDED_PROCEED", null, null, c.actor(), meta);
        audit.record(c.tenant(), "background_check.decided_proceed", "background_check", o.getId(), meta);
        return o;
    }

    /**
     * Records that the firm sent the pre-adverse notice, with a copy of the report and a summary of
     * the candidate's rights, and starts the waiting period from the firm's settings.
     */
    @Transactional
    public BackgroundCheckOrderEntity preNotice(UUID id, PreNoticeCommand cmd) {
        Ctx c = context(id);
        BackgroundCheckOrderEntity o = c.order();
        requireComplete(o);
        if (o.getResult() == null || !o.getResult().allowsAdverseAction()) {
            throw state("Adverse action applies only to a result that needs review or did not meet the firm's criteria");
        }
        if (o.getDecision() != null || o.getAdverseStage() != null) {
            throw state("A decision on this check is already recorded");
        }
        if (cmd.channel() == null) throw BackgroundCheckService.invalid("Say how the notice was delivered");
        if (!cmd.reportAndRightsIncluded()) {
            throw BackgroundCheckService.invalid(
                    "The pre-adverse notice must include a copy of the report and a summary of the candidate's rights");
        }
        String note = cmd.assessmentNote() == null ? "" : cmd.assessmentNote().strip();
        if (note.length() < 20) {
            throw BackgroundCheckService.invalid(
                    "Write the individualized assessment: how the record relates to this job, how long ago it was, and any rehabilitation");
        }
        if (note.length() > MAX_NOTE) throw BackgroundCheckService.invalid("The assessment is too long");

        int days = checks.effectiveSettings(c.tenant()).adverseWaitBusinessDays();
        Instant now = clock.instant();
        o.setAdverseStage(AdverseStage.PRE_NOTICE_SENT);
        o.setPreNoticeSentAt(now);
        o.setWaitUntil(addBusinessDays(now, days));
        o.setNoticeChannel(cmd.channel());
        o.setAssessmentNote(note);
        o.setUpdatedByUserId(c.actor());
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("result", o.getResult().name());
        meta.put("channel", cmd.channel().name());
        meta.put("wait_business_days", days);
        meta.put("wait_until", o.getWaitUntil().toString());
        checks.timeline(o, "PRE_ADVERSE_NOTICE_SENT", null, null, c.actor(), meta);
        audit.record(c.tenant(), "background_check.adverse_pre_notice", "background_check", o.getId(), meta);
        return o;
    }

    /** The candidate disputes the report. Blocks the final notice until resolved. */
    @Transactional
    public BackgroundCheckOrderEntity dispute(UUID id) {
        Ctx c = context(id);
        BackgroundCheckOrderEntity o = c.order();
        if (o.getAdverseStage() != AdverseStage.PRE_NOTICE_SENT) {
            throw state("A dispute can be recorded only after the pre-adverse notice and before the final notice");
        }
        o.setAdverseStage(AdverseStage.DISPUTED);
        o.setDisputeOpenedAt(clock.instant());
        o.setUpdatedByUserId(c.actor());
        checks.timeline(o, "DISPUTE_OPENED", null, null, c.actor(), Map.of());
        audit.record(c.tenant(), "background_check.adverse_disputed", "background_check", o.getId(), Map.of());
        return o;
    }

    /**
     * The partner finished re-checking. The waiting period starts again from now, so the candidate
     * has the full period to respond to the corrected report.
     */
    @Transactional
    public BackgroundCheckOrderEntity disputeResolved(UUID id) {
        Ctx c = context(id);
        BackgroundCheckOrderEntity o = c.order();
        if (o.getAdverseStage() != AdverseStage.DISPUTED) throw state("There is no open dispute");
        if (o.getStatus() != CheckStatus.COMPLETE) {
            throw state("Wait until the partner has finished re-checking");
        }
        if (o.getResult() == null || !o.getResult().allowsAdverseAction()) {
            throw state("The corrected result no longer supports adverse action; record a decision to proceed");
        }
        int days = checks.effectiveSettings(c.tenant()).adverseWaitBusinessDays();
        o.setAdverseStage(AdverseStage.PRE_NOTICE_SENT);
        o.setWaitUntil(addBusinessDays(clock.instant(), days));
        o.setUpdatedByUserId(c.actor());
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("result", o.getResult() == null ? null : o.getResult().name());
        meta.put("wait_until", o.getWaitUntil().toString());
        checks.timeline(o, "DISPUTE_RESOLVED", null, null, c.actor(), meta);
        audit.record(c.tenant(), "background_check.adverse_dispute_resolved", "background_check", o.getId(), meta);
        return o;
    }

    /** Records the final adverse action notice. Only after the waiting period, with no open dispute. */
    @Transactional
    public BackgroundCheckOrderEntity finalNotice(UUID id, NoticeChannel channel) {
        Ctx c = context(id);
        BackgroundCheckOrderEntity o = c.order();
        if (o.getAdverseStage() == AdverseStage.DISPUTED) throw state("Resolve the candidate's dispute first");
        if (o.getAdverseStage() != AdverseStage.PRE_NOTICE_SENT) throw state("Send the pre-adverse notice first");
        if (channel == null) throw BackgroundCheckService.invalid("Say how the notice was delivered");
        if (o.getResult() == null || !o.getResult().allowsAdverseAction()) {
            throw state("The current result no longer supports adverse action; record a decision to proceed");
        }
        Instant now = clock.instant();
        if (now.isBefore(o.getWaitUntil())) {
            throw new ApplicationException(
                    ApplicationErrorCodes.BACKGROUND_CHECK_INVALID_STATE,
                    HttpStatus.CONFLICT,
                    "The waiting period runs until " + o.getWaitUntil() + "; the candidate can still respond");
        }
        o.setAdverseStage(AdverseStage.FINAL_NOTICE_SENT);
        o.setFinalNoticeSentAt(now);
        o.setNoticeChannel(channel);
        decide(o, CheckDecision.ADVERSE_ACTION, c.actor());
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("result", o.getResult() == null ? null : o.getResult().name());
        meta.put("channel", channel.name());
        meta.put("disputed", o.getDisputeOpenedAt() != null);
        checks.timeline(o, "FINAL_ADVERSE_NOTICE_SENT", null, null, c.actor(), meta);
        audit.record(c.tenant(), "background_check.adverse_final", "background_check", o.getId(), meta);
        return o;
    }

    /**
     * Adds business days (Monday to Friday, UTC calendar). Statutory holidays are not skipped; a firm
     * that needs them counted sets a longer period.
     */
    static Instant addBusinessDays(Instant from, int days) {
        ZonedDateTime t = from.atZone(ZoneOffset.UTC);
        int added = 0;
        while (added < days) {
            t = t.plusDays(1);
            if (t.getDayOfWeek() != DayOfWeek.SATURDAY && t.getDayOfWeek() != DayOfWeek.SUNDAY) added++;
        }
        return t.toInstant();
    }

    private void decide(BackgroundCheckOrderEntity o, CheckDecision d, UUID actor) {
        o.setDecision(d);
        o.setDecidedAt(clock.instant());
        o.setDecidedByUserId(actor);
        o.setUpdatedByUserId(actor);
    }

    private record Ctx(UUID tenant, UUID actor, BackgroundCheckOrderEntity order) {}

    private Ctx context(UUID id) {
        UUID tenant = TenantContext.requireTenant();
        UUID actor = UserContext.currentUserOrNull();
        if (actor == null) {
            throw new ApplicationException(
                    ApplicationErrorCodes.FORBIDDEN_TENANT_SCOPE,
                    HttpStatus.FORBIDDEN,
                    "Background check decisions are made by a signed-in person");
        }
        return new Ctx(tenant, actor, checks.load(tenant, id));
    }

    private static void requireComplete(BackgroundCheckOrderEntity o) {
        if (o.getStatus() != CheckStatus.COMPLETE) throw state("Wait until the partner has completed the check");
    }

    private static ApplicationException state(String message) {
        return BackgroundCheckService.invalidState(message);
    }
}
