# security policy

## reporting a vulnerability

please report it privately, not in a public issue or discussion.

use github private vulnerability reporting on the public repo: open github.com/MOQ1-dev/moq1, go to the security tab, and choose "report a vulnerability". there is no email address for this on purpose; the report form keeps the conversation private and ties it to the repo.

give us enough to reproduce it: what you ran, what you expected, what happened, and the version or commit. do not include real personal or health data; use the twin or made-up values.

## what is in scope

- the CLI, the device twin and the MCP server (`moq1`, in `twin/`)
- the typescript SDK (`sdk/ts/`) and the code generator that writes it
- the white-label web app (`apps/whitelabel-web/`) and the playground
- the website (`site/`)
- the protocol specs (`platforms/`, `devices/`) when a wrong or unsafe description could hurt someone building on it
- the release and CI setup (workflows, release files, attestations)

## what is out of scope

- forks of this repo, and apps or services that third parties build on MOQ1. report those to their owners.
- the firmware of the real band. we do not write it. if you find a problem there, report it to us anyway: we pass it on to the maker without naming you, unless you ask us to.
- anything that needs physical access to a device you already control, unless it breaks a promise this repo makes.

## what we do

1. acknowledge your report.
2. assess it and tell you whether we agree it is a vulnerability and how serious we think it is.
3. fix it, and publish a security advisory on the repo when the fix is out.
4. credit you in the advisory if you want that; say so in your report, and tell us the name to use.

we keep reports private until a fix is available.

## supported versions

only `main` and the latest release get security fixes. there is no long-term support for older releases.

## verifying what you download

official downloads come with checksums and build attestations: see [docs/verify-releases.md](docs/verify-releases.md). the places we publish are listed in [docs/official-sources.md](docs/official-sources.md).
