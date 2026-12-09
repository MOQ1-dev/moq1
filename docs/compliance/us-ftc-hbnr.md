# FTC health breach notification rule

last checked: 2026-12-09

## does it apply to your app

the rule (16 CFR part 318, updated in 2024 to cover health apps) applies to businesses that are not covered by hipaa and that are:

- vendors of personal health records (phr): for example a health app that draws data from more than one source, such as user input plus a wearable;
- phr related entities: businesses that offer products or services through a phr vendor, or that send identifiable health information to or access it from a phr;
- third-party service providers that handle health information for them (hosting, billing, storage).

a consumer app that reads a fitness band and shows heart rate, sleep and steps for the user is a likely candidate. hipaa covered entities, and business associates acting only as such, are outside this rule.

## what counts as health data here

"phr identifiable health information": identifiable information about a person's health or care that is held in the phr. hr, hrv, spo2, sleep, temperature and step data tied to an account count. only unsecured (not encrypted) data triggers notice, and the rule covers electronic data only.

## what you must do

### consent

a "breach of security" is not only hacking: it is unauthorised acquisition of unsecured data, and the ftc says an unauthorised disclosure counts, for example sending health data to an advertising network or analytics tool without the person's authorisation. get clear, specific consent before any such sharing, and do not share by default.

### notices

see breaches below for notices after an incident. separately, section 5 of the ftc act bans deceptive and unfair practices: what your privacy text says must match what the app does, and burying data sharing in fine print is risky.

### where data may live

no location rule. if you use service providers, they must notify you of a breach, and you stay responsible towards users. encrypt stored and transmitted health data: encrypted data does not trigger notice.

### deletion and user rights

no deletion right in this rule. section 5 still applies: do what you promise about deletion and retention.

### breaches

- individuals: without unreasonable delay and no later than 60 calendar days after discovery.
- ftc: 500 or more people, at the same time as individuals and within 60 calendar days; fewer than 500, within 60 calendar days after the end of the calendar year; use the ftc online form.
- media: when 500 or more residents of a state or territory are affected, notify prominent media there within 60 calendar days.
- substitute notice (website home page for 90 days, or major media, with a toll-free number for 90 days) if you cannot reach 10 or more people.
- a law enforcement request can delay notice.

## what MOQ1 gives you

the band data stays on the user's device by default; MOQ1 runs no server and stores nothing, so nothing is sent to advertisers by MOQ1. the white-label app has export and deletion. if you add a backend or analytics, the rule can start to apply to you.

## sources

- [FTC, complying with the health breach notification rule](https://www.ftc.gov/business-guidance/resources/complying-ftcs-health-breach-notification-rule-0) — who is covered, what a breach is, notice timelines and thresholds.

only this one official page was read in full. 16 CFR part 318 on ecfr.gov and the federal register notice of the 2024 amendment were not opened (redirected by the site).

not legal advice; MOQ1 is not responsible for the builder's compliance.
