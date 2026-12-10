# ADR-0002: FFmpeg + Chromium layers instead of Remotion
Status: accepted

**Context.** The spec suggests FFmpeg and/or Remotion. Remotion adds a React build, a bundler and its own licensing terms for companies.
**Decision.** Render each scene's brand graphics as transparent PNG layers with headless Chromium from HTML/SVG templates, then animate, compose, caption (ASS) and mix in FFmpeg.
**Consequences.** Simple dependencies, fast renders (about 2 min for a 47 s video on a small machine), full control of encoding and loudness. Motion is limited to what FFmpeg expressions can do (slides, zooms, pops, fades), not arbitrary per-frame animation.
