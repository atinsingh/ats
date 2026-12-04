package com.jobocate.application.application;

import com.jobocate.application.application.AiArtifactService.RequestArtifactCommand;
import com.jobocate.application.infrastructure.persistence.AiArtifactJpaRepository;
import com.jobocate.application.infrastructure.persistence.AiArtifactKind;
import com.jobocate.application.infrastructure.persistence.AiArtifactSubjectType;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity;
import com.jobocate.application.infrastructure.persistence.SubmittalEntity.SubmittalStatus;
import com.jobocate.application.infrastructure.persistence.SubmittalJpaRepository;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.IsoFields;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * IATS-238: candidates whose submittal is with a client hear from the firm every week. This drafts
 * one update per submittal per ISO week; each draft waits in the Review queue and nothing reaches
 * the candidate until a person approves it. The draft never names the client or repeats the
 * client's notes, which can be confidential.
 */
@Service
public class CandidateUpdateService {

    /** With the client: the candidate is waiting on someone outside the firm. */
    static final Set<SubmittalStatus> WITH_CLIENT =
            EnumSet.of(SubmittalStatus.CLIENT_REVIEWING, SubmittalStatus.INTERVIEW, SubmittalStatus.OFFER);

    static final int MAX_PER_RUN = 500;

    private final SubmittalJpaRepository submittals;
    private final AiArtifactJpaRepository artifacts;
    private final AiArtifactService ai;

    public CandidateUpdateService(
            SubmittalJpaRepository submittals, AiArtifactJpaRepository artifacts, AiArtifactService ai) {
        this.submittals = submittals;
        this.artifacts = artifacts;
        this.ai = ai;
    }

    public record Result(int drafted, int alreadyDraftedThisWeek) {}

    /** Draft this week's updates for the caller's firm. Safe to run more than once a week. */
    @Transactional
    public Result draftThisWeek(UUID actorUserId) {
        UUID tenant = TenantContext.requireTenant();
        String week = isoWeek(Instant.now());
        int drafted = 0;
        int already = 0;
        for (SubmittalStatus status : WITH_CLIENT) {
            List<SubmittalEntity> rows = submittals.findByTenantIdAndStatusOrderByCreatedAtDesc(
                    tenant, status, PageRequest.of(0, MAX_PER_RUN));
            for (SubmittalEntity s : rows) {
                String key = "candidate-update:" + s.getId() + ":" + week;
                if (artifacts.findByTenantIdAndIdempotencyKey(tenant, key).isPresent()) {
                    already++;
                    continue;
                }
                ai.request(new RequestArtifactCommand(
                        AiArtifactKind.CANDIDATE_UPDATE,
                        AiArtifactSubjectType.APPLICATION,
                        s.getApplicationId(),
                        s.getApplicationId(),
                        s.getJobId(),
                        null,
                        "candidate-update-v1",
                        null,
                        Map.of("stage", stage(s.getStatus()), "submittal_id", s.getId().toString()),
                        true,
                        key,
                        actorUserId,
                        null));
                drafted++;
            }
        }
        return new Result(drafted, already);
    }

    /** Words the candidate can read; never the client's own note. */
    static String stage(SubmittalStatus status) {
        return switch (status) {
            case INTERVIEW -> "interviewing";
            case OFFER -> "offer";
            default -> "with_client";
        };
    }

    static String isoWeek(Instant at) {
        var d = at.atZone(ZoneOffset.UTC).toLocalDate();
        return d.get(IsoFields.WEEK_BASED_YEAR) + "-W" + String.format("%02d", d.get(IsoFields.WEEK_OF_WEEK_BASED_YEAR));
    }
}
