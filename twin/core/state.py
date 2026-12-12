"""Device state model for the twin.

This is the "body" of the simulated device: sensor readings, battery, clock, settings and the
per-day logs the history commands read. It holds no protocol bytes; the engine turns it into
packets using the spec. The shapes below (96 step slots of 15 minutes, 288 heart-rate slots of
5 minutes) are the state model; the spec decides how they are sent.
"""

from __future__ import annotations

import random
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

STEP_SLOTS_PER_DAY = 96  # 15-minute slots
HR_SLOT_MINUTES = 5
HR_SLOTS_PER_DAY = 24 * 60 // HR_SLOT_MINUTES  # 288
HRV_SLOT_MINUTES = 30
HRV_SLOTS_PER_DAY = 24 * 60 // HRV_SLOT_MINUTES  # 48
STRESS_SLOT_MINUTES = 30
STRESS_SLOTS_PER_DAY = 24 * 60 // STRESS_SLOT_MINUTES  # 48
TEMP_SLOT_MINUTES = 30  # the twin's choice; the spec only says the answer carries the interval
TEMP_SLOTS_PER_DAY = 24 * 60 // TEMP_SLOT_MINUTES  # 48

# Twin-side defaults for devices that differ from the plain band, keyed by device id. These are
# simulation choices (what the twin pretends to be), not protocol facts: the protocol comes only
# from the spec. A device without an entry keeps the band defaults.
PROFILES: dict[str, dict] = {
    "ring-qc-01": {
        "features": {"supports_temperature": True},
        "support": {
            "touch",
            "gesture",
            "music",
            "video",
            "ebook",
            "camera",
            "phone_call",
            "game",
            "interval_spo2",
            "interval_temperature",
        },  # fmt: skip
        "touch": {"touch": ("music", 0), "gesture": ("camera", 5)},
        "skin_temp": 33.6,  # degrees C at the finger
    }
}


def temp_to_raw(celsius: float) -> int:
    """Skin temperature as a raw byte by the vendor history parser's rule (raw / 10 + 32)."""
    return max(0, min(128, round((celsius - 32) * 10)))


class DeviceClock:
    """The device's wall clock: host time plus an offset, with injectable host time.

    The twin stores whatever wall-clock time the app sets, as local time (the spec leaves the
    time zone open).
    """

    def __init__(self, host_now: Callable[[], datetime] | None = None):
        self._host_now = host_now or datetime.now
        self.offset = timedelta(0)

    def host(self) -> datetime:
        return self._host_now()

    def now(self) -> datetime:
        return self._host_now() + self.offset

    def set(self, when: datetime) -> None:
        self.offset = when - self._host_now()


@dataclass
class Slot:
    """Activity in one 15-minute slot."""

    steps: int = 0
    calories: int = 0
    distance: int = 0  # metres

    def active(self) -> bool:
        return bool(self.steps or self.calories or self.distance)


@dataclass
class SleepNight:
    """One recorded night: start and end in minutes after midnight, stages as (name, minutes)."""

    day: date
    start: int
    end: int
    stages: list[tuple[str, int]] = field(default_factory=list)


@dataclass
class HrAuto:
    """Automatic heart-rate measurement setting."""

    enabled: bool = True
    interval: int = 60  # minutes


@dataclass
class Goals:
    """Daily goals. Calories are in the unit of the spec's `goals.calories` (small calories)."""

    steps: int = 8000
    calories: int = 300_000  # 300 kcal times 1000
    distance: int = 5000  # metres
    exercise_minutes: int = 30
    sleep_minutes: int = 480


@dataclass
class Profile:
    """The wearer's profile as the twin stores it (a twin choice, not a protocol fact)."""

    time_format: str = "24h"
    units: str = "metric"
    sex: str = "other"
    age: int = 30
    height: int = 170  # cm
    weight: int = 65  # kg
    reserved_8: int = 0
    reserved_9: int = 0
    hr_alarm: int = 0
    reserved_11: int = 0


@dataclass
class Menstruation:
    """Menstrual cycle settings. Sensitive: the twin stores and echoes them, nothing else."""

    enabled: bool = False
    period_days: int = 6
    cycle_days: int = 28
    days_until_next: int = 0
    reminder_enabled: bool = False
    reminder_1: int = 0
    reminder_2: int = 0
    reminder_hour: int = 0
    reminder_minute: int = 0


@dataclass
class LiveMeasurement:
    """A running live measurement (heart_rate, spo2, hrv, stress, ...) the app started."""

    kind: str
    paused: bool = False
    last_emit: float | None = None


def _default_features() -> dict[str, bool]:
    # Names match the flag/bool names in the spec's set_time answer.
    return {
        "supports_temperature": False,
        "supports_spo2": True,
        "supports_hrv": True,
        "supports_stress": True,
        "supports_manual_heart_rate": True,
        "new_sleep_protocol": False,
    }


@dataclass
class DeviceState:
    heart_rate: int = 72  # bpm
    hrv: int = 45  # unit not stated in the spec
    spo2: int = 97  # percent
    battery: int = 85  # percent
    charging: bool = False
    worn: bool = True
    clock: DeviceClock = field(default_factory=DeviceClock)
    firmware: str = "twin-fw-0.1.0"
    hardware: str = "twin-hw-1"
    hr_auto: HrAuto = field(default_factory=HrAuto)
    # Automatic measurement switches of the settings commands (default on for every measure).
    spo2_auto: bool = True
    stress_auto: bool = True
    hrv_auto: bool = True
    stress: int = 30  # 0 to 100, illustrative (the scale is unknown in the spec)
    goals: Goals = field(default_factory=Goals)
    profile: Profile = field(default_factory=Profile)
    menstruation: Menstruation = field(default_factory=Menstruation)
    stress_days: dict[date, list[int]] = field(default_factory=dict)  # 48 half-hour values
    features: dict[str, bool] = field(default_factory=_default_features)
    step_days: dict[date, list[Slot]] = field(default_factory=dict)
    hr_days: dict[date, list[int]] = field(default_factory=dict)
    # Reported in the steps header (spec: confidence unknown). Calories are sent as stored.
    calorie_scale_flag: bool = False
    sleep_stage: str | None = None  # light, deep, rem, awake; set by recordings
    sleep_log: list[SleepNight] = field(default_factory=list)
    hrv_days: dict[date, list[int]] = field(default_factory=dict)  # 48 half-hour values
    spo2_days: dict[date, list[tuple[int, int]]] = field(default_factory=dict)  # 24 (min, max)
    live: dict[str, LiveMeasurement] = field(default_factory=dict)
    skin_temp: float = 33.6  # degrees C; only a profile with a temperature sensor answers with it
    temp_days: dict[date, list[float | None]] = field(default_factory=dict)  # 30-minute slots
    touch: dict[str, tuple[str, int]] = field(  # mode -> (app type, gesture strength)
        default_factory=lambda: {"touch": ("off", 0), "gesture": ("off", 0)}
    )
    support: set[str] = field(default_factory=set)  # names of the device_support flags that are set
    # Names of fields an active fault controls (worn, battery, charging); recordings leave them
    # alone so the fault wins (a recorded design choice).
    locked: set[str] = field(default_factory=set)

    # --- time

    def today(self) -> date:
        return self.clock.now().date()

    # --- daily totals (today), derived from the step slots

    def _today_slots(self) -> list[Slot]:
        return self.step_days.get(self.today(), [])

    @property
    def steps(self) -> int:
        return sum(s.steps for s in self._today_slots())

    @property
    def calories(self) -> int:
        return sum(s.calories for s in self._today_slots())

    @property
    def distance(self) -> int:
        return sum(s.distance for s in self._today_slots())

    # --- logs

    def day_slots(self, day: date) -> list[Slot]:
        """The 96 slots of a day, created empty on first use."""
        return self.step_days.setdefault(day, [Slot() for _ in range(STEP_SLOTS_PER_DAY)])

    def day_hr(self, day: date) -> list[int]:
        """The 288 heart-rate values of a day (0 = no reading), created empty on first use."""
        return self.hr_days.setdefault(day, [0] * HR_SLOTS_PER_DAY)

    def active_slots(self, day: date) -> list[tuple[int, Slot]]:
        return [(i, s) for i, s in enumerate(self.step_days.get(day, [])) if s.active()]

    def day_hrv(self, day: date) -> list[int]:
        return self.hrv_days.setdefault(day, [0] * HRV_SLOTS_PER_DAY)

    def day_spo2(self, day: date) -> list[tuple[int, int]]:
        return self.spo2_days.setdefault(day, [(0, 0)] * 24)

    def day_stress(self, day: date) -> list[int]:
        return self.stress_days.setdefault(day, [0] * STRESS_SLOTS_PER_DAY)

    def has_stress(self, day: date) -> bool:
        return any(self.stress_days.get(day, []))

    def has_hrv(self, day: date) -> bool:
        return any(self.hrv_days.get(day, []))

    def factory_reset(self) -> None:
        """What a factory reset does to the twin: settings back to their defaults, every log and
        the clock offset cleared. Battery, wear, charging, firmware and the feature flags stay
        (they are the unit's, not settings), and so do faults that hold fields (``locked``)."""
        self.hr_auto = HrAuto()
        self.spo2_auto = self.stress_auto = self.hrv_auto = True
        self.goals, self.profile, self.menstruation = Goals(), Profile(), Menstruation()
        self.touch = {"touch": ("off", 0), "gesture": ("off", 0)}
        for log in (
            self.step_days, self.hr_days, self.hrv_days, self.spo2_days, self.stress_days,
            self.temp_days,
        ):  # fmt: skip
            log.clear()
        self.sleep_log.clear()
        self.live.clear()
        self.sleep_stage = None
        self.clock.offset = timedelta(0)

    def has_hr(self, day: date) -> bool:
        return any(self.hr_days.get(day, []))

    # --- device profile (ring)

    @property
    def skin_temp_raw(self) -> int:
        return temp_to_raw(self.skin_temp)

    def apply_profile(self, device_id: str, seed: int = 7) -> None:
        """Set the twin-side defaults of a device that differs from the plain band."""
        p = PROFILES.get(device_id)
        if p is None:
            return
        self.features.update(p["features"])
        self.support, self.touch, self.skin_temp = (
            set(p["support"]),
            dict(p["touch"]),
            p["skin_temp"],
        )
        rng, now = random.Random(seed), self.clock.now()
        for back in range(7):  # a week of skin temperature, today only up to now
            slots = (
                TEMP_SLOTS_PER_DAY if back else (now.hour * 60 + now.minute) // TEMP_SLOT_MINUTES
            )
            self.temp_days[now.date() - timedelta(days=back)] = [
                None if rng.random() < 0.05 else round(self.skin_temp - 0.5 + rng.random(), 1)
                for _ in range(slots)
            ]

    # --- seeded history

    def generate_history(self, seed: int = 1, days: int = 7) -> None:
        """Fill step slots and the heart-rate log for ``days`` days up to now, deterministically.

        Today only gets slots that have already started. Older days are complete.
        """
        rng = random.Random(seed)
        now = self.clock.now()
        for back in range(days):
            day = now.date() - timedelta(days=back)
            slots = self.day_slots(day)
            hr = self.day_hr(day)
            limit_slot = STEP_SLOTS_PER_DAY
            limit_hr = HR_SLOTS_PER_DAY
            if back == 0:
                minutes = now.hour * 60 + now.minute
                limit_slot = minutes // 15
                limit_hr = minutes // HR_SLOT_MINUTES
            for i in range(limit_slot):
                hour = i // 4
                if 7 <= hour < 22 and rng.random() < 0.6:
                    steps = rng.randint(15, 420)
                    slots[i] = Slot(
                        steps=steps,
                        calories=int(steps * 0.04) + rng.randint(1, 6),
                        distance=round(steps * 0.7),
                    )
            for i in range(limit_hr):
                hour = i * HR_SLOT_MINUTES // 60
                base = 54 if hour < 7 else 78
                hr[i] = 0 if rng.random() < 0.04 else base + rng.randint(-6, 22)
            hrv = self.day_hrv(day)
            for i in range(limit_hr * HR_SLOT_MINUTES // HRV_SLOT_MINUTES):
                hrv[i] = rng.randint(30, 80)
            # its own generator, so adding stress left the other seeded values as they were
            stress_rng = random.Random(f"stress-{seed}-{back}")
            stress = self.day_stress(day)
            for i in range(limit_hr * HR_SLOT_MINUTES // STRESS_SLOT_MINUTES):
                stress[i] = stress_rng.randint(15, 70)
            spo2 = self.day_spo2(day)
            for h in range(limit_hr * HR_SLOT_MINUTES // 60):
                low = rng.randint(94, 97)
                spo2[h] = (low, min(100, low + rng.randint(1, 3)))
            if back > 0 or now.hour >= 8:
                self.sleep_log.append(self._night(rng, day))
        self.sleep_log.sort(key=lambda n: n.day, reverse=True)
        self._shape_story(seed, days)

    def _shape_story(self, seed: int, days: int) -> None:
        """Give the seeded week a story the daily scores can read (docs/scores.md): ordinary days
        and nights, a hard workout yesterday evening, then a short broken night.

        Its own generator, so the other seeded values stay as they were. Only yesterday and
        today change: 90 minutes of hard exercise from 17:30 yesterday (heart rate and steps), and
        last night (night heart rate up, night HRV down, a short night with long awake spells).
        A twin choice for the demo, not a protocol fact.
        """
        if days < 2:
            return
        rng = random.Random(f"story-{seed}")
        now = self.clock.now()
        today = now.date()
        yesterday = today - timedelta(days=1)
        hr = self.day_hr(yesterday)
        for i in range((17 * 60 + 30) // HR_SLOT_MINUTES, 19 * 60 // HR_SLOT_MINUTES):
            hr[i] = rng.randint(150, 172)
        slots = self.day_slots(yesterday)
        for i in range((17 * 60 + 30) // 15, 19 * 60 // 15):
            steps = rng.randint(1900, 2300)
            slots[i] = Slot(steps=steps, calories=int(steps * 0.07), distance=round(steps * 1.1))
        night = min(7 * 60, now.hour * 60 + now.minute)  # the part of last night already logged
        hr = self.day_hr(today)
        for i in range(night // HR_SLOT_MINUTES):
            if hr[i]:
                hr[i] += 6
        hrv = self.day_hrv(today)
        for i in range(night // HRV_SLOT_MINUTES):
            if hrv[i]:
                hrv[i] = max(1, hrv[i] * 7 // 10)
        for k, n in enumerate(self.sleep_log):
            if n.day == today:
                stages = [
                    ("light", 25), ("deep", 20), ("light", 55), ("awake", 25), ("rem", 30),
                    ("light", 45), ("awake", 20), ("deep", 15), ("light", 35), ("awake", 10),
                ]  # fmt: skip
                start = 23 * 60 + 40 + rng.randint(0, 15)  # late, the evening before
                end = (start + sum(m for _, m in stages)) % (24 * 60)
                self.sleep_log[k] = SleepNight(today, start, end, stages)

    @staticmethod
    def _night(rng: random.Random, day: date) -> SleepNight:
        start = rng.randint(22 * 60, 23 * 60 + 30)  # evening before
        stages: list[tuple[str, int]] = [("light", rng.randint(20, 40))]
        total = stages[0][1]
        cycle = ["deep", "light", "rem", "light"]
        i = 0
        while total < 7 * 60:
            name = cycle[i % len(cycle)]
            mins = rng.randint(15, 70)
            stages.append((name, mins))
            total += mins
            i += 1
        stages.append(("awake", rng.randint(3, 12)))
        end = (start + total + stages[-1][1]) % (24 * 60)
        return SleepNight(day, start, end, stages)

    @classmethod
    def seeded(
        cls, seed: int = 1, days: int = 7, host_now: Callable[[], datetime] | None = None
    ) -> DeviceState:
        state = cls(clock=DeviceClock(host_now))
        state.generate_history(seed, days)
        return state
