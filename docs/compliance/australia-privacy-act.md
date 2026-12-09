# australia privacy act

last checked: 2026-12-09

## does it apply to your app

the Privacy Act 1988 and the 13 Australian Privacy Principles (APPs) apply to australian government agencies and to private organisations with annual turnover above A$3 million, and to any organisation that provides a health service and holds health information (whether a wellness app counts is not settled; treat it as covered). overseas organisations are covered when they have an australian link (s 5B): they carry on business in australia and collect or hold the information there. the regulator is the OAIC.

small business exemption: a business with A$3 million turnover or less is generally outside the act (s. 6D). but the OAIC says the exemption does not apply to an organisation that provides a health service and holds health information (s. 6D(4)). "health service" is an activity intended or claimed to assess, record, maintain or improve a person's health. the OAIC gives a gym or weight-loss clinic as examples of organisations that become covered when they collect health information. a fitness band app that records heart rate, sleep and similar signals and claims to help users maintain or improve their health is therefore plausibly a health service provider. do not rely on the small business exemption without legal advice. a small business can also opt in (s. 6EA).

## what counts as health data here

"health information" and "sensitive information" (s. 6FA, s. 6) include information about a person's health and any personal information collected while providing a health service. treat all band data as sensitive information.

## what you must do

### consent

- you may collect sensitive information only with the person's consent and only if it is reasonably necessary for your functions (APP 3.3). consent must be informed, voluntary, current and specific; the OAIC says to avoid bundled consent.
- do not use or disclose it for a secondary purpose without consent (APP 6).
- no direct marketing from sensitive information without consent (APP 7).

### notices

- keep a clear, current privacy policy (APP 1) and give a collection notice at or before collection (APP 5): who you are, why, who you disclose to, whether you send it overseas and where, and how to complain.
- tell people how to access and correct their data.

### where data may live

- before disclosing personal information to an overseas recipient, take reasonable steps to make sure they do not breach the APPs (APP 8); in many cases you stay accountable for what they do. the exceptions (consent after being told the recipient will not be bound, or equivalent law) are narrow.
- secure data against misuse, loss and unauthorised access (APP 11).

### deletion and user rights

- people can ask for access (APP 12) and correction (APP 13).
- APP 11.2: when you no longer need the data and are not legally required to keep it, destroy or de-identify it.
- build in-app export and delete.

### breaches

- the notifiable data breaches scheme (part IIIC) applies to covered organisations: when an eligible data breach (unauthorised access or disclosure, or loss, likely to result in serious harm) happens, notify the OAIC and affected individuals as soon as practicable.
- if you only suspect a breach, assess it within 30 days. health information raises the chance of serious harm.

## what MOQ1 gives you

the band data stays on the user's device by default; MOQ1 runs no server and stores nothing. the white-label app has export and deletion.

## sources

- [OAIC, Australian Privacy Principles guidelines, chapter B key concepts](https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-b-key-concepts) — small business operator, health service definition, sensitive information (the page refused our fetch tool with a 403; the content was confirmed through an OAIC search summary, so check the wording on the site)
- [OAIC, small business](https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/organisations/small-business) — the A$3 million threshold and exceptions (same 403 problem; confirm on the site)
- [OAIC, what is a health service provider](https://www.oaic.gov.au/privacy/your-privacy-rights/health-information/what-is-a-health-service-provider) — gym and weight-loss examples (seen in search results; not fetched)
- [Privacy Act 1988, federal register of legislation](https://www.legislation.gov.au/C2004A03712/latest/text) — ss. 6D, 6FA, 6FB, part IIIC, the APPs (the fetch tool only returned headings, not the section text, so confirm wording on the site)

not legal advice; MOQ1 is not responsible for the builder's compliance.
