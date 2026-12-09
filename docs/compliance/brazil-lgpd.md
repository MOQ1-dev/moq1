# brazil LGPD

last checked: 2026-12-09

## does it apply to your app

yes if you process personal data in brazil, offer the app to people in brazil, or collect data from people located in brazil (Lei 13.709/2018, art. 3), wherever your company is. the authority is the ANPD.

## what counts as health data here

"dado pessoal sensível" (art. 5, II) includes data about health tied to a person. treat heart rate, HRV, SpO2, temperature, sleep and activity from the band as sensitive.

## what you must do

### consent

- for sensitive data the usual basis is consent given "de forma específica e destacada, para finalidades específicas" (art. 11, I): its own highlighted request for each purpose, not buried in terms (art. 8, para. 1 for written consent).
- the user can withdraw consent at any time, free of charge (art. 8, para. 5; art. 18, IX).
- other bases for sensitive data exist (for example health protection by health professionals), but they rarely fit a consumer wellness app.
- if the user is a child or teenager, art. 14 asks for the best interest of the child and consent of a parent for children; simplest is to set a minimum age.
- keep proof of consent; the burden of proof is on you (art. 8, para. 2).

### notices

- tell users the specific purpose, form and duration of processing, who you are, shared use of data, responsibilities of agents, and their rights (art. 9).
- name a person in charge (encarregado) and publish their contact (art. 41), unless the ANPD exempts small agents by regulation; check the current ANPD rule for small processing agents.
- write the notice in portuguese for brazilian users.

### where data may live

- international transfer is allowed only in the cases in art. 33: country with adequate protection, contractual clauses or other safeguards, ANPD authorisation, or specific and highlighted consent after clear notice that the transfer is international.
- the ANPD has regulated international transfers and standard clauses; check its current rule before sending data to a foreign server or vendor.
- collect only what is necessary (art. 6, III) and secure it (art. 46).

### deletion and user rights

- on request the user may get confirmation of processing, access, correction, anonymisation or deletion of unnecessary data, portability, deletion of data processed on consent, information about sharing, and revocation of consent (art. 18). answer without cost.
- build in-app export and delete.

### breaches

- tell the ANPD and the affected users when an incident may cause relevant risk or harm (art. 48). the ANPD's incident page sets the deadline at three working days (resolução CD/ANPD 15/2024), counted from when you know the incident is relevant; a preliminary notice is allowed if you complete it within 20 working days, but it alone does not satisfy art. 48.
- notify users directly where possible. keep records of incidents.

## what MOQ1 gives you

the band data stays on the user's device by default; MOQ1 runs no server and stores nothing. the white-label app has export and deletion, which maps to the rights in art. 18.

## sources

- [Lei 13.709/2018 (LGPD), planalto.gov.br](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) — arts. 5 II, 7, 8, 11, 18, 33, 48 (read on the official page)
- [ANPD, comunicação de incidente de segurança](https://www.gov.br/anpd/pt-br/assuntos/incidente-de-seguranca) — three working day deadline and resolução CD/ANPD 15/2024 (read on the official page)

not legal advice; MOQ1 is not responsible for the builder's compliance.
