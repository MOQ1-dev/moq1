This is a template, not legal advice. Have your own counsel review and adapt it before you publish it.

# Privacy policy for {{APP_NAME}}

Effective {{EFFECTIVE_DATE}}, version {{POLICY_VERSION}}.

This template is for the company that ships a white-label app built on MOQ1. That company is the controller of its users' data and is responsible for it. MOQ1 receives nothing from your app and does not store your users' data. Replace every placeholder below, delete the sections that do not apply to you, and publish the result on your own page. Then set `privacyPolicy` in the app's `brand.json` to that page.

## Placeholders

| Placeholder | What to fill in |
|---|---|
| `{{COMPANY_NAME}}` | The legal name of the company that ships the app. |
| `{{COMPANY_ADDRESS}}` | The postal address of that company. |
| `{{CONTACT_EMAIL}}` | The address users write to about privacy and their rights. |
| `{{APP_NAME}}` | The name of your app as users see it. |
| `{{EFFECTIVE_DATE}}` | The date this version of the policy starts to apply. |
| `{{POLICY_VERSION}}` | The version label of this policy. Use the same one as the notice version the app records with each consent. |
| `{{REGION}}` | The region id the app is built for (the `region` field in `brand.json`), for example `eu` or `us-wa`. |
| `{{DPO_OR_REPRESENTATIVE}}` | Your data protection officer, EU or UK representative, encarregado, or accountable person, where the law you fall under asks for one. Remove the line if none applies. |
| `{{WEBHOOK_RECIPIENT}}` | Who receives data when the user turns sharing on: your own server, a company dashboard, or another named recipient. Remove the sharing sections if your app has no sharing. |
| `{{RETENTION_PERIOD}}` | How long shared data is kept on your side after it arrives, and what triggers deletion. |
| `{{MIN_AGE}}` | The minimum age to use the app. The compliance defaults for your region are in `apps/shared/privacy/regions.json`. |

## 1. Who is responsible

{{COMPANY_NAME}}, {{COMPANY_ADDRESS}}, is responsible for the data handled by {{APP_NAME}}. You can reach us at {{CONTACT_EMAIL}}. {{DPO_OR_REPRESENTATIVE}}

## 2. What the band and the app handle

The band measures heart rate, heart rate variability (HRV), blood oxygen (SpO2), steps, sleep, skin temperature and its own battery level. The app reads these values from the band over Bluetooth and shows them to you.

{{APP_NAME}} is a wellness product. It is not a medical device. It does not diagnose, treat or prevent any condition, and nothing it shows is medical advice.

## 3. Your data stays on your device by default

- The measurements, your workouts and sleep history, and your settings are stored on your own device.
- The app has no analytics, no advertising and no third-party trackers. It does not send usage data to us or to anyone else.
- Nothing leaves your device unless you turn sharing on (section 4) or you export your data yourself (section 5).

## 4. Sharing, only if you turn it on

{{APP_NAME}} can send your data to {{WEBHOOK_RECIPIENT}}, for example to a webhook on our server or to a dashboard we run for you. This is off until you turn it on in the app.

- The app asks for your explicit consent first, separately from anything else, and says what is sent and to whom.
- The app keeps a consent record on your device: the date and the version of the notice you agreed to.
- You can withdraw consent at any time in the app. Sharing stops straight away.
- We keep shared data for {{RETENTION_PERIOD}}.

## 5. Export and delete

In the app you can:

- export all your data as JSON, and your measurements as CSV;
- delete all your data on the device, after a confirmation. If you shared data with us, write to {{CONTACT_EMAIL}} and we will delete it on our side too, including copies held by our processors.

## 6. Your rights

Depending on where you live you may have the right to access, correct, delete, restrict, move or object to the use of your data, and to withdraw consent. Write to {{CONTACT_EMAIL}}. We answer within the period the law of your region sets (see below); where it sets none we answer without undue delay. Keep only the sections for the places your users are in.
<!-- note for the company, remove before publishing: take the deadlines from docs/compliance/checklist.yaml (the app_defaults of each region) and check them against the official text. The "See ..." notes below point to repo paths that your users cannot follow; remove them too. -->


This app is built for the region: {{REGION}}.

### European Union and United Kingdom (GDPR, UK GDPR)

Rights of access, correction, erasure, restriction, portability and objection, answered within one month. You may complain to your data protection authority (in the UK, the ICO). Band data is treated as data concerning health, so we rely on your explicit consent.

<!-- note for the company, remove before publishing: see docs/compliance/eu-uk-gdpr.md -->


### Brazil (LGPD)

Rights under art. 18 of the LGPD, including confirmation, access, correction, anonymisation or deletion, portability and revocation of consent. Provide this notice in Portuguese.

<!-- note for the company, remove before publishing: see docs/compliance/brazil-lgpd.md -->


### China (PIPL)

Rights of access, copy, correction, deletion and explanation. Provide this notice in simplified Chinese. Guardian consent is needed for users under 14.

<!-- note for the company, remove before publishing: see docs/compliance/china-pipl.md -->


### Canada (PIPEDA)

Rights of access and correction, and to withdraw consent. You may complain to the Office of the Privacy Commissioner of Canada. Provincial laws may add to this.

<!-- note for the company, remove before publishing: see docs/compliance/canada-pipeda.md -->


### Australia (Privacy Act and APPs)

Rights of access and correction. You may complain to the OAIC.

<!-- note for the company, remove before publishing: see docs/compliance/australia-privacy-act.md -->


### United States

- Washington (My Health My Data Act): access, withdraw consent and delete, answered within 45 days; separate consent to share.
- California (CCPA / CPRA): know, correct, and limit the use of sensitive information; delete on request within 45 days; opt-in is needed for users under 16.
- Other states, including Nevada and Connecticut, have consumer health data laws.
- Federal rules (HIPAA, the FTC health breach notification rule) apply only in some cases.

<!-- note for the company, remove before publishing: see docs/compliance/us-washington-mhmda.md, us-california-ccpa-cpra.md, us-other-states.md, us-hipaa.md and us-ftc-hbnr.md -->


## 7. Children and minimum age

{{APP_NAME}} is for people aged {{MIN_AGE}} or older. We do not knowingly collect data from younger users. If you think a child has shared data with us, write to {{CONTACT_EMAIL}} and we will delete it.

## 8. Security

Data on your device is protected by the device's own security. Where data is shared, it is sent over an encrypted connection and kept by {{COMPANY_NAME}} with access limited to the people who need it. No system is perfectly secure, so keep your device up to date and locked.

## 9. If something goes wrong

If a breach of data we hold puts your rights at risk, we tell you without undue delay and tell the authorities within the time the law requires (72 hours for the EU and UK), and we keep a record of it.

## 10. Changes to this policy

When we change this policy we update the version and the effective date. If a change affects what you agreed to, the app asks for your consent again before it applies.

## 11. Contact

{{COMPANY_NAME}}, {{COMPANY_ADDRESS}}. Email: {{CONTACT_EMAIL}}.
