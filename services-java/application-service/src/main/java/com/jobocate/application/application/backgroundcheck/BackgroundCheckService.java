package com.jobocate.application.application.backgroundcheck;

import com.jobocate.application.application.backgroundcheck.BackgroundCheckProvider.OrderRequest;
import com.jobocate.application.application.backgroundcheck.BackgroundCheckProvider.Ordered;
import com.jobocate.application.application.backgroundcheck.BackgroundCheckProvider.ProviderException;
import com.jobocate.application.application.backgroundcheck.BackgroundCheckProvider.Snapshot;
import com.jobocate.application.domain.ApplicationErrorCodes;
import com.jobocate.application.domain.ApplicationException;
import com.jobocate.application.domain.backgroundcheck.CheckKind;
import com.jobocate.application.domain.backgroundcheck.CheckResult;
import com.jobocate.application.domain.backgroundcheck.CheckStatus;
import com.jobocate.application.infrastructure.events.AuditRecorder;
import com.jobocate.application.infrastructure.persistence.ApplicationEntity;
import com.jobocate.application.infrastructure.persistence.ApplicationJpaRepository;
import com.jobocate.application.infrastructure.persistence.ApplicationStatus;
import com.jobocate.application.infrastructure.persistence.BackgroundCheckEventEntity;
import com.jobocate.application.infrastructure.persistence.BackgroundCheckEventJpaRepository;
import com.jobocate.application.infrastructure.persistence.BackgroundCheckOrderEntity;
import com.jobocate.application.infrastructure.persistence.BackgroundCheckOrderJpaRepository;
import com.jobocate.application.infrastructure.persistence.BackgroundCheckSettingsEntity;
import com.jobocate.application.infrastructure.persistence.BackgroundCheckSettingsJpaRepository;
import com.jobocate.platform.security.HostedEnvironmentGuard;
import com.jobocate.platform.security.JobocateAuthentication;
import com.jobocate.platform.security.Role;
import com.jobocate.platform.security.UserContext;
import com.jobocate.platform.tenant.TenantContext;
import java.time.Instant;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Background checks through a partner (IATS-230).
 *
 * <ul>
 *   <li>Every read and write is scoped to the tenant from trusted auth. Partner updates name only the
 *       partner's case, so they are matched by provider and case id and then use the order's tenant.
 *   <li>A check can be ordered only once a person has made an offer (OFFERED or HIRED). That is the
 *       fair-chance practice for criminal records, and we apply it to every kind except one: an
 *       identity-only check (IATS-248) can also be ordered once interviews start, so the person
 *       in the final interview is confirmed to be the person who applied.
 *   <li>The partner invites the candidate and collects consent and personal details. We keep the
 *       candidate's email only for the partner call, never in our tables.
 *   <li>Nothing here changes an application. A result is information for a person.
 * </ul>
 */
@Service
public class BackgroundCheckService {

    private static final Logger log = LoggerFactory.getLogger(BackgroundCheckService.class);

    /** Version of the disclosure the recruiter confirms the candidate was given before ordering. */
    public static final String DISCLOSURE_VERSION = "2026-12-01";

    static final int MAX_LIMIT = 500;
    private static final Set<ApplicationStatus> ORDERABLE = EnumSet.of(ApplicationStatus.OFFERED, ApplicationStatus.HIRED);
    /** Identity alone is not a record check, so it may run before the final interview. */
    private static final Set<ApplicationStatus> IDENTITY_ORDERABLE = EnumSet.of(
            ApplicationStatus.INTERVIEW_SCHEDULED, ApplicationStatus.INTERVIEWED, ApplicationStatus.OFFERED, ApplicationStatus.HIRED);
    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]{1,64}@[^@\\s]+\\.[^@\\s]{2,}$");

    private final BackgroundCheckOrderJpaRepository orders;
    private final BackgroundCheckEventJpaRepository events;
    private final BackgroundCheckSettingsJpaRepository settings;
    private final ApplicationJpaRepository applications;
    private final Map<String, BackgroundCheckProvider> providers;
    private final AuditRecorder audit;
    private final TransactionTemplate tx;
    private final String defaultProvider;
    private final String environment;

    public BackgroundCheckService(
            BackgroundCheckOrderJpaRepository orders,
            BackgroundCheckEventJpaRepository events,
            BackgroundCheckSettingsJpaRepository settings,
            ApplicationJpaRepository applications,
            List<BackgroundCheckProvider> providers,
            AuditRecorder audit,
            PlatformTransactionManager txManager,
            @Value("${jobocate.background-checks.default-provider:mock}") String defaultProvider) {
        this.orders = orders;
        this.events = events;
        this.settings = settings;
        this.applications = applications;
        this.providers = providers.stream().collect(Collectors.toMap(BackgroundCheckProvider::key, Function.identity()));
        this.audit = audit;
        this.tx = new TransactionTemplate(txManager);
        this.defaultProvider = defaultProvider;
        this.environment = HostedEnvironmentGuard.currentEnvironment();
    }

    public record OrderCommand(UUID applicationId, Set<CheckKind> kinds, String candidateEmail, boolean disclosureGiven) {}

    public record SettingsCommand(String provider, String providerGroupId, Integer adverseWaitBusinessDays) {}

    /** What a firm sees: settings in effect, falling back to the platform default partner. */
    public record EffectiveSettings(String provider, String providerGroupId, int adverseWaitBusinessDays, boolean saved) {}

    // ---------------------------------------------------------------- ordering

    /**
     * Saves the order, then calls the partner outside any transaction, then records the outcome. If
     * the partner refuses, the order stays as ORDER_FAILED (visible, never retried silently) and the
     * caller gets a 502.
     */
    public BackgroundCheckOrderEntity order(OrderCommand cmd) {
        UUID tenant = TenantContext.requireTenant();
        UUID actor = UserContext.currentUserOrNull();
        if (cmd.applicationId() == null) throw invalid("applicationId is required");
        if (cmd.kinds() == null || cmd.kinds().isEmpty()) throw invalid("Choose at least one check");
        if (cmd.candidateEmail() == null || !EMAIL.matcher(cmd.candidateEmail().strip()).matches()) {
            throw invalid("A valid candidate email is required; the partner sends the invite there");
        }
        if (!cmd.disclosureGiven()) {
            throw invalid("Confirm the candidate was told a background check will be run before ordering");
        }
        EffectiveSettings effective = effectiveSettings(tenant);
        BackgroundCheckProvider provider = usableProvider(effective.provider());

        BackgroundCheckOrderEntity created;
        try {
            created = tx.execute(s -> {
                ApplicationEntity app = applications
                        .findByTenantIdAndId(tenant, cmd.applicationId())
                        .orElseThrow(() -> new ApplicationException(
                                ApplicationErrorCodes.APPLICATION_NOT_FOUND, HttpStatus.NOT_FOUND, "Application not found"));
                boolean identityOnly = cmd.kinds().equals(Set.of(CheckKind.IDENTITY));
                if (!(identityOnly ? IDENTITY_ORDERABLE : ORDERABLE).contains(app.getStatus())) {
                    throw new ApplicationException(
                            ApplicationErrorCodes.BACKGROUND_CHECK_TOO_EARLY,
                            HttpStatus.CONFLICT,
                            identityOnly
                                    ? "Schedule an interview before ordering an identity check"
                                    : "Make an offer before ordering a background check; before that, only the identity check can be ordered, once interviews start");
                }
                if (orders.existsByTenantIdAndApplicationIdAndStatusIn(tenant, app.getId(), CheckStatus.OPEN)) {
                    throw duplicate();
                }
                BackgroundCheckOrderEntity o = orders.saveAndFlush(new BackgroundCheckOrderEntity(
                        UUID.randomUUID(), tenant, app, provider.key(), cmd.kinds(), DISCLOSURE_VERSION, actor));
                Map<String, Object> meta = new LinkedHashMap<>();
                meta.put("provider", provider.key());
                meta.put("check_kinds", String.join(",", o.getCheckKinds().stream().map(Enum::name).toList()));
                meta.put("disclosure_version", DISCLOSURE_VERSION);
                meta.put("application_id", app.getId().toString());
                timeline(o, "ORDER_REQUESTED", null, CheckStatus.ORDERING, actor, meta);
                audit.record(tenant, "background_check.ordered", "background_check", o.getId(), meta);
                return o;
            });
        } catch (DataIntegrityViolationException race) {
            throw duplicate();
        }

        try {
            Ordered ordered = provider.order(new OrderRequest(
                    tenant, effective.providerGroupId(), created.getId(), cmd.candidateEmail().strip(), cmd.kinds()));
            return tx.execute(s -> {
                BackgroundCheckOrderEntity o = orders.findById(created.getId()).orElseThrow();
                o.setProviderCaseId(ordered.providerCaseId());
                CheckStatus to = ordered.status() == null ? CheckStatus.INVITED : ordered.status();
                o.setStatus(to);
                o.setLastSyncedAt(Instant.now());
                timeline(o, "PARTNER_ACCEPTED", CheckStatus.ORDERING, to, actor, Map.of());
                return o;
            });
        } catch (ProviderException e) {
            log.warn("background check order failed order={} provider={} code={}", created.getId(), provider.key(), e.code());
            tx.executeWithoutResult(s -> {
                BackgroundCheckOrderEntity o = orders.findById(created.getId()).orElseThrow();
                o.setStatus(CheckStatus.ORDER_FAILED);
                o.setFailureCode(e.code());
                o.setClosedAt(Instant.now());
                timeline(o, "ORDER_FAILED", CheckStatus.ORDERING, CheckStatus.ORDER_FAILED, actor, Map.of("code", e.code()));
                audit.record(tenant, "background_check.order_failed", "background_check", o.getId(), Map.of("code", e.code()));
            });
            throw new ApplicationException(
                    ApplicationErrorCodes.BACKGROUND_CHECK_PROVIDER_ERROR,
                    HttpStatus.BAD_GATEWAY,
                    "The background check partner did not accept the order (" + e.code() + ")");
        }
    }

    // ---------------------------------------------------------------- reads

    public List<BackgroundCheckOrderEntity> list(boolean openOnly, int limit) {
        UUID tenant = TenantContext.requireTenant();
        PageRequest page = PageRequest.of(0, Math.max(1, Math.min(limit, MAX_LIMIT)));
        return openOnly
                ? orders.findByTenantIdAndStatusInOrderByOrderedAtDesc(tenant, CheckStatus.OPEN, page)
                : orders.findByTenantIdOrderByOrderedAtDesc(tenant, page);
    }

    public List<BackgroundCheckOrderEntity> forApplication(UUID applicationId) {
        return orders.findByTenantIdAndApplicationIdOrderByOrderedAtDesc(TenantContext.requireTenant(), applicationId);
    }

    public BackgroundCheckOrderEntity get(UUID id) {
        return load(TenantContext.requireTenant(), id);
    }

    public List<BackgroundCheckEventEntity> timeline(UUID id) {
        UUID tenant = TenantContext.requireTenant();
        load(tenant, id);
        return events.findByTenantIdAndOrderIdOrderByOccurredAtAsc(tenant, id);
    }

    /** Link to the report at the partner; only once there is a result. */
    public Optional<String> reportUrl(BackgroundCheckOrderEntity o) {
        if (o.getResult() == null || o.getProviderCaseId() == null) return Optional.empty();
        BackgroundCheckProvider p = providers.get(o.getProvider());
        return p == null ? Optional.empty() : Optional.ofNullable(p.reportUrl(o.getProviderCaseId()));
    }

    // ---------------------------------------------------------------- changes

    public BackgroundCheckOrderEntity cancel(UUID id) {
        UUID tenant = TenantContext.requireTenant();
        UUID actor = UserContext.currentUserOrNull();
        BackgroundCheckOrderEntity current = load(tenant, id);
        if (!current.getStatus().isOpen() || current.getStatus() == CheckStatus.ORDERING) {
            throw invalidState("Only an order the partner is working on can be cancelled");
        }
        BackgroundCheckProvider provider = providerOrFail(current.getProvider());
        try {
            provider.cancel(current.getProviderCaseId());
        } catch (ProviderException e) {
            if (BackgroundCheckProvider.CANCEL_AT_PARTNER.equals(e.code())) {
                throw invalidState("Cancel this check in the partner's portal; the status here updates when they confirm");
            }
            throw new ApplicationException(
                    ApplicationErrorCodes.BACKGROUND_CHECK_PROVIDER_ERROR,
                    HttpStatus.BAD_GATEWAY,
                    "The background check partner did not cancel the order (" + e.code() + ")");
        }
        return tx.execute(s -> {
            BackgroundCheckOrderEntity o = load(tenant, id);
            CheckStatus from = o.getStatus();
            o.setStatus(CheckStatus.CANCELLED);
            o.setClosedAt(Instant.now());
            o.setUpdatedByUserId(actor);
            timeline(o, "CANCELLED", from, CheckStatus.CANCELLED, actor, Map.of());
            audit.record(tenant, "background_check.cancelled", "background_check", o.getId(), Map.of("from", from.name()));
            return o;
        });
    }

    /** A recruiter asks for the partner's latest view now, instead of waiting for a webhook. */
    public BackgroundCheckOrderEntity refresh(UUID id) {
        BackgroundCheckOrderEntity o = load(TenantContext.requireTenant(), id);
        if (o.getProviderCaseId() == null) return o;
        return sync(o.getProvider(), o.getProviderCaseId()).orElse(o);
    }

    /**
     * Pulls the partner's current view of a case and records any change. Webhooks call this with the
     * partner's case id, so it is safe to call repeatedly and in any order: the partner's current
     * state always wins over whatever event triggered the call.
     *
     * @return empty if no order matches (e.g. a case ordered outside Insyght)
     */
    public Optional<BackgroundCheckOrderEntity> sync(String providerKey, String providerCaseId) {
        Optional<BackgroundCheckOrderEntity> found = orders.findByProviderAndProviderCaseId(providerKey, providerCaseId);
        if (found.isEmpty()) return Optional.empty();
        if (found.get().getStatus() == CheckStatus.ORDER_FAILED) return found;
        Snapshot snap;
        try {
            snap = providerOrFail(providerKey).fetch(providerCaseId);
        } catch (ProviderException e) {
            throw new ApplicationException(
                    ApplicationErrorCodes.BACKGROUND_CHECK_PROVIDER_ERROR,
                    HttpStatus.BAD_GATEWAY,
                    "The background check partner could not be reached (" + e.code() + ")");
        }
        UUID id = found.get().getId();
        return Optional.ofNullable(tx.execute(s -> apply(orders.findById(id).orElseThrow(), snap)));
    }

    private BackgroundCheckOrderEntity apply(BackgroundCheckOrderEntity o, Snapshot snap) {
        UUID tenant = o.getTenantId();
        UUID actor = UserContext.currentUserOrNull();
        CheckStatus from = o.getStatus();
        if (snap.status() != null && snap.status() != from && from != CheckStatus.ORDERING) {
            o.setStatus(snap.status());
            o.setClosedAt(snap.status().isOpen() ? null : Instant.now());
            timeline(o, "STATUS_CHANGED", from, snap.status(), actor, Map.of());
            audit.record(tenant, "background_check.status_changed", "background_check", o.getId(),
                    Map.of("from", from.name(), "to", snap.status().name()));
        }
        CheckResult result = snap.result();
        if (result != null && result != o.getResult()) {
            CheckResult previous = o.getResult();
            o.setResult(result);
            o.setResultReceivedAt(Instant.now());
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("result", result.name());
            if (previous != null) meta.put("previous", previous.name());
            timeline(o, "RESULT_RECEIVED", null, null, actor, meta);
            audit.record(tenant, "background_check.result_received", "background_check", o.getId(), meta);
        }
        o.setLastSyncedAt(Instant.now());
        return o;
    }

    // ---------------------------------------------------------------- settings

    public EffectiveSettings settings() {
        return effectiveSettings(TenantContext.requireTenant());
    }

    public EffectiveSettings saveSettings(SettingsCommand cmd) {
        UUID tenant = TenantContext.requireTenant();
        UUID actor = UserContext.currentUserOrNull();
        // Insyght resells one partner account (decision 2026-12-01): the partner and each firm's group
        // within it are set by Insyght staff, never by the firm, so no firm can order on another's group.
        if ((cmd.provider() != null || cmd.providerGroupId() != null) && !isInsyghtStaff()) {
            throw new ApplicationException(ApplicationErrorCodes.FORBIDDEN_TENANT_SCOPE, HttpStatus.FORBIDDEN,
                    "Insyght sets the background check partner and your firm's group. Contact Insyght support.");
        }
        if (cmd.provider() != null) usableProvider(cmd.provider());
        if (cmd.adverseWaitBusinessDays() != null
                && (cmd.adverseWaitBusinessDays() < 1 || cmd.adverseWaitBusinessDays() > 30)) {
            throw invalid("The waiting period must be between 1 and 30 business days");
        }
        if (cmd.providerGroupId() != null && cmd.providerGroupId().length() > 128) {
            throw invalid("The partner group id is too long");
        }
        tx.executeWithoutResult(s -> {
            BackgroundCheckSettingsEntity row = settings.findById(tenant)
                    .orElseGet(() -> {
                        BackgroundCheckSettingsEntity fresh = new BackgroundCheckSettingsEntity(tenant, defaultProvider);
                        fresh.setCreatedByUserId(actor);
                        return fresh;
                    });
            if (cmd.provider() != null) row.setProvider(cmd.provider());
            if (cmd.providerGroupId() != null) {
                row.setProviderGroupId(cmd.providerGroupId().isBlank() ? null : cmd.providerGroupId().strip());
            }
            if (cmd.adverseWaitBusinessDays() != null) row.setAdverseWaitBusinessDays(cmd.adverseWaitBusinessDays());
            row.setUpdatedByUserId(actor);
            settings.save(row);
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("provider", row.getProvider());
            meta.put("group_set", row.getProviderGroupId() != null);
            meta.put("adverse_wait_business_days", row.getAdverseWaitBusinessDays());
            audit.record(tenant, "background_check.settings_changed", "background_check_settings", tenant, meta);
        });
        return effectiveSettings(tenant);
    }

    EffectiveSettings effectiveSettings(UUID tenant) {
        return settings.findById(tenant)
                .map(r -> new EffectiveSettings(r.getProvider(), r.getProviderGroupId(), r.getAdverseWaitBusinessDays(), true))
                .orElseGet(() -> new EffectiveSettings(defaultProvider, null, 5, false));
    }

    // ---------------------------------------------------------------- helpers

    /** A provider we can order through here. A hosted environment never orders through a test double. */
    private BackgroundCheckProvider usableProvider(String key) {
        BackgroundCheckProvider p = providers.get(key);
        if (p == null) {
            throw new ApplicationException(
                    ApplicationErrorCodes.BACKGROUND_CHECK_NOT_CONFIGURED,
                    HttpStatus.CONFLICT,
                    "No background check partner called '" + key + "' is set up");
        }
        if (!p.isConfigured()) {
            throw new ApplicationException(
                    ApplicationErrorCodes.BACKGROUND_CHECK_NOT_CONFIGURED,
                    HttpStatus.CONFLICT,
                    "The background check partner's credentials are not set up yet");
        }
        if (!p.isReal() && !HostedEnvironmentGuard.isLocal(environment)) {
            throw new ApplicationException(
                    ApplicationErrorCodes.BACKGROUND_CHECK_NOT_CONFIGURED,
                    HttpStatus.CONFLICT,
                    "Background checks are not set up for this firm yet");
        }
        return p;
    }

    private BackgroundCheckProvider providerOrFail(String key) {
        BackgroundCheckProvider p = providers.get(key);
        if (p == null) {
            throw new ApplicationException(
                    ApplicationErrorCodes.BACKGROUND_CHECK_NOT_CONFIGURED,
                    HttpStatus.CONFLICT,
                    "The partner for this order is no longer set up");
        }
        return p;
    }

    BackgroundCheckOrderEntity load(UUID tenant, UUID id) {
        return orders.findByTenantIdAndId(tenant, id)
                .orElseThrow(() -> new ApplicationException(
                        ApplicationErrorCodes.BACKGROUND_CHECK_NOT_FOUND, HttpStatus.NOT_FOUND, "Background check not found"));
    }

    void timeline(BackgroundCheckOrderEntity o, String kind, CheckStatus from, CheckStatus to, UUID actor,
            Map<String, Object> detail) {
        events.save(new BackgroundCheckEventEntity(
                o.getTenantId(), o.getId(), kind,
                from == null ? null : from.name(), to == null ? null : to.name(), actor, detail));
    }

    private static boolean isInsyghtStaff() {
        return SecurityContextHolder.getContext().getAuthentication() instanceof JobocateAuthentication auth
                && auth.hasRole(Role.SUPER_ADMIN);
    }

    static ApplicationException invalid(String message) {
        return new ApplicationException(ApplicationErrorCodes.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
    }

    static ApplicationException invalidState(String message) {
        return new ApplicationException(ApplicationErrorCodes.BACKGROUND_CHECK_INVALID_STATE, HttpStatus.CONFLICT, message);
    }

    private static ApplicationException duplicate() {
        return new ApplicationException(
                ApplicationErrorCodes.BACKGROUND_CHECK_DUPLICATE,
                HttpStatus.CONFLICT,
                "This application already has a background check in progress");
    }
}
