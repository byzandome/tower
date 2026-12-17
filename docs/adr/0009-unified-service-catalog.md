# One service catalog instead of separate amenity, food and valet modules

The original had amenities, food and valet parking as separate modules with duplicated flows. Tower models a **Service** as **Reservable**, **Requestable**, or both. Services with special rules (such as valet with a licence plate) are internal TypeScript modules registered against a common contract, and administrators add custom fields and configure request states per **Service**. There is no runtime plugin loading.

## Considered Options

- Plugins loaded at runtime: more flexible, but brings sandboxing, versioning and security cost.
- Configuration and webhooks only: cannot express special logic.
- Keep the original separate modules: faster to port, but every new service needs new code.
