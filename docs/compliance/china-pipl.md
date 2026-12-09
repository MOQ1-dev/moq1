# china PIPL

last checked: 2026-12-09

## does it apply to your app

yes if you process personal information of people in china, including from outside china when you offer products or services to them or analyse their behaviour (PIPL art. 3). an overseas processor in scope must set up a dedicated office or name a representative in china and report its contact to the authorities (art. 53). the main regulator is the CAC.

## what counts as health data here

"sensitive personal information" (art. 28) is information that could harm dignity or personal or property safety if leaked or misused. the list includes medical and health information. treat band data (heart rate, HRV, SpO2, temperature, sleep) as sensitive.

## what you must do

### consent

- process sensitive information only for a specific purpose, when truly necessary, and with strict protection (art. 28).
- you need the individual's separate consent (art. 29), a standalone request for this processing, not a blanket consent; if a law requires written consent, get it in writing.
- under 14 counts as sensitive: get a guardian's consent and write dedicated rules for children (art. 28, art. 31).
- withdrawal must be easy, and you cannot refuse the service because someone withdraws consent for data not needed for it (arts. 15-16).
- before launch run a personal information protection impact assessment (art. 55) when you process sensitive information or send data abroad; keep the report at least three years (art. 56).

### notices

- tell people your identity and contact, purposes, method, categories, retention, and how to exercise rights (art. 17), and, for sensitive data, why it is needed and how it affects their rights (art. 30).
- write the notice in simplified chinese for users in china.

### where data may live

- sending personal information out of china needs one of: a CAC security assessment, certification, or the CAC standard contract (art. 38), plus telling people about the recipient and getting separate consent (art. 39) and an impact assessment (art. 55).
- critical information infrastructure operators and processors above CAC volume thresholds must store personal information in china, and pass a security assessment for any export (art. 40). the 2024 CAC cross-border provisions set the thresholds, counted since 1 january of the current year: a security assessment above 1 million individuals' personal information or 10,000 individuals' sensitive information; a standard contract or certification from 100,000 up to 1 million, or under 10,000 sensitive; below 100,000 non-sensitive, an export is exempt from those three routes. check the current CAC text, thresholds have changed before.
- treat sensitive health data of chinese users as the strictest case: keep it on the device or on servers in china unless you have a route in place.

### deletion and user rights

- individuals can know, decide, access, copy, correct, delete, and ask for explanation of rules (arts. 44-49).
- you must delete personal information when the purpose is achieved, retention ends, the service stops, consent is withdrawn, or the processing was unlawful (art. 47).
- build in-app export and delete.

### breaches

- when a leak, tampering or loss happens or may happen, take remedial steps at once and tell the authority and the affected individuals, with what happened, the risks, steps taken and how people can protect themselves (art. 57).
- you may skip telling individuals only if measures effectively prevent harm; the authority can still require you to.

## what MOQ1 gives you

the band data stays on the user's device by default; MOQ1 runs no server and stores nothing. the white-label app has export and deletion. data that never leaves the device raises no export question.

## sources

- [personal information protection law, npc.gov.cn (chinese text)](https://www.npc.gov.cn/npc/c2/c30834/202108/t20210820_313088.html) — arts. 3, 28-31, 38-40, 44-49, 53, 55-57 (reached via search result; the english npc page failed to load, so the article summaries rely on the chinese official text and the CAC expert commentary)
- [CAC, provisions on promoting and regulating cross-border data flows (2024)](https://www.cac.gov.cn/2024-03/22/c_1712776611775634.htm) — exemption and threshold figures for export routes (read on the official page)
- [CAC expert commentary on sensitive personal information](https://www.cac.gov.cn/2021-09/08/c_1632692967456129.htm) — separate consent reading of art. 29

not legal advice; MOQ1 is not responsible for the builder's compliance.
