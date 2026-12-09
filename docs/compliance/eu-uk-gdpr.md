# EU GDPR and UK GDPR

last checked: 2026-12-09

## does it apply to your app

yes if you offer the app to people in the EU or UK, or monitor their behaviour, wherever your company sits (GDPR art. 3). in the UK the same rules sit in the UK GDPR plus the Data Protection Act 2018 (DPA 2018), enforced by the ICO. in the EU each member state has its own authority, coordinated by the EDPB.

it matters less if the data never leaves the user's device and you never receive it: then you are not processing it as a controller. as soon as your app, backend, analytics or crash reporting receives band data, you are the controller (or processor) and everything below applies.

a company outside the EU or UK that is in scope must name a representative inside the EU and/or the UK (art. 27), unless the processing is occasional and low risk, which health data rarely is.

## what counts as health data here

heart rate, HRV, SpO2, skin temperature, sleep and step data from a band are personal data. when they reveal or let you infer something about a person's health they are "data concerning health", a special category under art. 9 (UK: art. 9 and DPA 2018 s. 10 and schedule 1). the safe reading for a band that measures body signals is: treat all of it as health data.

## what you must do

### consent

- you need a lawful basis (art. 6) and, for health data, an art. 9 condition on top. for a consumer wellness app the practical condition is explicit consent (art. 9(2)(a)): a clear, separate, opt-in statement, not pre-ticked, not bundled with terms.
- consent must be as easy to withdraw as to give, and withdrawing must stop the processing.
- keep a record of when and how each user consented.
- do not use the data for a new purpose (ads, research, selling insights) without a new consent.
- under 13 (UK) or 13-16 (EU, set per state) a parent must consent; simplest is to set a minimum age.
- run a data protection impact assessment (DPIA, art. 35) before launch: large-scale health data processing is a typical trigger. write it down even when you are small.

### notices

- before collection, tell users who you are, what you collect, why, the legal basis, who receives it, how long you keep it, their rights, how to complain to the authority, and any transfer outside the EU or UK (arts. 13 and 14).
- write it in plain language, available inside the app before the first measurement is stored.
- name an EU and/or UK representative in the notice if you need one.

### where data may live

- data on the user's device is the lowest-risk default.
- if you send data to a server, collect only what you need (data minimisation, art. 5) and secure it (encryption, access control, art. 32).
- moving data out of the EU or UK needs a mechanism (arts. 44-46): an adequacy decision, standard contractual clauses (for the UK, the IDTA or the UK addendum), or another listed safeguard. cloud regions and analytics vendors count as transfers.
- every vendor that touches the data needs a data processing agreement (art. 28).

### deletion and user rights

- users can ask for access, correction, erasure (art. 17), restriction, portability (art. 20), objection, and to withdraw consent. answer within one month.
- build in-app export and delete, and make uninstall remove local data or explain how to.
- delete from backups and from processors too, or document when it happens.

### breaches

- a personal data breach likely to risk people's rights must go to the authority within 72 hours of becoming aware (art. 33): the ICO in the UK, the lead or local authority in the EU.
- if the risk is high (health data usually is) also tell the affected users without undue delay (art. 34).
- keep an internal breach log even for breaches you do not report.

## what MOQ1 gives you

the band data stays on the user's device by default; MOQ1 runs no server and stores nothing. the white-label app has export and deletion, so you start without a transfer problem. once you add your own backend, the obligations above are yours.

## sources

- [regulation (EU) 2016/679 (GDPR), eur-lex](https://eur-lex.europa.eu/eli/reg/2016/679/oj) — arts. 3, 4(15), 6, 9, 13-14, 17, 27, 28, 32-35, 44-46 (the page returned no readable text to our fetch tool; confirm article wording on the site)
- [EDPB guidelines 01/2021 on personal data breach notification examples](https://www.edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-012021-examples-regarding-personal-data-breach_en) — breach notification practice under art. 33 (the page was reachable; the 72-hour rule itself is in art. 33)
- [Data Protection Act 2018, section 10, legislation.gov.uk](https://www.legislation.gov.uk/ukpga/2018/12/section/10) — UK conditions for special category data (page returned no readable text to our fetch tool; confirm on the site)
- [ICO guidance on special category data](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/special-category-data/what-is-special-category-data/) — health data as special category in the UK (the ICO site refused our fetch tool with a 403; cited from the known page, confirm on the site)

not legal advice; MOQ1 is not responsible for the builder's compliance.
