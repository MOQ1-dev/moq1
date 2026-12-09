# privacy in the white-label apps

the white-label web app (`apps/whitelabel-web/`) is private by default: your users' data stays on their device, and nothing is shared until they turn it on. this page says what that means, how `region` in `brand.json` changes the defaults, and what you, the company shipping the app, must still do.

## what stays on the device

heart rate, HRV, SpO2, steps, sleep, temperature, battery, workouts and settings are stored on the user's device only. the app has no analytics, no telemetry and no requests to third parties; a build check enforces it. MOQ1 receives nothing from your app.

## consent

the first time the app starts, a consent screen explains in plain language what the app does with data and asks for an explicit opt-in. the app keeps a consent record on the device: the date and the version of the notice that was shown. the user can withdraw consent at any time in the app; if the notice changes, the app asks again.

## sharing is off until the user turns it on

webhooks and company dashboards (see [fork and build](fork-and-build.md#6-wire-the-webhook-and-the-export)) stay off, in every region, until the user turns them on after reading what is sent and to whom. turning sharing off again stops delivery straight away.

## region defaults

`region` in `brand.json` picks the notices and defaults from `apps/shared/privacy/regions.json`. that file is generated from [docs/compliance/checklist.yaml](../compliance/README.md) (the `app_defaults` of each region) and is never edited by hand; see [apps/shared/privacy](../../apps/shared/privacy/README.md). a missing or unknown region means the strictest defaults.

| region | id | response deadline for user rights | minimum age | notice languages |
|---|---|---|---|---|
| unknown (strictest) | unknown | 30 days | 16 (strictest case) | none required |
| european union | eu | 30 days (law: one month) | 16 (top of the 13 to 16 range) | none required |
| united kingdom | uk | 30 days (law: one month) | none set | none required |
| brazil | br | none set | none set | pt-BR |
| china | cn | none set | 14 | zh-CN |
| canada | ca | none set | none set | none required |
| australia | au | none set | none set | none required |
| united states (federal) | us | none set | none set | none required |
| washington state | us-wa | 45 days | none set | none required |
| california | us-ca | 45 days (deletion) | 16 (opt-in for consumers under 16) | none required |
| other us states | us-other | none set | none set | none required |

in every row sharing is off, consent is an explicit opt-in, and export and delete are always offered. "none set" means the checklist gives no number, not that no rule exists: read the page for your region in [docs/compliance](../compliance/README.md).

two things to read in the numbers. the eu and uk law says "one month"; 30 days is the working figure the white-label web app shows. the minimum age of 16 for the eu (and for an unknown region) is the top of the member-state range (13 to 16): a product choice for the strictest case, not a single legal age. the us-ca 16 is the opt-in rule for consumers under 16. an unknown region has no notice language on purpose: a language requirement belongs to a named jurisdiction, so with no region there is no language to require.

## export and delete

- export: all data as JSON, and the measurements as CSV.
- delete all: removes everything the app stored on the device, after a confirmation.

if you receive shared data on your side, deleting it there is your job (the policy template has a line for it).

## the privacy policy template

you are the controller of your users' data, not MOQ1. fill in [PRIVACY_POLICY_TEMPLATE.md](../../apps/whitelabel-web/PRIVACY_POLICY_TEMPLATE.md) (replace every `{{PLACEHOLDER}}`, keep the sections for the places your users are in, have your own counsel review it), publish it on your own page and set `privacyPolicy` in `brand.json` to that page. if you do not, the app links the bundled template page, which is only a template and says so.

## languages

every UI string, including the consent and privacy notices, ships in EN, PT-BR, ES and FR. to add a language, add one strings file in [apps/shared/](../../apps/shared/) under `strings/` (see its README for the format).

not legal advice; MOQ1 is not responsible for the builder's compliance.
