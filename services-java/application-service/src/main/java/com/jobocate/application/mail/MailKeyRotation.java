package com.jobocate.application.mail;

import java.security.GeneralSecurityException;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * IATS-273: reseals every DKIM key and thread token with the current {@code JOBOCATE_MAIL_KEY},
 * opening old values with {@code JOBOCATE_MAIL_KEY_PREVIOUS}. Run once after a rotation, at start-up
 * ({@code JOBOCATE_MAIL_RESEAL_ON_START=true}) or through the internal endpoint; then the previous key
 * can be removed. Values already on the current key are left alone, so running it twice is harmless.
 * A value neither key opens is counted and left as it is, never deleted.
 */
@Component
public class MailKeyRotation implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(MailKeyRotation.class);

    private final NamedParameterJdbcTemplate jdbc;
    private final MailSettings settings;
    private final boolean onStart;

    public MailKeyRotation(NamedParameterJdbcTemplate jdbc, MailSettings settings,
                           @Value("${jobocate.mail.reseal-on-start:false}") boolean onStart) {
        this.jdbc = jdbc;
        this.settings = settings;
        this.onStart = onStart;
    }

    public record Result(int resealed, int unreadable) {}

    @Override
    public void run(ApplicationArguments args) {
        if (onStart && settings.enabled()) {
            Result r = reseal();
            log.info("mail key reseal: {} resealed, {} unreadable", r.resealed(), r.unreadable());
        }
    }

    @Transactional
    public Result reseal() {
        if (!settings.enabled()) throw MailErrors.notConfigured();
        int[] done = {0, 0};
        SecretBox dkim = settings.box(MailDomainService.PURPOSE);
        for (Map<String, Object> r : jdbc.queryForList(
                "SELECT id, tenant_id, dkim_private_key_enc AS v FROM agency_mail_domains FOR UPDATE", Map.of())) {
            reseal(dkim, r, "UPDATE agency_mail_domains SET dkim_private_key_enc = :v, updated_at = now() WHERE id = :id", done);
        }
        SecretBox tokens = settings.box(SubmittalMailService.THREAD_TOKEN);
        for (Map<String, Object> r : jdbc.queryForList(
                "SELECT id, tenant_id, token_enc AS v FROM mail_threads FOR UPDATE", Map.of())) {
            reseal(tokens, r, "UPDATE mail_threads SET token_enc = :v WHERE id = :id", done);
        }
        return new Result(done[0], done[1]);
    }

    private void reseal(SecretBox box, Map<String, Object> r, String update, int[] done) {
        String sealed = (String) r.get("v");
        if (box.current(sealed)) return;
        UUID id = (UUID) r.get("id");
        String bound = r.get("tenant_id") + "|" + id;
        try {
            byte[] plain = box.open(sealed, bound);
            jdbc.update(update, new MapSqlParameterSource("v", box.seal(plain, bound)).addValue("id", id));
            done[0]++;
        } catch (GeneralSecurityException e) {
            done[1]++;
        }
    }
}
