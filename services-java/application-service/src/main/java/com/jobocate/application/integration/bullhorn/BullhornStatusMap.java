package com.jobocate.application.integration.bullhorn;

import com.jobocate.application.infrastructure.persistence.SubmittalEntity.SubmittalStatus;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Bullhorn JobSubmission statuses are words each firm sets up, so the mapping is configuration:
 * {@code "Submitted=CLIENT_REVIEWING;Interview Scheduled=INTERVIEW;..."}. Inbound, any listed word
 * maps to its status (case-insensitive). Outbound, a status uses the first word listed for it.
 * Words not listed are left alone in both directions.
 */
@Component
public class BullhornStatusMap {

    static final String DEFAULT =
            "Submitted=CLIENT_REVIEWING;Client Submission=CLIENT_REVIEWING;"
                    + "Interview Scheduled=INTERVIEW;Interviewing=INTERVIEW;"
                    + "Offer Extended=OFFER;Placed=OFFER;"
                    + "Client Rejected=CLIENT_PASSED";

    private final Map<String, SubmittalStatus> inbound = new LinkedHashMap<>();
    private final Map<SubmittalStatus, String> outbound = new EnumMap<>(SubmittalStatus.class);

    public BullhornStatusMap(@Value("${jobocate.bullhorn.status-map:" + DEFAULT + "}") String spec) {
        for (String pair : spec.split(";")) {
            int eq = pair.lastIndexOf('=');
            if (eq <= 0) continue;
            String word = pair.substring(0, eq).strip();
            SubmittalStatus status = SubmittalStatus.valueOf(pair.substring(eq + 1).strip());
            if (!SubmittalStatus.CLIENT_SET.contains(status)) {
                throw new IllegalArgumentException("Bullhorn status can only map to a client status: " + status);
            }
            inbound.put(word.toLowerCase(Locale.ROOT), status);
            outbound.putIfAbsent(status, word);
        }
    }

    public Optional<SubmittalStatus> fromBullhorn(String word) {
        return word == null ? Optional.empty() : Optional.ofNullable(inbound.get(word.strip().toLowerCase(Locale.ROOT)));
    }

    public Optional<String> toBullhorn(SubmittalStatus status) {
        return Optional.ofNullable(outbound.get(status));
    }
}
