package dev.moq1.whitelabel

import dev.moq1.whitelabel.config.ConfigResolver
import dev.moq1.whitelabel.config.ConfigRules
import dev.moq1.whitelabel.config.Units
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ConfigResolverTest {
    private fun config(extra: String = "", template: String = "starter") =
        TestFiles.setup("""{"schema":"moq1.app.v1","template":"$template","device":"band-qc-01","platform":"android"$extra}""").config

    @Test
    fun starterDefaults() {
        val c = config()
        assertEquals("my wellness app", c.name)
        assertEquals(listOf("hr", "steps", "sleep", "goals", "alerts"), c.modules)
        assertEquals(listOf("live", "sleep"), c.features)
        assertEquals("clear", c.style.theme)
        assertNull(c.style.brand)
        assertEquals("rounded", c.style.corners)
        assertEquals("en", c.language)
        assertEquals("unknown", c.region)
        assertEquals(Units.METRIC, c.units)
        assertEquals(190, c.maxHr)
    }

    @Test
    fun theShippedConfigResolves() {
        // the generator replaces this asset with the visitor's config, so only check that it
        // resolves to a device the SDK knows, whatever the template
        val c = TestFiles.setup(TestFiles.asset("moq1.app.json")).config
        assertEquals(true, c.template.isNotEmpty())
        assertEquals(true, c.device in dev.moq1.sdk.Moq1Sdk.deviceIds)
    }

    @Test
    fun templateDefaultsFillWhatIsLeftOut() {
        val c = config(template = "gym")
        assertEquals("peak club", c.name)
        assertEquals(listOf("hr", "workouts", "zones", "clients"), c.modules)
        assertEquals(listOf("live", "workouts"), c.features)
        assertEquals("night", c.style.theme)
        assertEquals("#ea580c", c.style.brand)
        assertEquals("sharp", c.style.corners)
        assertEquals("gradient", c.style.background)
    }

    @Test
    fun givenModuleOrderIsTheScreenOrderAndTheFirstModuleOfAFeatureWins() {
        val c = config(""","modules":["export","sleep","steps","hr","history","goals"]""")
        assertEquals(listOf("export", "sleep", "steps", "hr", "history", "goals"), c.modules)
        assertEquals(listOf("integrations", "sleep", "live", "history"), c.features)
    }

    @Test
    fun modulesWithoutAnAppFeatureGiveLive() {
        assertEquals(listOf("live"), config(""","modules":["alerts","breathing"]""").features)
        assertEquals(listOf("live"), config(""","modules":[]""").features)
    }

    @Test
    fun theFirstCountrySetsLanguageRegionAndUnits() {
        val br = config(""","countries":["br","us"]""", "gym")
        assertEquals("pt", br.language)
        assertEquals("br", br.region)
        assertEquals("clube pico", br.name)
        assertEquals(Units.METRIC, br.units)
        val us = config(""","countries":["us-ca","fr"]""")
        assertEquals("en", us.language)
        assertEquals("us-ca", us.region)
        assertEquals(Units.IMPERIAL, us.units)
        assertEquals("fr", config(""","countries":["fr"]""").language)
        assertEquals("es", config(""","countries":["mx"]""").language)
    }

    @Test
    fun colourOverridesAndExplicitNullWin() {
        val c = config(""","style":{"brand":"#112233","accent":null,"font":"mono"}""", "gym")
        assertEquals("#112233", c.style.brand)
        assertNull(c.style.accent) // an explicit null clears the template's accent
        assertEquals("mono", c.style.font)
        assertEquals("night", c.style.theme) // untouched keys keep the template's value
    }

    @Test
    fun aGivenNameIsTrimmedAndWins() {
        assertEquals("my own", config(",\"name\":\"  my own \",\"countries\":[\"br\"]").name)
    }

    @Test
    fun resolvesEveryCaseThePythonResolverProduces() {
        val templates = JSONObject(TestFiles.asset("templates.json"))
        val rules = ConfigRules(JSONObject(TestFiles.asset("rules.json")))
        val cases = JSONArray(TestFiles.resource("resolve-cases.json"))
        assertEquals(true, cases.length() > 30)
        for (i in 0 until cases.length()) {
            val case = cases.getJSONObject(i)
            val got = ConfigResolver.resolve(case.getJSONObject("config"), templates, rules)
            val want = case.getJSONObject("expected")
            val label = case.getJSONObject("config").toString()
            assertEquals(label, want.getString("name"), got.name)
            assertEquals(label, strings(want.getJSONArray("modules")), got.modules)
            assertEquals(label, strings(want.getJSONArray("features")), got.features)
            assertEquals(label, strings(want.getJSONArray("countries")), got.countries)
            assertEquals(label, want.getString("language"), got.language)
            assertEquals(label, want.getString("region"), got.region)
            assertEquals(label, want.getString("device"), got.device)
            assertEquals(label, want.getString("units"), got.units.name.lowercase())
            assertEquals(label, if (want.isNull("maxHr")) ConfigResolver.DEFAULT_MAX_HR else want.getInt("maxHr"), got.maxHr)
            val s = want.getJSONObject("style")
            assertEquals(label, s.getString("theme"), got.style.theme)
            assertEquals(label, if (s.isNull("brand")) null else s.getString("brand"), got.style.brand)
            assertEquals(label, if (s.isNull("accent")) null else s.getString("accent"), got.style.accent)
            assertEquals(label, s.getString("background"), got.style.background)
            assertEquals(label, s.getString("font"), got.style.font)
            assertEquals(label, s.getString("corners"), got.style.corners)
        }
    }

    private fun strings(a: JSONArray) = List(a.length()) { a.getString(it) }
}
