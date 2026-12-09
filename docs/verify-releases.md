# verify a release download

every release of MOQ1 on github.com/MOQ1-dev/moq1 ships these files:

- the python wheel and source archive of the `moq1` CLI
- the typescript SDK tarball
- the white-label web app bundle (`moq1-whitelabel-web.tar.gz`)
- `SHA256SUMS`, one checksum line per file above

two checks are worth doing. they prove different things, so do both if the download matters.

## 1. the checksum: is the file intact?

download the files and `SHA256SUMS` into one folder, then run, on linux:

```sh
sha256sum -c SHA256SUMS
```

on macos:

```sh
shasum -a 256 -c SHA256SUMS
```

each line should end in `OK`. what this proves: the file you have is byte for byte the file the checksum list names, so it was not damaged or changed on the way to you. what it does not prove: that the list itself is ours. someone who can swap a file can swap the list next to it. that is what the second check is for.

## 2. the attestation: did our build make it?

with the github CLI (`gh`) installed and signed in:

```sh
gh attestation verify <file> --repo MOQ1-dev/moq1
```

replace `<file>` with the path to the download (for example the wheel). for a tagged release, you can be stricter and require the release workflow and the tag:

```sh
gh attestation verify <file> --repo MOQ1-dev/moq1 \
  --signer-workflow MOQ1-dev/moq1/.github/workflows/release.yml \
  --source-ref refs/tags/<version tag>
```

what this proves: the file's SHA256 matches a signed record that a workflow run in the `MOQ1-dev/moq1` repo produced it, from a specific commit. github signs that record, so it cannot be forged by someone who only controls a mirror or a download link. what it does not prove: that the code in that commit is free of mistakes. read the source if that matters to you.

if `gh attestation verify` says it found no attestation, or one from a different repo, do not use the file. check the address you downloaded it from against [official-sources.md](official-sources.md).

## what is not covered

- there are no packages on pypi or npm yet, so there is nothing to check there. see [official-sources.md](official-sources.md).
- forks have no attestation from `MOQ1-dev/moq1`, by design. a fork is not MOQ1.
- to report a problem with a release, see [../SECURITY.md](../SECURITY.md).
