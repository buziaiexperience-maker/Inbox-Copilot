# ADR-0004: espeak-ng as the default voice
Status: accepted (temporary)

**Context.** Hosted TTS costs money, needs keys and licensing review; the characters are robots.
**Decision.** Use espeak-ng locally with per-character voices, pitch and a pronunciation dictionary. Durations are measured from the real audio, so captions stay in sync whatever provider is used.
**Consequences.** Free and offline, with clear licensing, but the voice sounds robotic and dated, which may limit retention. A hosted natural voice is backlog item 5 and plugs in behind the same `ttsProvider` interface.
