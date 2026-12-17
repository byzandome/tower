# Security policy

Tower handles personal data, credit balances and building access records, so security reports are taken seriously.

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Report it privately through GitHub: [Report a vulnerability](https://github.com/byzandome/tower/security/advisories/new).

Include:

- what is affected (app, endpoint or package) and the commit or version;
- steps to reproduce, or a proof of concept;
- the impact you expect, such as data exposure or privilege escalation.

Tower is maintained by one person, so replies are best effort. You can expect an acknowledgement first and then updates in the advisory thread. Please keep the details private until a fix is published, and we will credit you in the advisory if you want.

## Supported versions

Tower is in the planning stage and has no releases yet. Once releases exist, only the latest release of each app receives security fixes.

## Scope

In scope: the code in this repository, including the API, the web and admin apps, and the iOS and Android apps.

Out of scope: third-party services Tower integrates with, self-hosted deployments that deviate from the documentation, and findings that need physical access to a user's device.

## Secrets

Never commit credentials, keys or personal data. Secret scanning with push protection is enabled on this repository. If you find a secret in the history, report it privately as above.
