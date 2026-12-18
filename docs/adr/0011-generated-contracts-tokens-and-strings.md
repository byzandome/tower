# API clients, design tokens and strings are generated from one source each

With five clients on three technologies, hand-copying drifts. The OpenAPI spec generates the Swift, Kotlin and TypeScript clients; a design-token package (Style Dictionary) emits CSS, Swift and Kotlin; one i18n catalog (es and en) converts to `xcstrings` and `strings.xml`. CI fails when generated output differs from the source. The API reads the same catalog for emails and notifications (ADR 0015).

## Considered Options

- Generate clients only and handle tokens and strings by hand per platform: less tooling, but visuals and translations diverge.
- Hand-written clients: full control, but every API change is repeated three times.
