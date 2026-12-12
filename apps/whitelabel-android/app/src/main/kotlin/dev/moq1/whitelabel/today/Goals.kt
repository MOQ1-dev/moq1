package dev.moq1.whitelabel.today

/** the five daily goals, in the units the app keeps them in (metres, minutes). */
data class Goals(
    val steps: Int,
    val distanceM: Int,
    val calories: Int,
    val exerciseMin: Int,
    val sleepMin: Int,
) {
    operator fun get(field: GoalField): Int = when (field) {
        GoalField.STEPS -> steps
        GoalField.DISTANCE -> distanceM
        GoalField.CALORIES -> calories
        GoalField.EXERCISE -> exerciseMin
        GoalField.SLEEP -> sleepMin
    }

    fun with(field: GoalField, value: Int): Goals = when (field) {
        GoalField.STEPS -> copy(steps = value)
        GoalField.DISTANCE -> copy(distanceM = value)
        GoalField.CALORIES -> copy(calories = value)
        GoalField.EXERCISE -> copy(exerciseMin = value)
        GoalField.SLEEP -> copy(sleepMin = value)
    }

    companion object {
        /**
         * the app's defaults. the templates carry no goals (`assets/templates.json` has none), so these
         * are the app's own: 8000 steps, 5 km, 400 kcal, 30 minutes of exercise, 8 hours of sleep.
         */
        val DEFAULT = Goals(steps = 8000, distanceM = 5000, calories = 400, exerciseMin = 30, sleepMin = 480)
    }
}

/** which goal; [key] is the storage key, [min] and [max] the bounds, [step] what one tap on + or - changes. */
enum class GoalField(val key: String, val min: Int, val max: Int, val step: Int) {
    STEPS("goal.steps", 1_000, 50_000, 500),
    DISTANCE("goal.distance_m", 500, 50_000, 500),
    CALORIES("goal.calories", 50, 3_000, 50),
    EXERCISE("goal.exercise_min", 5, 300, 5),
    SLEEP("goal.sleep_min", 240, 720, 15),
    ;

    fun clamp(value: Int): Int = value.coerceIn(min, max)

    fun inBounds(value: Int): Boolean = value in min..max
}

object GoalLogic {
    /** one tap on + ([direction] 1) or - (-1): the value moves by the field's step and stays inside its bounds. */
    fun step(goals: Goals, field: GoalField, direction: Int): Goals {
        val next = field.clamp(goals[field] + field.step * direction.coerceIn(-1, 1))
        return goals.with(field, next)
    }

    /** goals read from storage: a value that is missing, not a number or out of bounds falls back to the default. */
    fun fromStored(defaults: Goals = Goals.DEFAULT, read: (String) -> String?): Goals {
        var goals = defaults
        for (field in GoalField.entries) {
            val v = read(field.key)?.toIntOrNull()
            if (v != null && field.inBounds(v)) goals = goals.with(field, v)
        }
        return goals
    }

    /** how far along a day is toward a goal, 0.0 to 1.0 (a goal of 0 or less counts as done). */
    fun progress(value: Int?, goal: Int): Float {
        if (goal <= 0) return 1f
        if (value == null || value <= 0) return 0f
        return (value.toFloat() / goal).coerceIn(0f, 1f)
    }
}
