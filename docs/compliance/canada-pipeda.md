# canada PIPEDA

last checked: 2026-12-09

## does it apply to your app

PIPEDA covers private-sector organisations that collect, use or disclose personal information in the course of commercial activity, including foreign companies with a real and substantial connection to canada, such as an app offered to canadians. the regulator is the OPC.

several provinces have their own private-sector laws that the federal government has treated as substantially similar: quebec (law 25, which amended its private-sector act), british columbia and alberta (each with a PIPA), and in some cases health-sector laws for custodians in ontario and others. if one of them applies it may replace PIPEDA inside that province and can be stricter (quebec law 25, for example, adds privacy impact assessments and rules on transfers outside quebec). this page only flags them: confirm the current position on each province's official site before you ship there.

## what counts as health data here

PIPEDA has no fixed list. information is sensitive depending on context, and health information is nearly always treated as sensitive. treat heart rate, HRV, SpO2, temperature and sleep from the band as sensitive.

## what you must do

### consent

- you need meaningful consent: people must understand what you collect, why, who gets it and the risks, in plain language, before or at collection.
- for sensitive information use express (opt-in) consent, not implied or opt-out (PIPEDA schedule 1, principle 4.3).
- collect only for purposes a reasonable person would find appropriate (s. 5(3)) and only what you need.
- consent can be withdrawn, subject to legal limits; tell users what withdrawal means.
- children: the OPC expects parental consent for young children; set a minimum age if unsure.

### notices

- be open: publish your policies, name a person accountable for compliance, and say what you do with data, who it is shared with, and where it may be processed (principles 4.1, 4.8).
- give a contact for questions and complaints. offer french as well if you target quebec.

### where data may live

- PIPEDA does not ban storing data outside canada, but you remain accountable for data you send to a processor abroad and must use contracts to give comparable protection (principle 4.1.3). tell users that their data may be processed in another country and that it may be accessible to foreign authorities.
- safeguards must match sensitivity (principle 4.7): encryption, access control.
- quebec and some other provinces add rules on transfers, check them.

### deletion and user rights

- people can ask for access to their data and for correction (principle 4.9), and can challenge your compliance (4.10).
- keep data only as long as needed and destroy it afterwards (4.5.3).
- build in-app export and delete.

### breaches

- report to the OPC, and notify affected individuals, any breach of security safeguards that creates a real risk of significant harm (PIPEDA s. 10.1), as soon as feasible after you decide a breach occurred. the OPC's guidance says to weigh the sensitivity of the data and the probability of misuse; health data raises both.
- keep a record of every breach of security safeguards, reported or not, for 24 months (breach of security safeguards regulations, per OPC guidance).
- notify other organisations that could reduce harm, when appropriate.

## what MOQ1 gives you

the band data stays on the user's device by default; MOQ1 runs no server and stores nothing. the white-label app has export and deletion.

## sources

- [PIPEDA, justice laws website](https://laws-lois.justice.gc.ca/eng/acts/P-8.6/section-10.1.html) — s. 10.1 breach reporting and notification, real risk of significant harm (read on the official page; it does not itself state the records period)
- [OPC, what you need to know about mandatory reporting of breaches of security safeguards](https://www.priv.gc.ca/en/privacy-topics/privacy-breaches/respond-to-a-privacy-breach-at-your-business/gd_pb_201810/) — two-year record keeping and the two risk factors (read on the official page)
- [OPC, guidelines for obtaining meaningful consent](https://www.priv.gc.ca/en/privacy-topics/collecting-personal-information/consent/gd_omc_201805/) — express consent for sensitive data (not fetched in this check; confirm on the site)

not legal advice; MOQ1 is not responsible for the builder's compliance.
