# ADR-0001: Deterministic orchestrator, AI agents as pure workers
Status: accepted

**Context.** Agents can be wrong, manipulated by retrieved content, or fail mid-task. Publishing is irreversible.
**Decision.** Agents return schema-validated JSON and cannot change state or call side-effecting tools. A deterministic orchestrator owns the state machine, retries, locks, gates and publishing.
**Consequences.** Behaviour is testable with demo agents; a prompt-injection can at worst produce bad content that the gates and reviewers see, not an unauthorised action. Agent autonomy is limited by design.
