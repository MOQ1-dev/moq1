# official sources

these are the only places MOQ1 publishes. if something that claims to be MOQ1 is not listed here, it is not ours.

## where we publish

| what | where |
|---|---|
| code, specs, docs, releases | github.com/MOQ1-dev/moq1 |
| the manual | github.com/MOQ1-dev/manual |
| website | https://moq1.dev (also www.moq1.dev) |
| website, technical fallback | https://moq1-site.moq1.workers.dev (the same site, served straight from cloudflare; only if moq1.dev does not answer) |
| news | x: @MOQ1_dev |

all repos are under the `MOQ1-dev` organization on github. the organization name is the first thing to check.

## packages

none. we have not published anything to pypi or npm yet. the CLI runs from a clone: `uvx --from . moq1 --help`. a package on pypi, npm or anywhere else that calls itself MOQ1 is not ours until this page lists it.

## forks are not MOQ1

anyone may fork the code under its license, and that is fine. but a fork, or a site, app, band or package built from one, is not MOQ1 and does not speak for it. to tell the real thing from a copy:

- the organization is `MOQ1-dev`, not a similar name, and the address is exactly one of the ones above.
- release files carry a build attestation from `MOQ1-dev/moq1` and match `SHA256SUMS`. how to check: [verify-releases.md](verify-releases.md).
- we never ask for a payment, a password or a token in a repo, an issue or a direct message. ordering is described in [../ORDERING.md](../ORDERING.md).

to report an impostor or a security problem, see [../SECURITY.md](../SECURITY.md).
