package com.jobocate.application.api;

import com.jobocate.application.application.NextStepService;
import com.jobocate.application.application.NextStepService.Holder;
import com.jobocate.application.application.NextStepService.Mine;
import com.jobocate.application.application.NextStepService.NextStep;
import com.jobocate.application.application.NextStepService.SubjectType;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Next steps with a date (IATS-267). Recruiters and firm admins only; see SecurityConfig. */
@RestController
@RequestMapping("/api/v1/next-steps")
public class NextStepController {

    private final NextStepService service;

    public NextStepController(NextStepService service) {
        this.service = service;
    }

    @GetMapping
    public List<NextStep> about(
            @RequestParam("subjectType") SubjectType subjectType, @RequestParam("subjectId") UUID subjectId) {
        return service.about(subjectType, subjectId);
    }

    @GetMapping("/mine")
    public Mine mine(@RequestParam("until") LocalDate until) {
        return service.mine(until);
    }

    @GetMapping("/holders")
    public List<Holder> holders() {
        return service.holders();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public NextStep add(@RequestBody AddRequest body) {
        return service.add(body.subjectType(), body.subjectId(), body.body(), body.dueOn());
    }

    @PostMapping("/{id}/move")
    public NextStep move(@PathVariable("id") UUID id, @RequestBody MoveRequest body) {
        return service.move(id, body.dueOn());
    }

    @PostMapping("/{id}/done")
    public NextStep done(@PathVariable("id") UUID id) {
        return service.finish(id, true);
    }

    @PostMapping("/{id}/reopen")
    public NextStep reopen(@PathVariable("id") UUID id) {
        return service.finish(id, false);
    }

    @PostMapping("/handover")
    public HandoverResult handOver(@RequestBody HandoverRequest body) {
        return new HandoverResult(service.handOver(body.fromUserId(), body.toUserId()));
    }

    public record AddRequest(SubjectType subjectType, UUID subjectId, String body, LocalDate dueOn) {}

    public record MoveRequest(LocalDate dueOn) {}

    public record HandoverRequest(UUID fromUserId, UUID toUserId) {}

    public record HandoverResult(int moved) {}
}
