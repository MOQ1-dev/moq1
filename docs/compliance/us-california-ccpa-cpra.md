# california CCPA / CPRA

last checked: 2026-12-09

## does it apply to your app

the CCPA (as amended by the CPRA) applies to for-profit businesses that do business in california and meet any one of these:

- annual gross revenue over 25 million usd (the figure is adjusted over time; check the current one at the cppa);
- buy, sell or share the personal information of 100,000 or more california residents or households;
- get 50% or more of annual revenue from selling california residents' personal information.

a small startup under all three thresholds is outside it. nonprofits and government agencies generally are too. medical information governed by hipaa is carved out; a consumer wellness app is not.

## what counts as health data here

"sensitive personal information" includes information about health. heart rate, hrv, spo2, sleep and temperature tied to a person count as personal information, and health-related data is in the sensitive category. biometric information processed to identify someone is also sensitive.

## what you must do

### consent

no general opt-in for collection. selling or sharing (sharing means cross-context behavioural advertising) must be opt-out, and for consumers under 16 it needs opt-in (parent or guardian under 13, the teen at 13 to 15).

### notices

give a notice at collection, at or before the point of collection: the categories collected, the purposes, whether you sell or share, and a link to your privacy policy. if you sell or share, show a "do not sell or share my personal information" link and honour global privacy control signals. if you use sensitive data beyond the limited purposes the regulations allow, offer a "limit the use of my sensitive personal information" link.

### where data may live

no location rule. use service providers under contracts, and keep security reasonable.

### deletion and user rights

consumers can ask to delete (you tell your service providers to delete too, subject to exceptions), to know and correct, to opt out of sale and sharing, and to limit use of sensitive personal information to purposes such as providing the service they asked for. respond to deletion within 45 calendar days (extendable by 45); opt-out and limit requests as soon as feasible and within 15 business days.

### breaches

california has a data breach law and a private right of action for certain breaches of unencrypted personal data. we did not confirm those details from official pages; check the cppa and the attorney general. the ftc rule may also apply ([us-ftc-hbnr.md](us-ftc-hbnr.md)).

the california confidentiality of medical information act (CMIA) is not covered here because we could not confirm its reach for apps from an official page.

## what MOQ1 gives you

the band data stays on the user's device by default; MOQ1 runs no server and stores nothing, so nothing is sold or shared by MOQ1. the white-label app has export and deletion.

## sources

- [california attorney general, CCPA](https://oag.ca.gov/privacy/ccpa) — thresholds, sensitive personal information, rights, notice at collection.
- [cppa, frequently asked questions](https://cppa.ca.gov/faq.html) — right to limit, notices and timing (seen in search results; page not opened in full).
- [CCPA statute effective january 1, 2026 (cppa)](https://cppa.ca.gov/regulations/pdf/ccpa_statute_eff_20260101.pdf) — statute text; not opened.

leginfo.legislature.ca.gov returned 403 to our tool.

not legal advice; MOQ1 is not responsible for the builder's compliance.
