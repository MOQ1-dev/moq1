# HIPAA

last checked: 2026-12-09

## does it apply to your app

hipaa applies only to covered entities and their business associates. covered entities are health plans, health care clearinghouses, and health care providers who transmit health information electronically in connection with certain standard transactions (for example billing insurers).

- a gym, a coach, a sleep programme or a consumer wellness app that people download for themselves is usually not a covered entity and not a business associate, so hipaa usually does not apply.
- a clinic, hospital or insurer usually is a covered entity.
- if you build or run an app for a covered entity, or on its behalf, and you handle its patients' health information, you can become a business associate. you then need a business associate agreement (BAA) with the clinic and must follow the parts of hipaa that apply to business associates.
- if hipaa does not apply, other rules do: see [us-ftc-hbnr.md](us-ftc-hbnr.md) and the state pages.

hhs publishes a "covered entities and business associates" decision tool and guidance on health apps. we could not open the hhs.gov pages from our research tool (http 403), so the statements here rest on the regulation definitions and our general knowledge; check the hhs pages yourself.

## what counts as health data here

hipaa protects "protected health information": individually identifiable health information held by a covered entity or business associate. the same heart rate or sleep reading is not phi in the hands of a consumer app that is outside hipaa, but it becomes phi when a clinic you serve receives it as part of its records.

## what you must do

only if you are covered or a business associate.

### consent

the privacy rule allows use and disclosure for treatment, payment and operations without a separate authorisation, and requires written authorisation for most other uses (marketing, sale of phi). a business associate may only use phi as its BAA allows.

### notices

covered entities give patients a notice of privacy practices. a business associate follows its BAA and does not issue its own patient notice.

### where data may live

the security rule requires administrative, physical and technical safeguards for electronic phi (access control, audit logs, encryption as an addressable measure, risk analysis). any cloud host that stores phi for you needs its own BAA with you. a design where data stays on the user's device and never reaches you keeps you out of the data path.

### deletion and user rights

patients have a right to access and get a copy of their records and to ask for amendments. hipaa has no general right to deletion; retention follows the covered entity's records rules.

### breaches

the breach notification rule requires covered entities to notify affected individuals and hhs (and the media for large breaches), and business associates to notify the covered entity. the individual notice deadline is without unreasonable delay and no later than 60 days after discovery. notice to hhs is due within 60 days for breaches affecting 500 or more people, and yearly for smaller breaches (45 CFR 164.408). confirm the current details at hhs.

## what MOQ1 gives you

the band data stays on the user's device by default; MOQ1 runs no server and stores nothing. the white-label app has export and deletion. this does not make you hipaa compliant: if you serve a clinic, you still need a BAA and your own safeguards.

## sources

- [45 CFR 160.103, definitions of covered entity and business associate (ecfr.gov)](https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-160/subpart-A/section-160.103) — definitions; not opened by our tool (redirect), cited from the official regulation location.
- [hhs.gov, covered entities and business associates](https://www.hhs.gov/hipaa/for-professionals/covered-entities/index.html) — official hhs overview and decision tool; not reachable from our tool (403).
- [hhs.gov, health app use scenarios and hipaa](https://www.hhs.gov/hipaa/for-professionals/special-topics/health-apps/index.html) — hhs guidance on when app developers are business associates; not reachable from our tool (403).
- [FTC, complying with the health breach notification rule](https://www.ftc.gov/business-guidance/resources/complying-ftcs-health-breach-notification-rule-0) — confirms hipaa covered entities and business associates acting as such are outside the ftc rule.

not legal advice; MOQ1 is not responsible for the builder's compliance.
