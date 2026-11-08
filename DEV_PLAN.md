# Raksha — Development Plan (Stage 2 prototype)

**Goal:** a working prototype to film for the 5-minute video, due **19 Nov 2026**.
**Team:** Attack on Syntax — Aryan (app), Ayan (backend), Aishwarya (research/design).
**Stack:** Android (Kotlin + Jetpack Compose) · Firebase (Firestore + Cloud Messaging) · a small web dashboard for guardians.

---

## The one thing to demo (our whole pitch)
**Trigger → alert goes out → a guardian taps "I've got this" → the victim gets a quiet confirmation → (offline) it still works over SMS.**
If we film that live, plus the BLE button OR evidence capture, the video is strong.

## MVP scope (what we build) vs defer
BUILD: SOS trigger (button + shake) · location · Firebase alert · guardian web dashboard with live map + "I've got this" · confirmation back to victim · trusted contacts · on-device SMS fallback · (then) BLE button OR evidence capture · decoy calculator screen.
DEFER / show as roadmap: Bluetooth mesh relay · child module · false-alarm AI · Play Store release.

## 5-week sequence
- **Week 1** — Android skeleton · big SOS button · GPS location · Firebase connected · alert writes to Firestore.
- **Week 2** — Web guardian dashboard · alert appears live on a map · "I've got this" · confirmation back to the phone. *(the heart of the demo)*
- **Week 3** — Trusted contacts · on-device SMS fallback · shake trigger.
- **Week 4** — BLE button OR evidence capture (photo/audio) · decoy calculator screen.
- **Week 5** — Record the demo video + buffer.

## How we work
- Aryan creates/opens the Android project in Android Studio and runs it on the phone.
- Claude writes the Kotlin/web code directly into the project files; the team reads it and runs it.
- Commit often (we'll add GitHub when ready).

## Milestone 0 (today)
Create the Android project and get the **default app running on the phone**. Then we replace the home screen with the SOS screen.
