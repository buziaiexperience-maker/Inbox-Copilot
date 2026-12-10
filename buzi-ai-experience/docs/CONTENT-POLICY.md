# Content policy

## Must
- Teach one accurate AI concept per video, at the level of the stated audience.
- Mark every factual claim and check it against sources the fact checker actually retrieved. Claims that are not "supported" raise the episode's risk class; any "contradicted" claim fails it. AI-news episodes and high-risk episodes need a person's approval even in fully autonomous mode.
- Use only original or properly licensed assets. Every asset is registered with its license, commercial-use flag and checksum; an asset without a commercial-use license fails the copyright gate.
- Disclose AI-generated content as each platform requires.

## Must not
- Invent statistics, quotes, studies, trends or sources.
- Claim a topic is trending without evidence from search results.
- Imitate real people's voices, faces or names, or existing characters, shows or channels. The one exception is the channel owner, Buzi: his own footage, voice and AI clone may appear, with his recorded consent on file, and every clone line is approved by him before publishing.
- Give medical, legal or financial advice; cover elections or partisan politics; target children specifically.
- Use engagement bait that misleads ("you won't believe…" without payoff), fake giveaways or fake urgency.
- Buy views, likes, follows or comments, use engagement pods, or spend on ads without written approval from the owner.

## Enforcement
Quality gates (`src/workflow/gates.js`): encoding (both platforms), duration, loudness, clipping, subtitle sync, accessibility (captions file plus alt text for every scene), fact check, copyright eligibility, structure, teaches a concept, metadata limits, duplicate risk. **Any mandatory failure blocks publishing.** There is no override flag in code. After the configured number of regenerations an episode is quarantined for a person to review.
